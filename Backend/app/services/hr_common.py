"""Shared HR helpers: company settings, timezone-correct dates, working-day maths,
paged fetches and employee notifications."""
import datetime
import logging

import pytz

logger = logging.getLogger("hr_common")

DEFAULT_TZ = "Asia/Kolkata"
DEFAULT_WORKING_DAYS = [1, 2, 3, 4, 5]  # ISO weekdays, Monday = 1
PAGE = 1000  # PostgREST returns at most 1000 rows per request


def get_settings(client) -> dict:
    try:
        res = client.table("company_settings").select("*").limit(1).execute()
        return res.data[0] if res.data else {}
    except Exception:
        return {}


def company_tz(settings: dict):
    try:
        return pytz.timezone(settings.get("timezone") or DEFAULT_TZ)
    except pytz.UnknownTimeZoneError:
        return pytz.timezone(DEFAULT_TZ)


def local_now(settings: dict) -> datetime.datetime:
    return datetime.datetime.now(company_tz(settings))


def local_today(settings: dict) -> datetime.date:
    return local_now(settings).date()


def working_days_set(settings: dict) -> set:
    return set(settings.get("working_days") or DEFAULT_WORKING_DAYS)


def holiday_dates(client, start: datetime.date, end: datetime.date) -> set:
    try:
        res = client.table("holidays").select("holiday_date").gte(
            "holiday_date", start.isoformat()).lte("holiday_date", end.isoformat()).execute()
        return {r["holiday_date"] for r in res.data or []}
    except Exception:
        return set()


def working_dates(client, settings: dict, start: datetime.date, end: datetime.date) -> list:
    """Dates in [start, end] that are working days and not holidays."""
    days = working_days_set(settings)
    hols = holiday_dates(client, start, end)
    out, d = [], start
    while d <= end:
        if d.isoweekday() in days and d.isoformat() not in hols:
            out.append(d)
        d += datetime.timedelta(days=1)
    return out


def fetch_all(build_query) -> list:
    """Run a PostgREST query page by page. `build_query()` must return a fresh,
    ordered query each call (the 1000-row cap otherwise truncates silently)."""
    rows, start = [], 0
    while True:
        batch = build_query().range(start, start + PAGE - 1).execute().data or []
        rows.extend(batch)
        if len(batch) < PAGE:
            return rows
        start += PAGE


def notify_user(client, user_id: str, notif_type: str, title: str, message: str, link_tab: str = None):
    """Never raises: a failed notification must not break the action it reports."""
    if not user_id:
        return
    try:
        client.table("user_notifications").insert({
            "user_id": user_id, "type": notif_type, "title": title,
            "message": message, "link_tab": link_tab,
        }).execute()
    except Exception as e:
        logger.warning(f"Failed to notify {user_id}: {e}")


def hr_user_ids(client) -> list:
    try:
        res = client.table("profiles").select("id").in_("role", ["founder", "hr"]).eq("is_active", True).execute()
        return [r["id"] for r in res.data or []]
    except Exception:
        return []


def notify_approvers(client, employee: dict, notif_type: str, title: str, message: str, link_tab: str = None):
    """Tell the employee's reporting manager, or HR/admin when there is none."""
    targets = [employee["manager_id"]] if employee.get("manager_id") else hr_user_ids(client)
    for uid in targets:
        if uid != employee.get("id"):
            notify_user(client, uid, notif_type, title, message, link_tab)
