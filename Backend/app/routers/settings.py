from fastapi import APIRouter, HTTPException, Depends, status, UploadFile, File
from pydantic import BaseModel, Field, field_validator
from typing import Optional, List
import datetime
import os
import uuid
import pytz
from app.db.supabase_client import get_admin_supabase_client
from app.routers.auth import require_founder, require_hr, get_current_user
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

def _norm_time(v):
    if v is None:
        return v
    for fmt in ("%H:%M:%S", "%H:%M"):
        try:
            return datetime.datetime.strptime(v.strip(), fmt).strftime("%H:%M:%S")
        except ValueError:
            pass
    raise ValueError("Time must be HH:MM or HH:MM:SS")


class PTSlab(BaseModel):
    min_gross: float = Field(..., ge=0)
    amount: float = Field(..., ge=0, le=2500)


class UpdateSettingsRequest(BaseModel):
    company_name: Optional[str] = Field(None, min_length=1, max_length=120)
    office_name: Optional[str] = Field(None, max_length=120)
    office_latitude: Optional[float] = Field(None, ge=-90, le=90)
    office_longitude: Optional[float] = Field(None, ge=-180, le=180)
    geofence_radius_meters: Optional[float] = Field(None, gt=0, le=50000)
    work_start_time: Optional[str] = None  # "09:00" or "09:00:00"
    work_end_time: Optional[str] = None
    grace_period_minutes: Optional[int] = Field(None, ge=0, le=240)
    face_match_threshold: Optional[float] = Field(None, ge=0.2, le=0.6)
    timezone: Optional[str] = None
    working_days: Optional[List[int]] = None
    min_checkout_minutes: Optional[int] = Field(None, ge=0, le=720)
    pf_enabled: Optional[bool] = None
    pf_wage_ceiling: Optional[float] = Field(None, ge=0)
    esi_enabled: Optional[bool] = None
    pt_slabs: Optional[List[PTSlab]] = None

    @field_validator("work_start_time", "work_end_time")
    @classmethod
    def _t(cls, v):
        return _norm_time(v)

    @field_validator("timezone")
    @classmethod
    def _tz(cls, v):
        if v is not None and v not in pytz.all_timezones_set:
            raise ValueError("Unknown timezone (use an IANA name such as Asia/Kolkata)")
        return v

    @field_validator("working_days")
    @classmethod
    def _wd(cls, v):
        if v is not None:
            v = sorted(set(v))
            if not v or any(d < 1 or d > 7 for d in v):
                raise ValueError("Working days must be ISO weekdays 1 (Mon) to 7 (Sun), at least one")
        return v


class CreateHolidayRequest(BaseModel):
    holiday_date: datetime.date
    title: str = Field(..., min_length=2, max_length=120)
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
def get_company_settings(user: dict = Depends(get_current_user)):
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
        update_data = {k: v for k, v in payload.model_dump(exclude_unset=True).items() if v is not None}
        if "pt_slabs" in update_data:
            update_data["pt_slabs"] = sorted(update_data["pt_slabs"], key=lambda x: x["min_gross"])
        if not current_res.data:
            existing = {}
        else:
            existing = client.table("company_settings").select("work_start_time, work_end_time").limit(1).execute().data[0]
        start = update_data.get("work_start_time", existing.get("work_start_time"))
        end = update_data.get("work_end_time", existing.get("work_end_time"))
        if start and end and str(start)[:8] >= str(end)[:8]:
            raise HTTPException(status_code=400, detail="Work end time must be after work start time")
        update_data["updated_at"] = datetime.datetime.now(datetime.timezone.utc).isoformat()

        if not current_res.data:
            # If no row exists, insert as new
            merged = {**DEFAULT_SETTINGS, **update_data}
            res = client.table("company_settings").insert(merged).execute()
            return {"message": "Company settings created successfully", "settings": res.data[0]}
        
        settings_id = current_res.data[0]["id"]
        res = client.table("company_settings").update(update_data).eq("id", settings_id).execute()
        log_activity(client, founder, action="settings_updated", description="Updated company settings",
                     entity_type="company_settings", metadata={"fields": sorted(k for k in update_data if k != "updated_at")})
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
def list_holidays(user: dict = Depends(get_current_user)):
    """List all scheduled holidays."""
    client = get_admin_supabase_client()
    try:
        res = client.table("holidays").select("*").order("holiday_date").execute()
        return res.data
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))

@router.post("/holidays")
def add_holiday(payload: CreateHolidayRequest, founder: dict = Depends(require_hr)):
    """HR/Admin adds a holiday so nobody is marked absent and leave isn't counted that day."""
    client = get_admin_supabase_client()
    dup = client.table("holidays").select("id, title").eq("holiday_date", payload.holiday_date.isoformat()).execute().data
    if dup:
        raise HTTPException(status_code=409, detail=f"{payload.holiday_date} is already a holiday ({dup[0]['title']})")
    try:
        data = {
            "holiday_date": payload.holiday_date.isoformat(),
            "title": payload.title,
            "description": payload.description,
            "created_by": founder["id"]
        }
        res = client.table("holidays").insert(data).execute()
        # Anyone already marked absent that day is cleared
        client.table("attendance").delete().eq("attendance_date", data["holiday_date"]).eq("status", "absent").execute()
        log_activity(client, founder, action="holiday_added",
                     description=f"Added holiday {payload.title} on {data['holiday_date']}", entity_type="holiday")
        return {"message": "Holiday added successfully", "holiday": res.data[0]}
    except Exception as e:
        raise HTTPException(status_code=400, detail=f"Failed to add holiday: {str(e)}")

@router.delete("/holidays/{holiday_id}")
def delete_holiday(holiday_id: str, founder: dict = Depends(require_hr)):
    """Founder deletes a scheduled holiday."""
    client = get_admin_supabase_client()
    try:
        res = client.table("holidays").delete().eq("id", holiday_id).execute()
        return {"message": "Holiday removed successfully"}
    except Exception as e:
        raise HTTPException(status_code=400, detail=str(e))
