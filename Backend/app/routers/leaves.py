from fastapi import APIRouter, HTTPException, Depends, status
from pydantic import BaseModel, Field
from typing import Optional
import datetime
from app.db.supabase_client import get_supabase_client
from app.routers.auth import get_current_user, require_hr, can_manage, is_hr, team_ids
from app.services.activity_log_service import log_activity
from app.services.hr_common import (get_settings, local_today, working_dates, fetch_all,
                                    notify_user, notify_approvers)

router = APIRouter(prefix="/api/leaves", tags=["Leave Management"])

LEAVE_TYPES = ("annual", "sick", "casual", "unpaid")
BALANCED_TYPES = ("annual", "sick", "casual")
DEFAULT_TOTALS = {"annual_leave_total": 12, "sick_leave_total": 6, "casual_leave_total": 6}
PROFILE_JOIN = "profiles:user_id(full_name, employee_code, department, manager_id)"


class CreateLeaveRequest(BaseModel):
    leave_type: str
    start_date: datetime.date
    end_date: datetime.date
    reason: str = Field(..., min_length=3)
    is_half_day: bool = False
    half_day_session: Optional[str] = None  # 'first_half' | 'second_half'


class ReviewLeaveRequest(BaseModel):
    status: str  # 'approved' | 'rejected'
    admin_remarks: Optional[str] = None


class AdjustBalanceRequest(BaseModel):
    year: Optional[int] = None
    annual_leave_total: Optional[float] = Field(None, ge=0, le=365)
    sick_leave_total: Optional[float] = Field(None, ge=0, le=365)
    casual_leave_total: Optional[float] = Field(None, ge=0, le=365)


def _num(v) -> float:
    return float(v or 0)


def _balance_row(client, user_id: str, year: int) -> dict:
    res = client.table("leave_balances").select("*").eq("user_id", user_id).eq("year", year).execute()
    if res.data:
        return res.data[0]
    return client.table("leave_balances").insert({"user_id": user_id, "year": year, **DEFAULT_TOTALS}).execute().data[0]


def _balance_summary(client, user_id: str, year: int) -> dict:
    """Totals, used, pending (requested but not yet decided) and available per type."""
    row = _balance_row(client, user_id, year)
    pending = client.table("leave_requests").select("leave_type, days_count").eq("user_id", user_id).eq(
        "status", "pending").gte("start_date", f"{year}-01-01").lte("start_date", f"{year}-12-31").execute().data or []
    out = {"year": year, "id": row["id"], "user_id": user_id, "types": {}}
    for t in BALANCED_TYPES:
        total, used = _num(row.get(f"{t}_leave_total")), _num(row.get(f"{t}_leave_used"))
        pend = sum(_num(p["days_count"]) for p in pending if p["leave_type"] == t)
        out["types"][t] = {"total": total, "used": used, "pending": pend, "available": round(total - used - pend, 1)}
        # flat keys kept for existing UI
        out[f"{t}_leave_total"], out[f"{t}_leave_used"] = total, used
    return out


def _sync_attendance_for_leave(client, leave: dict, settings: dict, approved: bool):
    """Approved leave turns already-marked absences into 'on_leave'; cancelling an approved
    leave turns those days back into absences (past) or clears them (future)."""
    today = local_today(settings).isoformat()
    q = client.table("attendance").update({"status": "on_leave" if approved else "absent",
                                           "remarks": f"Approved {leave['leave_type']} leave" if approved else "Leave cancelled"})
    q = q.eq("user_id", leave["user_id"]).gte("attendance_date", leave["start_date"]).lte("attendance_date", leave["end_date"])
    if approved:
        q.eq("status", "absent").execute()
    else:
        q.eq("status", "on_leave").lte("attendance_date", today).execute()
        client.table("attendance").delete().eq("user_id", leave["user_id"]).eq("status", "on_leave").gt(
            "attendance_date", today).gte("attendance_date", leave["start_date"]).lte("attendance_date", leave["end_date"]).execute()


@router.get("/types")
def leave_types(user: dict = Depends(get_current_user)):
    return {"types": list(LEAVE_TYPES)}


@router.get("/balance")
def get_leave_balance(employee_id: Optional[str] = None, year: Optional[int] = None,
                      user: dict = Depends(get_current_user)):
    client = get_supabase_client()
    target = employee_id or user["id"]
    if target != user["id"]:
        emp = client.table("profiles").select("id, manager_id").eq("id", target).execute().data
        if not emp or not can_manage(user, emp[0]):
            raise HTTPException(status_code=403, detail="You can only view your own or your team's balance")
    return _balance_summary(client, target, year or local_today(get_settings(client)).year)


@router.put("/balance/{employee_id}")
def adjust_balance(employee_id: str, payload: AdjustBalanceRequest, actor: dict = Depends(require_hr)):
    """HR sets an employee's yearly leave quotas."""
    client = get_supabase_client()
    year = payload.year or local_today(get_settings(client)).year
    row = _balance_row(client, employee_id, year)
    data = {k: v for k, v in payload.model_dump(exclude={"year"}).items() if v is not None}
    if not data:
        raise HTTPException(status_code=400, detail="Nothing to update")
    client.table("leave_balances").update(data).eq("id", row["id"]).execute()
    log_activity(client, actor, action="leave_balance_adjusted", description=f"Adjusted {year} leave quotas",
                 entity_type="employee", entity_id=employee_id, metadata=data)
    return _balance_summary(client, employee_id, year)


@router.get("/requests")
def list_leave_requests(scope: str = "mine", status_filter: Optional[str] = None,
                        user: dict = Depends(get_current_user)):
    """scope: mine (own), team (a manager's direct reports), all (HR/Admin)."""
    client = get_supabase_client()

    def build():
        q = client.table("leave_requests").select(f"*, {PROFILE_JOIN}")
        if scope == "all" and is_hr(user):
            pass
        elif scope in ("team", "all"):
            ids = team_ids(client, user["id"]) or ["00000000-0000-0000-0000-000000000000"]
            q = q.in_("user_id", ids)
        else:
            q = q.eq("user_id", user["id"])
        if status_filter:
            q = q.eq("status", status_filter)
        return q.order("created_at", desc=True)

    return fetch_all(build)


@router.post("/request", status_code=status.HTTP_201_CREATED)
def apply_leave(payload: CreateLeaveRequest, user: dict = Depends(get_current_user)):
    if payload.leave_type not in LEAVE_TYPES:
        raise HTTPException(status_code=400, detail=f"Leave type must be one of: {', '.join(LEAVE_TYPES)}")
    if payload.end_date < payload.start_date:
        raise HTTPException(status_code=400, detail="End date cannot be earlier than start date")
    if payload.start_date.year != payload.end_date.year:
        raise HTTPException(status_code=400, detail="A leave cannot span two calendar years; submit one request per year")
    if payload.is_half_day:
        if payload.start_date != payload.end_date:
            raise HTTPException(status_code=400, detail="A half-day leave must start and end on the same date")
        if payload.half_day_session not in ("first_half", "second_half"):
            raise HTTPException(status_code=400, detail="Choose the first half or second half of the day")

    client = get_supabase_client()
    settings = get_settings(client)
    today = local_today(settings)
    if payload.start_date < today - datetime.timedelta(days=30):
        raise HTTPException(status_code=400, detail="Leave can be applied at most 30 days in the past")

    days = working_dates(client, settings, payload.start_date, payload.end_date)
    if not days:
        raise HTTPException(status_code=400, detail="The selected dates are all weekends or holidays; no leave is needed")
    days_count = 0.5 if payload.is_half_day else float(len(days))

    clash = client.table("leave_requests").select("id, start_date, end_date, status").eq("user_id", user["id"]).in_(
        "status", ["pending", "approved"]).lte("start_date", payload.end_date.isoformat()).gte(
        "end_date", payload.start_date.isoformat()).execute().data
    if clash:
        c = clash[0]
        raise HTTPException(status_code=400, detail=f"Overlaps your {c['status']} leave from {c['start_date']} to {c['end_date']}")

    if payload.leave_type in BALANCED_TYPES:
        avail = _balance_summary(client, user["id"], payload.start_date.year)["types"][payload.leave_type]["available"]
        if days_count > avail:
            raise HTTPException(status_code=400, detail=f"Not enough {payload.leave_type} leave: {avail:g} day(s) available, "
                                                        f"{days_count:g} requested. Apply as unpaid leave for the rest.")

    leave = client.table("leave_requests").insert({
        "user_id": user["id"], "leave_type": payload.leave_type,
        "start_date": payload.start_date.isoformat(), "end_date": payload.end_date.isoformat(),
        "days_count": days_count, "reason": payload.reason.strip(), "status": "pending",
        "is_half_day": payload.is_half_day, "half_day_session": payload.half_day_session if payload.is_half_day else None,
    }).execute().data[0]

    log_activity(client, user, action="leave_requested",
                 description=f"Applied for {days_count:g} day(s) of {payload.leave_type} leave "
                             f"({payload.start_date} to {payload.end_date})",
                 entity_type="leave_request", entity_id=leave["id"])
    notify_approvers(client, user, "leave_request", "New leave request",
                     f"{user['full_name']} requested {days_count:g} day(s) of {payload.leave_type} leave "
                     f"from {payload.start_date:%d %b} to {payload.end_date:%d %b}.", "leaves")
    return {"message": f"Leave request submitted for {days_count:g} working day(s)", "request": leave}


@router.put("/request/{request_id}")
def review_leave(request_id: str, payload: ReviewLeaveRequest, user: dict = Depends(get_current_user)):
    """The employee's reporting manager, HR or Admin approves or rejects a pending request."""
    if payload.status not in ("approved", "rejected"):
        raise HTTPException(status_code=400, detail="Status must be 'approved' or 'rejected'")
    client = get_supabase_client()
    res = client.table("leave_requests").select(f"*, {PROFILE_JOIN}").eq("id", request_id).execute()
    if not res.data:
        raise HTTPException(status_code=404, detail="Leave request not found")
    leave = res.data[0]
    emp = {**(leave.get("profiles") or {}), "id": leave["user_id"]}
    if not can_manage(user, emp):
        raise HTTPException(status_code=403, detail="Only this employee's manager, HR or Admin can review this request")
    if leave["status"] != "pending":
        raise HTTPException(status_code=409, detail=f"This request is already {leave['status']}")

    days, ltype = _num(leave["days_count"]), leave["leave_type"]
    if payload.status == "approved" and ltype in BALANCED_TYPES:
        year = int(leave["start_date"][:4])
        row = _balance_row(client, leave["user_id"], year)
        client.table("leave_balances").update({f"{ltype}_leave_used": _num(row.get(f"{ltype}_leave_used")) + days}).eq(
            "id", row["id"]).execute()

    updated = client.table("leave_requests").update({
        "status": payload.status, "reviewed_by": user["id"],
        "reviewed_at": datetime.datetime.now(datetime.timezone.utc).isoformat(),
        "admin_remarks": payload.admin_remarks,
    }).eq("id", request_id).eq("status", "pending").execute().data
    if payload.status == "approved":
        _sync_attendance_for_leave(client, leave, get_settings(client), approved=True)

    name = emp.get("full_name", "employee")
    log_activity(client, user, action=f"leave_{payload.status}",
                 description=f"{payload.status.capitalize()} {days:g} day(s) of {ltype} leave for {name}",
                 entity_type="leave_request", entity_id=request_id, metadata={"remarks": payload.admin_remarks})
    notify_user(client, leave["user_id"], f"leave_{payload.status}", f"Leave {payload.status}",
                f"Your {ltype} leave ({leave['start_date']} to {leave['end_date']}) was {payload.status} by {user['full_name']}"
                + (f": {payload.admin_remarks}" if payload.admin_remarks else "."), "leaves")
    return {"message": f"Leave request {payload.status}", "request": updated[0] if updated else leave}


@router.post("/request/{request_id}/cancel")
def cancel_leave(request_id: str, user: dict = Depends(get_current_user)):
    """Employees cancel their pending leave, or approved leave that hasn't started.
    HR/Admin can cancel any approved leave. Used days go back to the balance."""
    client = get_supabase_client()
    settings = get_settings(client)
    res = client.table("leave_requests").select("*").eq("id", request_id).execute()
    if not res.data:
        raise HTTPException(status_code=404, detail="Leave request not found")
    leave = res.data[0]
    own = leave["user_id"] == user["id"]
    if not (own or is_hr(user)):
        raise HTTPException(status_code=403, detail="You can only cancel your own leave")
    if leave["status"] not in ("pending", "approved"):
        raise HTTPException(status_code=409, detail=f"This request is already {leave['status']}")
    if leave["status"] == "approved" and not is_hr(user) and leave["start_date"] <= local_today(settings).isoformat():
        raise HTTPException(status_code=400, detail="This leave has already started; ask HR to cancel it")

    if leave["status"] == "approved":
        if leave["leave_type"] in BALANCED_TYPES:
            row = _balance_row(client, leave["user_id"], int(leave["start_date"][:4]))
            col = f"{leave['leave_type']}_leave_used"
            client.table("leave_balances").update({col: max(0.0, _num(row.get(col)) - _num(leave["days_count"]))}).eq(
                "id", row["id"]).execute()
        _sync_attendance_for_leave(client, leave, settings, approved=False)

    client.table("leave_requests").update({
        "status": "cancelled", "cancelled_at": datetime.datetime.now(datetime.timezone.utc).isoformat(),
    }).eq("id", request_id).execute()
    log_activity(client, user, action="leave_cancelled",
                 description=f"Cancelled {leave['leave_type']} leave {leave['start_date']} to {leave['end_date']}",
                 entity_type="leave_request", entity_id=request_id)
    if not own:
        notify_user(client, leave["user_id"], "leave_cancelled", "Leave cancelled",
                    f"Your {leave['leave_type']} leave ({leave['start_date']} to {leave['end_date']}) was cancelled by {user['full_name']}.",
                    "leaves")
    return {"message": "Leave cancelled"}
