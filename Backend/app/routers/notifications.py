from fastapi import APIRouter, HTTPException, Depends
from typing import Optional
from app.db.supabase_client import get_supabase_client
from app.routers.auth import require_founder
import logging

logger = logging.getLogger("notifications")
router = APIRouter(prefix="/api/notifications", tags=["Admin Notifications"])


def _safe_query(fn):
    """Gracefully handle missing admin_notifications table."""
    try:
        return fn()
    except Exception as e:
        if "admin_notifications" in str(e) and ("PGRST205" in str(e) or "404" in str(e) or "not found" in str(e).lower()):
            logger.warning("admin_notifications table not found. Run the migration SQL in Supabase.")
            return None
        raise


@router.get("")
def get_notifications(
    limit: int = 50,
    unread_only: bool = False,
    founder: dict = Depends(require_founder),
):
    """Fetch admin notifications, newest first."""
    client = get_supabase_client()

    def query():
        q = client.table("admin_notifications").select(
            "*, profiles:employee_id(full_name, employee_code)"
        )
        if unread_only:
            q = q.eq("is_read", False)
        return q.order("created_at", desc=True).limit(limit).execute()

    res = _safe_query(query)
    return res.data if res else []


@router.get("/unread-count")
def get_unread_count(founder: dict = Depends(require_founder)):
    """Return count of unread notifications."""
    client = get_supabase_client()

    def query():
        return client.table("admin_notifications").select("id", count="exact").eq("is_read", False).execute()

    res = _safe_query(query)
    return {"count": res.count if res else 0}


@router.put("/{notification_id}/read")
def mark_as_read(notification_id: str, founder: dict = Depends(require_founder)):
    """Mark a single notification as read."""
    client = get_supabase_client()
    try:
        res = client.table("admin_notifications").update({"is_read": True}).eq("id", notification_id).execute()
        if not res.data:
            raise HTTPException(status_code=404, detail="Notification not found")
    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))
    return {"success": True}


@router.put("/mark-all-read")
def mark_all_read(founder: dict = Depends(require_founder)):
    """Mark all notifications as read."""
    client = get_supabase_client()
    try:
        client.table("admin_notifications").update({"is_read": True}).eq("is_read", False).execute()
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))
    return {"success": True}


@router.delete("/{notification_id}")
def delete_notification(notification_id: str, founder: dict = Depends(require_founder)):
    """Delete a notification."""
    client = get_supabase_client()
    try:
        client.table("admin_notifications").delete().eq("id", notification_id).execute()
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))
    return {"success": True}
