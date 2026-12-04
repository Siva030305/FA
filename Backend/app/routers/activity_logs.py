from fastapi import APIRouter, HTTPException, Depends
from typing import Optional
from app.db.supabase_client import get_admin_supabase_client
from app.routers.auth import require_founder

router = APIRouter(prefix="/api/activity-logs", tags=["Activity Logs"])


@router.get("")
def list_activity_logs(
    limit: int = 100,
    offset: int = 0,
    action: Optional[str] = None,
    actor_id: Optional[str] = None,
    founder: dict = Depends(require_founder),
):
    """Founder views the audit trail, newest first."""
    client = get_admin_supabase_client()
    try:
        query = client.table("activity_logs").select("*", count="exact")
        if action:
            query = query.eq("action", action)
        if actor_id:
            query = query.eq("actor_id", actor_id)

        res = query.order("created_at", desc=True).range(offset, offset + limit - 1).execute()
        return {"logs": res.data or [], "total": res.count or 0}
    except Exception as e:
        if "activity_logs" in str(e):
            return {"logs": [], "total": 0}
        raise HTTPException(status_code=500, detail=str(e))
