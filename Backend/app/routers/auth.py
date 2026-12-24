from fastapi import APIRouter, HTTPException, Depends, status, Header
from pydantic import BaseModel, EmailStr
from typing import Optional
from app.config import settings
from app.db.supabase_client import get_supabase_client

router = APIRouter(prefix="/api/auth", tags=["Authentication"])

# ----------------- Models -----------------
class FounderSignupRequest(BaseModel):
    full_name: str
    email: EmailStr
    password: str
    confirm_password: str
    founder_setup_code: str

class LoginRequest(BaseModel):
    email: EmailStr
    password: str

class ForgotPasswordRequest(BaseModel):
    email: EmailStr

class UpdatePasswordRequest(BaseModel):
    new_password: str

class RefreshTokenRequest(BaseModel):
    refresh_token: str

class ResetEmployeePasswordRequest(BaseModel):
    employee_id: str
    new_password: str

# ----------------- Token Dependency -----------------
async def get_current_user(authorization: Optional[str] = Header(None)):
    if not authorization or not authorization.startswith("Bearer "):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Missing or invalid Authorization header",
            headers={"WWW-Authenticate": "Bearer"},
        )
    token = authorization.split(" ")[1]
    client = get_supabase_client()
    try:
        user_res = client.auth.get_user(token)
        if not user_res or not user_res.user:
            raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid session token")
        
        user_id = user_res.user.id
        profile_res = client.table("profiles").select("*").eq("id", user_id).single().execute()
        if not profile_res.data:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="User profile not found")
        
        profile = profile_res.data
        if not profile.get("is_active", True):
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Account is deactivated")
        
        return profile
    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail=f"Authentication failed: {str(e)}")

async def require_founder(current_user: dict = Depends(get_current_user)):
    if current_user.get("role") != "founder":
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Access denied. Admin privileges required.")
    return current_user


# Roles: founder (admin) > hr > manager > employee. HR, managers and employees are all staff:
# they check in, take leave and get paid. Admin and HR run the organisation; managers
# approve requests for the people who report to them.
STAFF_ROLES = ("employee", "manager", "hr")
HR_ROLES = ("founder", "hr")
APPROVER_ROLES = ("founder", "hr", "manager")


def is_hr(user: dict) -> bool:
    return user.get("role") in HR_ROLES


async def require_hr(current_user: dict = Depends(get_current_user)):
    if not is_hr(current_user):
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Access denied. HR or Admin privileges required.")
    return current_user


async def require_approver(current_user: dict = Depends(get_current_user)):
    if current_user.get("role") not in APPROVER_ROLES:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Access denied. Manager, HR or Admin privileges required.")
    return current_user


def can_manage(user: dict, employee: dict) -> bool:
    """Admin/HR manage everyone; a manager manages their direct reports (never themself)."""
    if is_hr(user):
        return True
    return user.get("role") == "manager" and employee.get("manager_id") == user["id"] and employee.get("id") != user["id"]


def team_ids(client, manager_id: str) -> list:
    res = client.table("profiles").select("id").eq("manager_id", manager_id).execute()
    return [r["id"] for r in res.data or []]


def _profile(user_id: str) -> dict:
    """Fetch a profile with a fresh service-role client. A client that has just signed a
    user in sends that user's token on later queries, which makes them subject to RLS."""
    res = get_supabase_client().table("profiles").select("*").eq("id", user_id).execute()
    return res.data[0] if res.data else None

# ----------------- Endpoints -----------------

@router.get("/founder-status")
def check_founder_status():
    """Checks whether the single Boss/Founder account has been created yet."""
    client = get_supabase_client()
    try:
        res = client.rpc("check_founder_exists").execute()
        founder_exists = bool(res.data)
        
        # Also fetch white-label branding if configured
        company_name = "Face Attendance Portal"
        logo_url = None
        try:
            settings_res = client.table("company_settings").select("company_name, logo_url").limit(1).execute()
            if settings_res.data and len(settings_res.data) > 0:
                company_name = settings_res.data[0].get("company_name") or company_name
                logo_url = settings_res.data[0].get("logo_url")
        except Exception:
            settings_res = client.table("company_settings").select("company_name").limit(1).execute()
            if settings_res.data and len(settings_res.data) > 0:
                company_name = settings_res.data[0].get("company_name") or company_name

        return {
            "founder_exists": founder_exists,
            "company_name": company_name,
            "logo_url": logo_url
        }
    except Exception as e:
        raise HTTPException(status_code=status.HTTP_500_INTERNAL_SERVER_ERROR, detail=f"Database error: {str(e)}")

@router.post("/founder/signup")
def founder_signup(payload: FounderSignupRequest):
    """Initial one-time registration for the company Founder/Boss."""
    if payload.password != payload.confirm_password:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Passwords do not match")
    
    if len(payload.password) < 6:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Password must be at least 6 characters")

    # Validate setup code from backend .env
    if payload.founder_setup_code != settings.FOUNDER_SETUP_CODE:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Invalid Founder Setup Code. Verification failed.")

    client = get_supabase_client()
    
    # Check if a founder already exists (Strict: Only one boss)
    founder_check = client.table("profiles").select("id").eq("role", "founder").execute()
    if founder_check.data and len(founder_check.data) > 0:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="A Founder account already exists for this organization. Only one Boss is permitted."
        )

    try:
        # Create Auth User in Supabase with pre-confirmed email
        auth_res = client.auth.admin.create_user({
            "email": payload.email,
            "password": payload.password,
            "email_confirm": True,
            "user_metadata": {
                "full_name": payload.full_name,
                "role": "founder"
            }
        })
        
        if not auth_res or not auth_res.user:
            raise HTTPException(status_code=status.HTTP_500_INTERNAL_SERVER_ERROR, detail="Failed to create auth user")
        
        user_id = auth_res.user.id
        
        # Insert into public.profiles
        profile_data = {
            "id": user_id,
            "email": payload.email,
            "full_name": payload.full_name,
            "role": "founder",
            "is_active": True,
            "face_enrolled": False
        }
        client.table("profiles").insert(profile_data).execute()
        
        # Log in the new founder to retrieve JWT access tokens
        login_res = client.auth.sign_in_with_password({
            "email": payload.email,
            "password": payload.password
        })
        
        return {
            "message": "Founder account created successfully",
            "access_token": login_res.session.access_token if login_res.session else None,
            "refresh_token": login_res.session.refresh_token if login_res.session else None,
            "user": profile_data
        }
    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=f"Founder registration error: {str(e)}")

@router.post("/login")
def login(payload: LoginRequest):
    """Authenticate Founder or Employee."""
    client = get_supabase_client()
    try:
        auth_res = client.auth.sign_in_with_password({
            "email": payload.email,
            "password": payload.password
        })
        
        if not auth_res.session or not auth_res.user:
            raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid email or password")
        
        profile = _profile(auth_res.user.id)
        if not profile:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="User profile not found in database")
        if not profile.get("is_active", True):
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="This account has been deactivated. Contact the administrator.")
        
        return {
            "access_token": auth_res.session.access_token,
            "refresh_token": auth_res.session.refresh_token,
            "user": profile
        }
    except HTTPException:
        raise
    except Exception as e:
        err_msg = str(e)
        if "Invalid login credentials" in err_msg:
            raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid email or password")
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=err_msg)

@router.post("/founder/forgot-password")
def founder_forgot_password(payload: ForgotPasswordRequest):
    """Password reset is strictly allowed ONLY for the single Founder/Boss."""
    client = get_supabase_client()
    try:
        # Check if email belongs to the founder
        res = client.table("profiles").select("id, role, full_name").eq("email", payload.email).execute()
        if not res.data or len(res.data) == 0:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="No account registered with this email")
        
        user_record = res.data[0]
        if user_record.get("role") != "founder":
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Password reset is strictly reserved for the Founder. Employees must contact their Founder to change passwords."
            )
        
        # Send password reset email via Supabase Auth
        client.auth.reset_password_email(payload.email)
        return {"message": "Password reset instructions have been sent to the Founder email address."}
    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(e))

@router.post("/refresh")
def refresh_token(payload: RefreshTokenRequest):
    """Exchange a valid refresh token for a new access + refresh token pair."""
    client = get_supabase_client()
    try:
        session_res = client.auth.refresh_session(payload.refresh_token)
        if not session_res or not session_res.session:
            raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid or expired refresh token")

        profile = _profile(session_res.user.id)
        if not profile:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="User profile not found")
        if not profile.get("is_active", True):
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Account is deactivated")

        return {
            "access_token": session_res.session.access_token,
            "refresh_token": session_res.session.refresh_token,
            "user": profile,
        }
    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail=f"Token refresh failed: {str(e)}")


@router.post("/reset-employee-password")
def reset_employee_password(payload: ResetEmployeePasswordRequest, founder: dict = Depends(require_hr)):
    """Admin resets an employee's password."""
    client = get_supabase_client()
    try:
        if len(payload.new_password) < 6:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Password must be at least 6 characters")

        profile_res = client.table("profiles").select("id, role, full_name, employee_code").eq("id", payload.employee_id).single().execute()
        if not profile_res.data:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Employee not found")
        if profile_res.data.get("role") == "founder":
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Cannot reset founder password through this endpoint")

        client.auth.admin.update_user_by_id(payload.employee_id, {"password": payload.new_password})

        from app.services.activity_log_service import log_activity
        log_activity(
            client, founder,
            action="password_reset",
            description=f"Reset password for {profile_res.data.get('full_name')} ({profile_res.data.get('employee_code')})",
            entity_type="employee",
            entity_id=payload.employee_id,
        )
        return {"message": "Employee password has been reset successfully"}
    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=f"Password reset failed: {str(e)}")


@router.get("/me")
def get_current_user_profile(user: dict = Depends(get_current_user)):
    """Returns the authenticated user's profile and active role."""
    return user


class ChangePasswordRequest(BaseModel):
    current_password: str
    new_password: str


@router.post("/change-password")
def change_own_password(payload: ChangePasswordRequest, user: dict = Depends(get_current_user)):
    """Any signed-in user changes their own password after re-entering the current one."""
    if len(payload.new_password) < 8:
        raise HTTPException(status_code=400, detail="New password must be at least 8 characters")
    if payload.new_password == payload.current_password:
        raise HTTPException(status_code=400, detail="New password must differ from the current one")
    try:
        get_supabase_client().auth.sign_in_with_password({"email": user["email"], "password": payload.current_password})
    except Exception:
        raise HTTPException(status_code=400, detail="Current password is incorrect")
    try:
        get_supabase_client().auth.admin.update_user_by_id(user["id"], {"password": payload.new_password})
        get_supabase_client().table("profiles").update({"must_change_password": False}).eq("id", user["id"]).execute()
    except Exception as e:
        raise HTTPException(status_code=400, detail=f"Password change failed: {e}")
    from app.services.activity_log_service import log_activity
    log_activity(get_supabase_client(), user, action="password_changed",
                 description=f"{user.get('full_name')} changed their password", entity_type="profile", entity_id=user["id"])
    return {"message": "Password changed successfully"}
