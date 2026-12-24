"""Attendance correction (regularisation) requests: an employee who forgot to check in/out,
or whose scan failed, asks their manager/HR to fix a day's record."""
import datetime
from typing import Optional

from fastapi import APIRouter, HTTPException, Depends, status
from pydantic import BaseModel, Field

from app.db.supabase_client import get_supabase_client
from app.routers.auth import get_current_user, can_manage, is_hr, team_ids
from app.services.activity_log_service import log_activity
from app.services.hr_common import (get_settings, company_tz, local_today, fetch_all,
                                    notify_user, notify_approvers)

router = APIRouter(prefix="/api/corrections", tags=["Attendance Corrections"])
JOIN = "profiles:user_id(full_name, employee_code, department, manager_id)"
NO_IDS = ["00000000-0000-0000-0000-000000000000"]


class CorrectionRequest(BaseModel):
    attendance_date: datetime.date
    check_in: Optional[str] = None   # "HH:MM" company local time
    check_out: Optional[str] = None
    reason: str = Field(..., min_length=5, max_length=1000)


class ReviewCorrection(BaseModel):
    status: str  # approved | rejected
    remarks: Optional[str] = None


def _local_ts(settings: dict, day: datetime.date, hhmm: Optional[str]) -> Optional[datetime.datetime]:
    if not hhmm:
        return None
    try:
        t = datetime.datetime.strptime(hhmm.strip()[:5], "%H:%M").time()
    except ValueError:
        raise HTTPException(status_code=400, detail="Times must be in HH:MM format")
    return company_tz(settings).localize(datetime.datetime.combine(day, t))


@router.post("", status_code=status.HTTP_201_CREATED)
def submit_correction(payload: CorrectionRequest, user: dict = Depends(get_current_user)):
    client = get_supabase_client()
    settings = get_settings(client)
    today = local_today(settings)
    if payload.attendance_date > today:
        raise HTTPException(status_code=400, detail="You can't correct a future date")
    if payload.attendance_date < today - datetime.timedelta(days=30):
        raise HTTPException(status_code=400, detail="Corrections are allowed only for the last 30 days")
    if not payload.check_in and not payload.check_out:
        raise HTTPException(status_code=400, detail="Give the correct check-in and/or check-out time")
    ci = _local_ts(settings, payload.attendance_date, payload.check_in)
    co = _local_ts(settings, payload.attendance_date, payload.check_out)
    if ci and co and co <= ci:
        raise HTTPException(status_code=400, detail="Check-out must be after check-in")
    if co and co > datetime.datetime.now(datetime.timezone.utc):
        raise HTTPException(status_code=400, detail="Check-out time is in the future")

    dup = client.table("attendance_corrections").select("id").eq("user_id", user["id"]).eq(
        "attendance_date", payload.attendance_date.isoformat()).eq("status", "pending").execute().data
    if dup:
        raise HTTPException(status_code=409, detail="You already have a pending correction for this date")

    row = client.table("attendance_corrections").insert({
        "user_id": user["id"], "attendance_date": payload.attendance_date.isoformat(),
        "requested_check_in": ci.isoformat() if ci else None,
        "requested_check_out": co.isoformat() if co else None,
        "reason": payload.reason.strip(),
    }).execute().data[0]
    log_activity(client, user, action="correction_requested",
                 description=f"Requested attendance correction for {payload.attendance_date}",
                 entity_type="attendance_correction", entity_id=row["id"])
    notify_approvers(client, user, "correction_request", "Attendance correction request",
                     f"{user['full_name']} asked to correct attendance for {payload.attendance_date:%d %b %Y}.",
                     "corrections")
    return {"message": "Correction request submitted", "request": row}


@router.get("")
def list_corrections(scope: str = "mine", status_filter: Optional[str] = None,
                     user: dict = Depends(get_current_user)):
    client = get_supabase_client()

    def build():
        q = client.table("attendance_corrections").select(f"*, {JOIN}")
        if scope == "all" and is_hr(user):
            pass
        elif scope in ("team", "all"):
            q = q.in_("user_id", team_ids(client, user["id"]) or NO_IDS)
        else:
            q = q.eq("user_id", user["id"])
        if status_filter:
            q = q.eq("status", status_filter)
        return q.order("created_at", desc=True)
    return fetch_all(build)


@router.put("/{correction_id}")
def review_correction(correction_id: str, payload: ReviewCorrection, user: dict = Depends(get_current_user)):
    if payload.status not in ("approved", "rejected"):
        raise HTTPException(status_code=400, detail="Status must be 'approved' or 'rejected'")
    client = get_supabase_client()
    res = client.table("attendance_corrections").select(f"*, {JOIN}").eq("id", correction_id).execute().data
    if not res:
        raise HTTPException(status_code=404, detail="Correction request not found")
    req = res[0]
    emp = {**(req.get("profiles") or {}), "id": req["user_id"]}
    if not can_manage(user, emp):
        raise HTTPException(status_code=403, detail="Only this employee's manager, HR or Admin can review this")
    if req["status"] != "pending":
        raise HTTPException(status_code=409, detail=f"This request is already {req['status']}")

    if payload.status == "approved":
        settings = get_settings(client)
        tz = company_tz(settings)
        existing = client.table("attendance").select("*").eq("user_id", req["user_id"]).eq(
            "attendance_date", req["attendance_date"]).execute().data
        cur = existing[0] if existing else {}
        ci = req.get("requested_check_in") or cur.get("check_in_time")
        co = req.get("requested_check_out") or cur.get("check_out_time")
        if not ci:
            raise HTTPException(status_code=400, detail="No check-in time on record or in the request; it can't be approved")
        ci_local = datetime.datetime.fromisoformat(ci).astimezone(tz)
        start = datetime.datetime.strptime(str(settings.get("work_start_time") or "09:00:00")[:8], "%H:%M:%S")
        cutoff = (start + datetime.timedelta(minutes=int(settings.get("grace_period_minutes") or 15))).time()
        new_status = "late" if ci_local.time() > cutoff else "present"
        data = {"check_in_time": ci, "check_out_time": co, "status": new_status,
                "remarks": f"Corrected by {user['full_name']}"}
        if cur:
            client.table("attendance").update(data).eq("id", cur["id"]).execute()
        else:
            client.table("attendance").insert({"user_id": req["user_id"], "attendance_date": req["attendance_date"],
                                               **data}).execute()

    client.table("attendance_corrections").update({
        "status": payload.status, "reviewed_by": user["id"],
        "reviewed_at": datetime.datetime.now(datetime.timezone.utc).isoformat(),
        "reviewer_remarks": payload.remarks,
    }).eq("id", correction_id).execute()
    log_activity(client, user, action=f"correction_{payload.status}",
                 description=f"{payload.status.capitalize()} attendance correction for {emp.get('full_name')} "
                             f"on {req['attendance_date']}",
                 entity_type="attendance_correction", entity_id=correction_id)
    notify_user(client, req["user_id"], f"correction_{payload.status}", f"Attendance correction {payload.status}",
                f"Your correction for {req['attendance_date']} was {payload.status} by {user['full_name']}"
                + (f": {payload.remarks}" if payload.remarks else "."), "attendance")
    return {"message": f"Correction {payload.status}"}


@router.post("/{correction_id}/cancel")
def cancel_correction(correction_id: str, user: dict = Depends(get_current_user)):
    client = get_supabase_client()
    res = client.table("attendance_corrections").select("id, user_id, status").eq("id", correction_id).execute().data
    if not res or res[0]["user_id"] != user["id"]:
        raise HTTPException(status_code=404, detail="Correction request not found")
    if res[0]["status"] != "pending":
        raise HTTPException(status_code=409, detail="Only pending requests can be cancelled")
    client.table("attendance_corrections").update({"status": "cancelled"}).eq("id", correction_id).execute()
    return {"message": "Correction request cancelled"}
