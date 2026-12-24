from fastapi import APIRouter, HTTPException, Depends
from typing import Optional
import datetime
from collections import defaultdict
from app.db.supabase_client import get_admin_supabase_client
from app.routers.auth import require_hr, get_current_user

router = APIRouter(prefix="/api/reports", tags=["Reports & Analytics"])


@router.get("/late-attendance")
def late_attendance_report(
    start_date: Optional[datetime.date] = None,
    end_date: Optional[datetime.date] = None,
    founder: dict = Depends(require_hr),
):
    """
    Late attendance analytics: per-employee totals, day-by-day records,
    and a monthly trend across the selected window.
    """
    client = get_admin_supabase_client()

    from app.services.hr_common import local_today, get_settings
    today = local_today(get_settings(client))
    end = end_date or today
    start = start_date or end.replace(day=1)

    if start > end:
        raise HTTPException(status_code=400, detail="start_date must not be after end_date")

    # Per-employee summary via RPC, with a Python fallback if the function is absent.
    summary = []
    try:
        rpc_res = client.rpc("get_late_attendance_summary", {
            "p_start": start.isoformat(),
            "p_end": end.isoformat(),
        }).execute()
        summary = rpc_res.data or []
    except Exception:
        summary = []

    try:
        from app.services.hr_common import fetch_all
        late_records = fetch_all(lambda: client.table("attendance").select(
            "id, user_id, attendance_date, status, check_in_time, is_inside_geofence, "
            "distance_from_office_meters, remarks, "
            "profiles:user_id(full_name, employee_code, department, designation)"
        ).gte("attendance_date", start.isoformat()).lte(
            "attendance_date", end.isoformat()
        ).eq("status", "late").order("attendance_date", desc=True).order("id"))
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Failed to load attendance records: {str(e)}")

    # Fallback summary computed from the late records themselves.
    if not summary:
        grouped = defaultdict(lambda: {"late_count": 0})
        for rec in late_records:
            prof = rec.get("profiles") or {}
            key = rec["user_id"]
            grouped[key]["user_id"] = key
            grouped[key]["full_name"] = prof.get("full_name", "Unknown")
            grouped[key]["employee_code"] = prof.get("employee_code")
            grouped[key]["department"] = prof.get("department")
            grouped[key]["late_count"] += 1
        summary = sorted(grouped.values(), key=lambda r: -r["late_count"])

    # Monthly trend
    monthly = defaultdict(int)
    for rec in late_records:
        monthly[rec["attendance_date"][:7]] += 1
    trend = [{"month": m, "late_count": c} for m, c in sorted(monthly.items())]

    return {
        "start_date": start.isoformat(),
        "end_date": end.isoformat(),
        "total_late": len(late_records),
        "employees_affected": len([s for s in summary if (s.get("late_count") or 0) > 0]),
        "summary": summary,
        "records": late_records,
        "monthly_trend": trend,
    }


@router.get("/celebrations")
def upcoming_celebrations(days: int = 30, user: dict = Depends(get_current_user)):
    """Upcoming birthdays and work anniversaries within the next N days."""
    client = get_admin_supabase_client()
    days = max(1, min(days, 365))

    try:
        res = client.rpc("get_upcoming_celebrations", {"p_days": days}).execute()
        rows = res.data or []
    except Exception:
        rows = _celebrations_fallback(client, days)

    today_events = [r for r in rows if r.get("days_until") == 0]
    return {
        "days": days,
        "today": today_events,
        "upcoming": [r for r in rows if r.get("days_until", 0) > 0],
        "all": rows,
    }


def _celebrations_fallback(client, days: int):
    """Compute celebrations in Python when the SQL helper isn't installed yet."""
    try:
        res = client.table("profiles").select(
            "id, full_name, employee_code, department, designation, avatar_url, "
            "date_of_birth, date_of_joining"
        ).eq("is_active", True).execute()
        people = res.data or []
    except Exception:
        return []

    from app.services.hr_common import local_today, get_settings
    today = local_today(get_settings(client))
    out = []

    def next_occurrence(original: datetime.date):
        try:
            candidate = original.replace(year=today.year)
        except ValueError:  # Feb 29 in a non-leap year
            candidate = datetime.date(today.year, 3, 1)
        if candidate < today:
            try:
                candidate = original.replace(year=today.year + 1)
            except ValueError:
                candidate = datetime.date(today.year + 1, 3, 1)
        return candidate

    for p in people:
        base = {
            "user_id": p["id"],
            "full_name": p.get("full_name"),
            "employee_code": p.get("employee_code"),
            "department": p.get("department"),
            "designation": p.get("designation"),
            "avatar_url": p.get("avatar_url"),
        }

        for field, etype in (("date_of_birth", "birthday"), ("date_of_joining", "anniversary")):
            raw = p.get(field)
            if not raw:
                continue
            original = datetime.date.fromisoformat(raw)
            if etype == "anniversary" and original >= today:
                continue
            occ = next_occurrence(original)
            delta = (occ - today).days
            if delta <= days:
                out.append({
                    **base,
                    "event_type": etype,
                    "event_date": occ.isoformat(),
                    "days_until": delta,
                    "years_count": occ.year - original.year,
                })

    return sorted(out, key=lambda r: r["days_until"])
