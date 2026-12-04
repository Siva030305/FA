from fastapi import APIRouter, HTTPException, Depends
from pydantic import BaseModel, Field
from typing import Optional
import datetime
from app.db.supabase_client import get_admin_supabase_client
from app.routers.auth import get_current_user
from app.services.activity_log_service import log_activity

router = APIRouter(prefix="/api/daily-reports", tags=["Daily Work Reports"])


class DailyReportRequest(BaseModel):
    report_date: Optional[datetime.date] = None
    tasks_completed: str = Field(..., min_length=1)
    hours_worked: Optional[float] = Field(None, ge=0, le=24)
    blockers: Optional[str] = None
    plan_for_tomorrow: Optional[str] = None
    additional_notes: Optional[str] = None


@router.post("")
def submit_daily_report(payload: DailyReportRequest, user: dict = Depends(get_current_user)):
    """Submit (or overwrite) the work report for a given day."""
    client = get_admin_supabase_client()

    report_date = payload.report_date or datetime.date.today()
    if report_date > datetime.date.today():
        raise HTTPException(status_code=400, detail="Cannot submit a report for a future date")

    data = {
        "user_id": user["id"],
        "report_date": report_date.isoformat(),
        "tasks_completed": payload.tasks_completed.strip(),
        "hours_worked": payload.hours_worked,
        "blockers": payload.blockers,
        "plan_for_tomorrow": payload.plan_for_tomorrow,
        "additional_notes": payload.additional_notes,
        "updated_at": datetime.datetime.now(datetime.timezone.utc).isoformat(),
    }

    try:
        res = client.table("daily_reports").upsert(data, on_conflict="user_id,report_date").execute()
        record = res.data[0] if res.data else data
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Failed to save daily report: {str(e)}")

    log_activity(
        client, user,
        action="daily_report_submit",
        description=f"Submitted daily work report for {report_date.isoformat()}",
        entity_type="daily_report",
        entity_id=record.get("id"),
    )

    return {"message": "Daily report submitted successfully", "report": record}


@router.get("")
def list_daily_reports(
    employee_id: Optional[str] = None,
    date: Optional[datetime.date] = None,
    start_date: Optional[datetime.date] = None,
    end_date: Optional[datetime.date] = None,
    user: dict = Depends(get_current_user),
):
    """Employees see their own reports; founders see everyone's."""
    client = get_admin_supabase_client()

    if user["role"] != "founder":
        if employee_id and employee_id != user["id"]:
            raise HTTPException(status_code=403, detail="You can only view your own reports")
        employee_id = user["id"]

    try:
        query = client.table("daily_reports").select(
            "*, profiles:user_id(full_name, employee_code, department, designation)"
        )
        if employee_id:
            query = query.eq("user_id", employee_id)
        if date:
            query = query.eq("report_date", date.isoformat())
        if start_date:
            query = query.gte("report_date", start_date.isoformat())
        if end_date:
            query = query.lte("report_date", end_date.isoformat())

        res = query.order("report_date", desc=True).limit(500).execute()
        return res.data or []
    except Exception as e:
        if "daily_reports" in str(e):
            return []
        raise HTTPException(status_code=500, detail=str(e))


@router.get("/missing")
def list_missing_reports(
    date: Optional[datetime.date] = None,
    user: dict = Depends(get_current_user),
):
    """Founder sees which employees haven't filed a report for the given day."""
    if user["role"] != "founder":
        raise HTTPException(status_code=403, detail="Founder privileges required")

    client = get_admin_supabase_client()
    target = date or datetime.date.today()

    try:
        employees = client.table("profiles").select(
            "id, full_name, employee_code, department"
        ).eq("role", "employee").eq("is_active", True).execute().data or []

        submitted = client.table("daily_reports").select("user_id").eq(
            "report_date", target.isoformat()
        ).execute().data or []
        submitted_ids = {r["user_id"] for r in submitted}

        return {
            "date": target.isoformat(),
            "missing": [e for e in employees if e["id"] not in submitted_ids],
            "submitted_count": len(submitted_ids),
            "total_employees": len(employees),
        }
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))
