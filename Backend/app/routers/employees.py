from fastapi import APIRouter, HTTPException, Depends, status
from pydantic import BaseModel, EmailStr
from typing import Optional, List
import datetime
import re
from app.db.supabase_client import get_admin_supabase_client
from app.routers.auth import require_founder, get_current_user
from app.services.activity_log_service import log_activity

router = APIRouter(prefix="/api/employees", tags=["Employee Management"])

class CreateEmployeeRequest(BaseModel):
    email: EmailStr
    password: str
    full_name: str
    employee_code: Optional[str] = None  # Auto-generated if not provided
    department: Optional[str] = "General"
    designation: Optional[str] = "Staff"
    phone: Optional[str] = None

class UpdateEmployeeRequest(BaseModel):
    full_name: Optional[str] = None
    department: Optional[str] = None
    designation: Optional[str] = None
    phone: Optional[str] = None
    is_active: Optional[bool] = None

def generate_next_employee_code(client) -> str:
    """
    Automatically generates the next sequential unique Employee ID (e.g., EMP-001, EMP-002).
    """
    res = client.table("profiles").select("employee_code").eq("role", "employee").execute()
    existing_codes = [r.get("employee_code") for r in (res.data or []) if r.get("employee_code")]
    
    max_num = 0
    for code in existing_codes:
        match = re.search(r'\d+', code)
        if match:
            num = int(match.group())
            if num > max_num:
                max_num = num

    next_num = max_num + 1
    new_code = f"EMP-{next_num:03d}"

    # Ensure uniqueness in case of custom codes
    while new_code in existing_codes:
        next_num += 1
        new_code = f"EMP-{next_num:03d}"

    return new_code

@router.get("/next-code")
def get_next_employee_code(founder: dict = Depends(require_founder)):
    """Returns the preview of the next automatically generated Employee ID."""
    client = get_admin_supabase_client()
    code = generate_next_employee_code(client)
    return {"next_employee_code": code}

@router.get("")
def list_employees(founder: dict = Depends(require_founder)):
    """Founder views all employees and their facial enrollment status."""
    client = get_admin_supabase_client()
    try:
        res = client.table("profiles").select("*").eq("role", "employee").order("created_at", desc=True).execute()
        return res.data
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))

@router.post("", status_code=status.HTTP_201_CREATED)
def create_employee(payload: CreateEmployeeRequest, founder: dict = Depends(require_founder)):
    """
    Founder creates an employee profile:
    - Step 1: Generates unique Employee ID automatically if omitted.
    - Creates Supabase Auth credentials.
    - Creates profile and initializes leave balances.
    - Face enrollment is completely separate and can be done from the dashboard.
    """
    client = get_admin_supabase_client()
    
    # 1. Automatic unique Employee ID generation
    emp_code = payload.employee_code.strip() if payload.employee_code else ""
    if not emp_code:
        emp_code = generate_next_employee_code(client)
    else:
        # Check uniqueness if provided
        code_check = client.table("profiles").select("id").eq("employee_code", emp_code).execute()
        if code_check.data and len(code_check.data) > 0:
            raise HTTPException(status_code=400, detail=f"Employee Code '{emp_code}' is already assigned to another staff member")
    
    # 2. Check if email already exists
    email_check = client.table("profiles").select("id").eq("email", payload.email).execute()
    if email_check.data and len(email_check.data) > 0:
        raise HTTPException(status_code=400, detail=f"Email '{payload.email}' is already registered")

    if len(payload.password) < 6:
        raise HTTPException(status_code=400, detail="Temporary password must be at least 6 characters")

    try:
        # Create Auth user in Supabase with Service Role
        auth_res = client.auth.admin.create_user({
            "email": payload.email,
            "password": payload.password,
            "email_confirm": True,
            "user_metadata": {
                "full_name": payload.full_name,
                "role": "employee",
                "employee_code": emp_code
            }
        })
        
        if not auth_res or not auth_res.user:
            raise HTTPException(status_code=500, detail="Failed to create authentication user in Supabase")
        
        user_id = auth_res.user.id
        
        # Insert profile
        profile_data = {
            "id": user_id,
            "email": payload.email,
            "full_name": payload.full_name,
            "role": "employee",
            "employee_code": emp_code,
            "department": payload.department or "General",
            "designation": payload.designation or "Staff",
            "phone": payload.phone,
            "is_active": True,
            "face_enrolled": False,
            "profile_completed": False
        }
        client.table("profiles").insert(profile_data).execute()

        # Initialize current year leave balance
        current_year = datetime.date.today().year
        client.table("leave_balances").insert({
            "user_id": user_id,
            "year": current_year,
            "annual_leave_total": 12,
            "sick_leave_total": 6,
            "casual_leave_total": 6
        }).execute()

        log_activity(
            client, founder,
            action="employee_created",
            description=f"Created employee {payload.full_name} ({emp_code})",
            entity_type="employee",
            entity_id=user_id,
            metadata={"department": profile_data["department"], "designation": profile_data["designation"]},
        )

        return {
            "message": f"Employee {payload.full_name} created successfully with ID {emp_code}!",
            "employee": profile_data
        }
    except HTTPException:
        raise
    except Exception as e:
        if 'user_id' in locals():
            try:
                client.auth.admin.delete_user(user_id)
            except Exception:
                pass
        raise HTTPException(status_code=400, detail=f"Error creating employee: {str(e)}")

@router.get("/{employee_id}")
def get_employee(employee_id: str, current_user: dict = Depends(get_current_user)):
    """Retrieve details for a specific employee."""
    if current_user["role"] != "founder" and current_user["id"] != employee_id:
        raise HTTPException(status_code=403, detail="Unauthorized")
    
    client = get_admin_supabase_client()
    try:
        res = client.table("profiles").select("*").eq("id", employee_id).single().execute()
        if not res.data:
            raise HTTPException(status_code=404, detail="Employee not found")
        return res.data
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))

@router.put("/{employee_id}")
def update_employee(employee_id: str, payload: UpdateEmployeeRequest, founder: dict = Depends(require_founder)):
    """Founder updates employee details."""
    client = get_admin_supabase_client()
    try:
        update_data = {k: v for k, v in payload.dict(exclude_unset=True).items() if v is not None}
        update_data["updated_at"] = datetime.datetime.now(datetime.timezone.utc).isoformat()
        
        res = client.table("profiles").update(update_data).eq("id", employee_id).execute()
        if not res.data:
            raise HTTPException(status_code=404, detail="Employee not found")

        log_activity(
            client, founder,
            action="employee_updated",
            description=f"Updated employee {res.data[0].get('full_name')} ({res.data[0].get('employee_code')})",
            entity_type="employee",
            entity_id=employee_id,
            metadata={"changed_fields": list(update_data.keys())},
        )
        return {"message": "Employee updated successfully", "employee": res.data[0]}
    except Exception as e:
        raise HTTPException(status_code=400, detail=str(e))
