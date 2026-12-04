from fastapi import APIRouter, HTTPException, Depends, status, UploadFile, File
from pydantic import BaseModel
from typing import Optional, List
import datetime
import os
import uuid
from app.db.supabase_client import get_admin_supabase_client
from app.routers.auth import require_founder
from app.services.activity_log_service import log_activity

router = APIRouter(prefix="/api/settings", tags=["Company Settings & Holidays"])

LOGO_BUCKET = "company-assets"
LOGO_MAX_BYTES = 2 * 1024 * 1024  # 2 MB
LOGO_MIME = {
    "image/png": ".png",
    "image/jpeg": ".jpg",
    "image/jpg": ".jpg",
    "image/svg+xml": ".svg",
}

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

# ----------------- White-Label Branding -----------------

@router.post("/logo")
async def upload_company_logo(file: UploadFile = File(...), founder: dict = Depends(require_founder)):
    """Founder uploads the company logo (PNG, JPG, or SVG — max 2 MB)."""
    client = get_admin_supabase_client()

    contents = await file.read()
    if not contents:
        raise HTTPException(status_code=400, detail="Uploaded file is empty")
    if len(contents) > LOGO_MAX_BYTES:
        raise HTTPException(status_code=400, detail="Logo must be 2 MB or smaller")

    mime = (file.content_type or "").lower()
    if mime not in LOGO_MIME:
        raise HTTPException(status_code=400, detail="Logo must be a PNG, JPG, or SVG image")

    ext = LOGO_MIME[mime]
    storage_path = f"logos/logo_{uuid.uuid4().hex}{ext}"

    try:
        client.storage.from_(LOGO_BUCKET).upload(
            path=storage_path,
            file=contents,
            file_options={"content-type": mime, "upsert": "true"},
        )
        public_url = client.storage.from_(LOGO_BUCKET).get_public_url(storage_path)
    except Exception as e:
        raise HTTPException(
            status_code=500,
            detail=f"Logo upload failed. Ensure the '{LOGO_BUCKET}' public bucket exists in Supabase. Error: {str(e)}",
        )

    try:
        current = client.table("company_settings").select("id, logo_path").limit(1).execute()
        update = {
            "logo_url": public_url,
            "logo_path": storage_path,
            "updated_at": datetime.datetime.now(datetime.timezone.utc).isoformat(),
        }
        if current.data:
            old_path = current.data[0].get("logo_path")
            client.table("company_settings").update(update).eq("id", current.data[0]["id"]).execute()
            if old_path and old_path != storage_path:
                try:
                    client.storage.from_(LOGO_BUCKET).remove([old_path])
                except Exception:
                    pass
        else:
            client.table("company_settings").insert({**DEFAULT_SETTINGS, **update}).execute()
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Failed to save logo reference: {str(e)}")

    log_activity(
        client, founder,
        action="logo_updated",
        description="Updated the company logo",
        entity_type="company_settings",
    )

    return {"message": "Company logo updated successfully", "logo_url": public_url}


@router.delete("/logo")
def remove_company_logo(founder: dict = Depends(require_founder)):
    """Founder removes the company logo, reverting to the default mark."""
    client = get_admin_supabase_client()
    try:
        current = client.table("company_settings").select("id, logo_path").limit(1).execute()
        if not current.data:
            return {"message": "No logo configured"}

        row = current.data[0]
        if row.get("logo_path"):
            try:
                client.storage.from_(LOGO_BUCKET).remove([row["logo_path"]])
            except Exception:
                pass

        client.table("company_settings").update({
            "logo_url": None,
            "logo_path": None,
            "updated_at": datetime.datetime.now(datetime.timezone.utc).isoformat(),
        }).eq("id", row["id"]).execute()
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))

    log_activity(client, founder, action="logo_removed", description="Removed the company logo",
                 entity_type="company_settings")
    return {"message": "Company logo removed"}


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
