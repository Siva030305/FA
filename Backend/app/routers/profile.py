from fastapi import APIRouter, HTTPException, Depends
from pydantic import BaseModel, Field, field_validator
from typing import Optional
import datetime
import re
from app.db.supabase_client import get_admin_supabase_client
from app.routers.auth import get_current_user, can_manage
from app.services.activity_log_service import log_activity

router = APIRouter(prefix="/api/profile", tags=["Employee Profile"])

IFSC_RE = re.compile(r"^[A-Z]{4}0[A-Z0-9]{6}$")
PAN_RE = re.compile(r"^[A-Z]{5}[0-9]{4}[A-Z]$")
ACCOUNT_RE = re.compile(r"^\d{9,18}$")
PINCODE_RE = re.compile(r"^\d{6}$")


class ProfileCompletionRequest(BaseModel):
    # Personal (on profiles)
    full_name: str = Field(..., min_length=2)
    phone: str = Field(..., min_length=10)
    date_of_birth: datetime.date
    date_of_joining: Optional[datetime.date] = None

    # Personal (on employee_details)
    gender: str
    marital_status: Optional[str] = None
    blood_group: Optional[str] = None
    nationality: Optional[str] = "Indian"

    # Contact
    personal_email: Optional[str] = None
    alternate_phone: Optional[str] = None

    # Current address
    address_line1: str = Field(..., min_length=3)
    address_line2: Optional[str] = None
    city: str
    state: str
    pincode: str
    country: Optional[str] = "India"

    # Permanent address
    same_as_current: bool = False
    permanent_address_line1: Optional[str] = None
    permanent_address_line2: Optional[str] = None
    permanent_city: Optional[str] = None
    permanent_state: Optional[str] = None
    permanent_pincode: Optional[str] = None

    # Indian banking
    account_holder_name: str
    bank_account_number: str
    bank_ifsc_code: str
    bank_name: str
    bank_branch: Optional[str] = None
    pan_number: str
    upi_id: Optional[str] = None

    # Family
    father_name: str
    mother_name: str
    spouse_name: Optional[str] = None

    # Emergency contacts
    emergency_contact_name: str
    emergency_contact_relation: str
    emergency_contact_phone: str
    emergency_contact_name_2: Optional[str] = None
    emergency_contact_relation_2: Optional[str] = None
    emergency_contact_phone_2: Optional[str] = None

    @field_validator("bank_ifsc_code")
    @classmethod
    def validate_ifsc(cls, v):
        v = v.strip().upper()
        if not IFSC_RE.match(v):
            raise ValueError("Invalid IFSC code. Expected format: ABCD0123456")
        return v

    @field_validator("pan_number")
    @classmethod
    def validate_pan(cls, v):
        v = v.strip().upper()
        if not PAN_RE.match(v):
            raise ValueError("Invalid PAN number. Expected format: ABCDE1234F")
        return v

    @field_validator("bank_account_number")
    @classmethod
    def validate_account(cls, v):
        v = v.strip().replace(" ", "")
        if not ACCOUNT_RE.match(v):
            raise ValueError("Invalid account number. Expected 9 to 18 digits")
        return v

    @field_validator("pincode", "permanent_pincode")
    @classmethod
    def validate_pincode(cls, v):
        if v is None or v == "":
            return v
        v = v.strip()
        if not PINCODE_RE.match(v):
            raise ValueError("Invalid pincode. Expected 6 digits")
        return v

    @field_validator("date_of_birth")
    @classmethod
    def validate_dob(cls, v):
        age = (datetime.date.today() - v).days / 365.25
        if age < 15:
            raise ValueError("Date of birth indicates an age below 15")
        if age > 100:
            raise ValueError("Date of birth is unrealistic")
        return v


PROFILE_FIELDS = {"full_name", "phone", "date_of_birth", "date_of_joining"}


@router.get("/me")
def get_my_profile(user: dict = Depends(get_current_user)):
    """Return the caller's profile merged with their extended details."""
    client = get_admin_supabase_client()
    details = None
    try:
        res = client.table("employee_details").select("*").eq("user_id", user["id"]).execute()
        details = res.data[0] if res.data else None
    except Exception:
        details = None

    return {"profile": user, "details": details, "profile_completed": user.get("profile_completed", False)}


@router.post("/complete")
def complete_profile(payload: ProfileCompletionRequest, user: dict = Depends(get_current_user)):
    """First-time login profile completion. Also usable later to update details."""
    client = get_admin_supabase_client()
    data = payload.model_dump()

    if data["same_as_current"]:
        data["permanent_address_line1"] = data["address_line1"]
        data["permanent_address_line2"] = data["address_line2"]
        data["permanent_city"] = data["city"]
        data["permanent_state"] = data["state"]
        data["permanent_pincode"] = data["pincode"]

    profile_update = {
        "full_name": data["full_name"],
        "phone": data["phone"],
        "date_of_birth": data["date_of_birth"].isoformat(),
        "profile_completed": True,
        "updated_at": datetime.datetime.now(datetime.timezone.utc).isoformat(),
    }
    # Date of joining is owned by HR; an employee may only fill it in when HR left it blank.
    if data.get("date_of_joining") and not user.get("date_of_joining"):
        profile_update["date_of_joining"] = data["date_of_joining"].isoformat()

    details_update = {k: v for k, v in data.items() if k not in PROFILE_FIELDS}
    details_update["user_id"] = user["id"]
    details_update["updated_at"] = datetime.datetime.now(datetime.timezone.utc).isoformat()

    try:
        client.table("profiles").update(profile_update).eq("id", user["id"]).execute()
        res = client.table("employee_details").upsert(details_update, on_conflict="user_id").execute()
        details = res.data[0] if res.data else details_update
    except Exception as e:
        msg = str(e)
        if "employee_details" in msg or "profile_completed" in msg:
            raise HTTPException(
                status_code=500,
                detail="Profile tables are missing. Run migrations/002_hrms_features.sql "
                       f"in the Supabase SQL Editor, then try again. ({msg})",
            )
        raise HTTPException(status_code=500, detail=f"Failed to save profile: {msg}")

    log_activity(
        client, user,
        action="profile_completed" if not user.get("profile_completed") else "profile_updated",
        description=f"{data['full_name']} completed their employee profile",
        entity_type="profile",
        entity_id=user["id"],
    )

    return {"message": "Profile saved successfully", "details": details}


@router.get("/{employee_id}/details")
def get_employee_details(employee_id: str, user: dict = Depends(get_current_user)):
    """HR/Admin, the employee's manager, or the employee themself views extended details."""
    client = get_admin_supabase_client()
    if user["id"] != employee_id:
        target = client.table("profiles").select("id, manager_id").eq("id", employee_id).execute().data
        if not target or not can_manage(user, target[0]):
            raise HTTPException(status_code=403, detail="Unauthorized")
    try:
        profile_res = client.table("profiles").select("*").eq("id", employee_id).single().execute()
        if not profile_res.data:
            raise HTTPException(status_code=404, detail="Employee not found")

        details_res = client.table("employee_details").select("*").eq("user_id", employee_id).execute()
        return {
            "profile": profile_res.data,
            "details": details_res.data[0] if details_res.data else None,
        }
    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))
