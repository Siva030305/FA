from fastapi import APIRouter, HTTPException, Depends, status
from pydantic import BaseModel
from typing import Optional, List
import datetime
from app.db.supabase_client import get_admin_supabase_client
from app.routers.auth import require_founder

router = APIRouter(prefix="/api/settings", tags=["Company Settings & Holidays"])

class UpdateSettingsRequest(BaseModel):
    company_name: Optional[str] = None
    office_name: Optional[str] = None
    office_latitude: Optional[float] = None
    office_longitude: Optional[float] = None
    geofence_radius_meters: Optional[float] = None
    work_start_time: Optional[str] = None  # Format: "09:00:00"
    work_end_time: Optional[str] = None    # Format: "18:00:00"
    grace_period_minutes: Optional[int] = None
    face_match_threshold: Optional[float] = None

class CreateHolidayRequest(BaseModel):
    holiday_date: datetime.date
    title: str
    description: Optional[str] = ""

DEFAULT_SETTINGS = {
    "company_name": "My Company",
    "founder_setup_code_hash": "env_managed",
    "office_name": "Main Workplace",
    "office_latitude": 12.971598,
    "office_longitude": 77.594566,
    "geofence_radius_meters": 100.0,
    "work_start_time": "09:00:00",
    "work_end_time": "18:00:00",
    "grace_period_minutes": 15,
    "face_match_threshold": 0.40
}

@router.get("")
def get_company_settings():
    """Retrieve current company geofence coordinates and shift timings (auto-initializes if missing)."""
    client = get_admin_supabase_client()
    try:
        res = client.table("company_settings").select("*").limit(1).execute()
        if not res.data:
            # Auto-insert default settings row
            insert_res = client.table("company_settings").insert(DEFAULT_SETTINGS).execute()
            return insert_res.data[0]
        return res.data[0]
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))

@router.put("")
def update_company_settings(payload: UpdateSettingsRequest, founder: dict = Depends(require_founder)):
    """Founder updates office geofence location and shift rules (upsert safe)."""
    client = get_admin_supabase_client()
    try:
        current_res = client.table("company_settings").select("id").limit(1).execute()
        update_data = {k: v for k, v in payload.dict(exclude_unset=True).items() if v is not None}
        update_data["updated_at"] = datetime.datetime.now(datetime.timezone.utc).isoformat()

        if not current_res.data:
            # If no row exists, insert as new
            merged = {**DEFAULT_SETTINGS, **update_data}
            res = client.table("company_settings").insert(merged).execute()
            return {"message": "Company settings created successfully", "settings": res.data[0]}
        
        settings_id = current_res.data[0]["id"]
        res = client.table("company_settings").update(update_data).eq("id", settings_id).execute()
        return {"message": "Company settings updated successfully", "settings": res.data[0]}
    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(status_code=400, detail=f"Failed to update settings: {str(e)}")

# ----------------- Holidays -----------------

@router.get("/holidays")
def list_holidays():
    """List all scheduled holidays."""
    client = get_admin_supabase_client()
    try:
        res = client.table("holidays").select("*").order("holiday_date").execute()
        return res.data
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))

@router.post("/holidays")
def add_holiday(payload: CreateHolidayRequest, founder: dict = Depends(require_founder)):
    """Founder adds a holiday to prevent employees from being marked absent."""
    client = get_admin_supabase_client()
    try:
        data = {
            "holiday_date": payload.holiday_date.isoformat(),
            "title": payload.title,
            "description": payload.description,
            "created_by": founder["id"]
        }
        res = client.table("holidays").insert(data).execute()
        return {"message": "Holiday added successfully", "holiday": res.data[0]}
    except Exception as e:
        raise HTTPException(status_code=400, detail=f"Failed to add holiday: {str(e)}")

@router.delete("/holidays/{holiday_id}")
def delete_holiday(holiday_id: str, founder: dict = Depends(require_founder)):
    """Founder deletes a scheduled holiday."""
    client = get_admin_supabase_client()
    try:
        res = client.table("holidays").delete().eq("id", holiday_id).execute()
        return {"message": "Holiday removed successfully"}
    except Exception as e:
        raise HTTPException(status_code=400, detail=str(e))
