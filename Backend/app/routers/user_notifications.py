from fastapi import APIRouter, HTTPException, Depends
from app.db.supabase_client import get_supabase_client
from app.routers.auth import get_current_user

router = APIRouter(prefix="/api/me/notifications", tags=["My Notifications"])


@router.get("")
def list_my_notifications(limit: int = 30, unread_only: bool = False, user: dict = Depends(get_current_user)):
    client = get_supabase_client()
    q = client.table("user_notifications").select("*").eq("user_id", user["id"])
    if unread_only:
        q = q.eq("is_read", False)
    return q.order("created_at", desc=True).limit(min(max(limit, 1), 100)).execute().data or []


@router.get("/unread-count")
def my_unread_count(user: dict = Depends(get_current_user)):
    client = get_supabase_client()
    res = client.table("user_notifications").select("id", count="exact").eq("user_id", user["id"]).eq(
        "is_read", False).execute()
    return {"count": res.count or 0}


@router.put("/read-all")
def mark_all_mine_read(user: dict = Depends(get_current_user)):
    client = get_supabase_client()
    client.table("user_notifications").update({"is_read": True}).eq("user_id", user["id"]).eq("is_read", False).execute()
    return {"success": True}


@router.put("/{notification_id}/read")
def mark_mine_read(notification_id: str, user: dict = Depends(get_current_user)):
    client = get_supabase_client()
    res = client.table("user_notifications").update({"is_read": True}).eq("id", notification_id).eq(
        "user_id", user["id"]).execute()
    if not res.data:
        raise HTTPException(status_code=404, detail="Notification not found")
    return {"success": True}
