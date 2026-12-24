import logging
import datetime

from apscheduler.schedulers.asyncio import AsyncIOScheduler
from apscheduler.triggers.interval import IntervalTrigger

from app.db.supabase_client import get_supabase_client
from app.services.hr_common import get_settings, local_now, working_days_set, holiday_dates

logger = logging.getLogger("attendance_scheduler")
scheduler = AsyncIOScheduler()


def run_morning_absence_check(force: bool = False):
    """Marks today's no-shows absent (or on_leave when they have approved leave).

    Runs every 10 minutes but only acts on a working, non-holiday day after
    work start + grace period, in the company timezone. The RPC is idempotent
    (ON CONFLICT DO NOTHING), so repeated runs are harmless. `force` skips the
    time-of-day gate for a manual run by HR."""
    try:
        client = get_supabase_client()
        settings = get_settings(client)
        now = local_now(settings)
        today = now.date()
        if not force:
            if today.isoweekday() not in working_days_set(settings):
                return 0
            if today.isoformat() in holiday_dates(client, today, today):
                return 0
            start = datetime.datetime.strptime(str(settings.get("work_start_time") or "09:00:00")[:8], "%H:%M:%S").time()
            cutoff = (datetime.datetime.combine(today, start)
                      + datetime.timedelta(minutes=int(settings.get("grace_period_minutes") or 15))).time()
            if now.time() < cutoff:
                return 0
        res = client.rpc("mark_morning_absentees", {"target_date": today.isoformat()}).execute()
        count = res.data if res.data is not None else 0
        if count:
            logger.info(f"Absence check for {today}: marked {count} record(s).")
        return count
    except Exception as e:
        logger.error(f"Error executing morning absence check: {e}")
        return None


def start_scheduler():
    if not scheduler.running:
        scheduler.add_job(
            run_morning_absence_check,
            trigger=IntervalTrigger(minutes=10),
            id="daily_morning_absence_job",
            replace_existing=True,
            next_run_time=datetime.datetime.now() + datetime.timedelta(seconds=30),
        )
        scheduler.start()
        logger.info("Attendance scheduler started (absence check every 10 minutes).")


def shutdown_scheduler():
    if scheduler.running:
        scheduler.shutdown(wait=False)
        logger.info("Attendance scheduler stopped.")
