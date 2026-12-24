from fastapi import APIRouter, HTTPException, Depends, status, UploadFile, File
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, EmailStr, Field
from typing import Optional
import datetime
import io
import re
import secrets
from app.db.supabase_client import get_admin_supabase_client
from app.routers.auth import (require_hr, require_approver, get_current_user, is_hr,
                              STAFF_ROLES, team_ids)
from app.services.activity_log_service import log_activity
from app.services.hr_common import get_settings, local_today, notify_user

router = APIRouter(prefix="/api/employees", tags=["Employee Management"])

DIRECTORY_FIELDS = "id, full_name, employee_code, department, designation, email, phone, avatar_url, role, manager_id"


class CreateEmployeeRequest(BaseModel):
    email: EmailStr
    password: str = Field(..., min_length=6)
    full_name: str = Field(..., min_length=2)
    employee_code: Optional[str] = None  # Auto-generated if not provided
    department: Optional[str] = "General"
    designation: Optional[str] = "Staff"
    phone: Optional[str] = None
    role: str = "employee"
    manager_id: Optional[str] = None
    date_of_joining: Optional[datetime.date] = None
    date_of_birth: Optional[datetime.date] = None


class UpdateEmployeeRequest(BaseModel):
    full_name: Optional[str] = None
    department: Optional[str] = None
    designation: Optional[str] = None
    phone: Optional[str] = None
    is_active: Optional[bool] = None
    role: Optional[str] = None
    manager_id: Optional[str] = None
    date_of_joining: Optional[datetime.date] = None
    date_of_birth: Optional[datetime.date] = None


class DeactivateRequest(BaseModel):
    exit_date: Optional[datetime.date] = None
    reason: Optional[str] = None


def generate_next_employee_code(client) -> str:
    """Next sequential unique Employee ID (EMP-001, EMP-002, ...)."""
    res = client.table("profiles").select("employee_code").neq("role", "founder").execute()
    existing = {r["employee_code"] for r in (res.data or []) if r.get("employee_code")}
    nums = [int(m.group()) for c in existing if (m := re.search(r"\d+", c))]
    n = max(nums, default=0) + 1
    while f"EMP-{n:03d}" in existing:
        n += 1
    return f"EMP-{n:03d}"


def _validate_role_and_manager(client, actor: dict, role: Optional[str], manager_id: Optional[str], self_id: str = None):
    if role is not None:
        if role not in STAFF_ROLES:
            raise HTTPException(status_code=400, detail=f"Role must be one of: {', '.join(STAFF_ROLES)}")
        if role == "hr" and actor["role"] != "founder":
            raise HTTPException(status_code=403, detail="Only the Admin can grant the HR role")
    if manager_id:
        if manager_id == self_id:
            raise HTTPException(status_code=400, detail="An employee cannot report to themself")
        m = client.table("profiles").select("id, role, is_active").eq("id", manager_id).execute().data
        if not m or not m[0].get("is_active"):
            raise HTTPException(status_code=400, detail="Reporting manager not found or inactive")
        if m[0]["role"] not in ("manager", "hr", "founder"):
            raise HTTPException(status_code=400, detail="The reporting manager must have the Manager, HR or Admin role")


def _get_profile(client, employee_id: str) -> dict:
    res = client.table("profiles").select("*").eq("id", employee_id).execute()
    if not res.data:
        raise HTTPException(status_code=404, detail="Employee not found")
    return res.data[0]


@router.get("/next-code")
def get_next_employee_code(actor: dict = Depends(require_hr)):
    return {"next_employee_code": generate_next_employee_code(get_admin_supabase_client())}


@router.get("")
def list_employees(include_inactive: bool = True, actor: dict = Depends(require_hr)):
    """HR/Admin: all staff (employees, managers, HR) with enrollment and manager info."""
    client = get_admin_supabase_client()
    q = client.table("profiles").select("*").in_("role", list(STAFF_ROLES))
    if not include_inactive:
        q = q.eq("is_active", True)
    rows = q.order("created_at", desc=True).execute().data or []
    names = {r["id"]: r["full_name"] for r in rows}
    founder = client.table("profiles").select("id, full_name").eq("role", "founder").execute().data or []
    names.update({f["id"]: f["full_name"] for f in founder})
    for r in rows:
        r["manager_name"] = names.get(r.get("manager_id"))
    return rows


@router.get("/directory")
def employee_directory(user: dict = Depends(get_current_user)):
    """Company directory every signed-in user can see: work contact details only."""
    client = get_admin_supabase_client()
    rows = client.table("profiles").select(DIRECTORY_FIELDS).eq("is_active", True).order("full_name").execute().data or []
    names = {r["id"]: r["full_name"] for r in rows}
    for r in rows:
        r["manager_name"] = names.get(r.get("manager_id"))
    return rows


@router.get("/managers")
def list_possible_managers(actor: dict = Depends(require_hr)):
    """People who can be assigned as a reporting manager."""
    client = get_admin_supabase_client()
    return client.table("profiles").select("id, full_name, employee_code, role, designation").in_(
        "role", ["founder", "hr", "manager"]).eq("is_active", True).order("full_name").execute().data or []


@router.get("/my-team")
def my_team(user: dict = Depends(require_approver)):
    """A manager's direct reports with today's attendance (HR/Admin see all staff)."""
    client = get_admin_supabase_client()
    settings = get_settings(client)
    q = client.table("profiles").select(DIRECTORY_FIELDS + ", face_enrolled, is_active").eq("is_active", True)
    q = q.in_("role", list(STAFF_ROLES)) if is_hr(user) else q.eq("manager_id", user["id"])
    members = q.order("full_name").execute().data or []
    today = local_today(settings).isoformat()
    ids = [m["id"] for m in members]
    att = {}
    if ids:
        for a in client.table("attendance").select("user_id, status, check_in_time, check_out_time").eq(
                "attendance_date", today).in_("user_id", ids).execute().data or []:
            att[a["user_id"]] = a
    for m in members:
        m["today"] = att.get(m["id"])
    return {"date": today, "members": members}


@router.post("", status_code=status.HTTP_201_CREATED)
def create_employee(payload: CreateEmployeeRequest, actor: dict = Depends(require_hr)):
    client = get_admin_supabase_client()
    return _create_one(client, actor, payload)


def _create_one(client, actor: dict, payload: CreateEmployeeRequest, log: bool = True) -> dict:
    _validate_role_and_manager(client, actor, payload.role, payload.manager_id)

    emp_code = (payload.employee_code or "").strip() or generate_next_employee_code(client)
    if payload.employee_code and client.table("profiles").select("id").eq("employee_code", emp_code).execute().data:
        raise HTTPException(status_code=400, detail=f"Employee Code '{emp_code}' is already assigned")
    email = payload.email.lower()
    if client.table("profiles").select("id").eq("email", email).execute().data:
        raise HTTPException(status_code=400, detail=f"Email '{email}' is already registered")

    user_id = None
    try:
        auth_res = client.auth.admin.create_user({
            "email": email, "password": payload.password, "email_confirm": True,
            "user_metadata": {"full_name": payload.full_name, "role": payload.role, "employee_code": emp_code},
        })
        if not auth_res or not auth_res.user:
            raise HTTPException(status_code=500, detail="Failed to create authentication user")
        user_id = auth_res.user.id

        profile = {
            "id": user_id, "email": email, "full_name": payload.full_name.strip(),
            "role": payload.role, "employee_code": emp_code,
            "department": payload.department or "General", "designation": payload.designation or "Staff",
            "phone": payload.phone, "manager_id": payload.manager_id or None,
            "date_of_joining": payload.date_of_joining.isoformat() if payload.date_of_joining else None,
            "date_of_birth": payload.date_of_birth.isoformat() if payload.date_of_birth else None,
            "is_active": True, "face_enrolled": False, "profile_completed": False,
            "must_change_password": True,
        }
        client.table("profiles").insert(profile).execute()
        client.table("leave_balances").insert({
            "user_id": user_id, "year": local_today(get_settings(client)).year,
            "annual_leave_total": 12, "sick_leave_total": 6, "casual_leave_total": 6,
        }).execute()
    except HTTPException:
        raise
    except Exception as e:
        if user_id:
            try:
                client.auth.admin.delete_user(user_id)
            except Exception:
                pass
        raise HTTPException(status_code=400, detail=f"Error creating employee: {e}")

    if log:
        log_activity(client, actor, action="employee_created",
                     description=f"Created {payload.role} {payload.full_name} ({emp_code})",
                     entity_type="employee", entity_id=user_id,
                     metadata={"department": profile["department"], "designation": profile["designation"]})
    return {"message": f"{payload.full_name} created with ID {emp_code}", "employee": profile}


@router.get("/import/template")
def download_import_template(actor: dict = Depends(require_hr)):
    """Excel template for bulk import."""
    from openpyxl import Workbook
    from openpyxl.styles import Font, PatternFill
    wb = Workbook()
    ws = wb.active
    ws.title = "Employees"
    headers = ["full_name*", "email*", "temporary_password*", "employee_code", "department", "designation",
               "phone", "role (employee/manager/hr)", "manager_email", "date_of_joining (YYYY-MM-DD)",
               "date_of_birth (YYYY-MM-DD)"]
    ws.append(headers)
    ws.append(["Priya Sharma", "priya@company.com", "Welcome@123", "", "Engineering", "Developer",
               "9876543210", "employee", "", "2025-01-15", "1996-04-20"])
    for c in ws[1]:
        c.font = Font(bold=True, color="FFFFFF")
        c.fill = PatternFill("solid", fgColor="2563EB")
    for i, h in enumerate(headers):
        ws.column_dimensions[chr(65 + i)].width = max(16, len(h) + 2)
    buf = io.BytesIO()
    wb.save(buf)
    buf.seek(0)
    return StreamingResponse(buf, media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
                             headers={"Content-Disposition": 'attachment; filename="employee_import_template.xlsx"'})


def _cell_date(v):
    if v in (None, ""):
        return None
    if isinstance(v, datetime.datetime):
        return v.date()
    if isinstance(v, datetime.date):
        return v
    return datetime.date.fromisoformat(str(v).strip()[:10])


@router.post("/import")
async def bulk_import(file: UploadFile = File(...), actor: dict = Depends(require_hr)):
    """Create many employees from the Excel template. Each row succeeds or fails on its own."""
    from openpyxl import load_workbook
    data = await file.read()
    if len(data) > 5 * 1024 * 1024:
        raise HTTPException(status_code=400, detail="File must be 5 MB or smaller")
    try:
        ws = load_workbook(io.BytesIO(data), data_only=True).active
    except Exception:
        raise HTTPException(status_code=400, detail="Could not read the file. Upload the .xlsx template.")

    rows = list(ws.iter_rows(min_row=2, values_only=True))
    rows = [r for r in rows if r and any(c not in (None, "") for c in r)]
    if not rows:
        raise HTTPException(status_code=400, detail="The file has no employee rows")
    if len(rows) > 500:
        raise HTTPException(status_code=400, detail="Import at most 500 employees at a time")

    client = get_admin_supabase_client()
    emails = {p["email"].lower(): p["id"] for p in client.table("profiles").select("id, email").execute().data or []}
    results = []
    for idx, r in enumerate(rows, start=2):
        r = list(r) + [None] * (11 - len(r))
        name, email, pwd, code, dept, desig, phone, role, mgr_email, doj, dob = [
            (str(v).strip() if v not in (None, "") and not isinstance(v, (datetime.date, datetime.datetime)) else v)
            for v in r[:11]]
        try:
            if not name or not email or not pwd:
                raise ValueError("full_name, email and temporary_password are required")
            mgr_id = None
            if mgr_email:
                mgr_id = emails.get(str(mgr_email).lower())
                if not mgr_id:
                    raise ValueError(f"manager_email {mgr_email} not found (add the manager in an earlier row or first)")
            payload = CreateEmployeeRequest(
                full_name=name, email=email, password=str(pwd), employee_code=code or None,
                department=dept or "General", designation=desig or "Staff",
                phone=str(phone) if phone else None, role=(role or "employee").lower(), manager_id=mgr_id,
                date_of_joining=_cell_date(doj), date_of_birth=_cell_date(dob))
            created = _create_one(client, actor, payload, log=False)["employee"]
            emails[created["email"]] = created["id"]
            results.append({"row": idx, "ok": True, "name": name, "employee_code": created["employee_code"]})
        except HTTPException as e:
            results.append({"row": idx, "ok": False, "name": name, "error": e.detail})
        except Exception as e:
            msg = str(e).split("\n")[0]
            results.append({"row": idx, "ok": False, "name": name, "error": msg})

    created_n = sum(1 for x in results if x["ok"])
    log_activity(client, actor, action="employees_imported",
                 description=f"Bulk-imported {created_n} of {len(results)} employees", entity_type="employee")
    return {"created": created_n, "failed": len(results) - created_n, "results": results}


@router.get("/{employee_id}")
def get_employee(employee_id: str, current_user: dict = Depends(get_current_user)):
    client = get_admin_supabase_client()
    emp = _get_profile(client, employee_id)
    if not (is_hr(current_user) or current_user["id"] == employee_id or emp.get("manager_id") == current_user["id"]):
        raise HTTPException(status_code=403, detail="Unauthorized")
    return emp


@router.put("/{employee_id}")
def update_employee(employee_id: str, payload: UpdateEmployeeRequest, actor: dict = Depends(require_hr)):
    client = get_admin_supabase_client()
    emp = _get_profile(client, employee_id)
    if emp["role"] == "founder":
        raise HTTPException(status_code=403, detail="The Admin account cannot be edited here")
    if emp["role"] == "hr" and actor["role"] != "founder":
        raise HTTPException(status_code=403, detail="Only the Admin can edit HR accounts")

    data = payload.dict(exclude_unset=True)
    _validate_role_and_manager(client, actor, data.get("role"), data.get("manager_id"), self_id=employee_id)
    for k in ("date_of_joining", "date_of_birth"):
        if data.get(k):
            data[k] = data[k].isoformat()
    if "manager_id" in data and not data["manager_id"]:
        data["manager_id"] = None
    if data.get("is_active") is True:
        data["exit_date"] = None
    data = {k: v for k, v in data.items() if v is not None or k in ("manager_id", "phone", "exit_date")}
    data["updated_at"] = datetime.datetime.now(datetime.timezone.utc).isoformat()

    res = client.table("profiles").update(data).eq("id", employee_id).execute()
    log_activity(client, actor, action="employee_updated",
                 description=f"Updated {emp.get('full_name')} ({emp.get('employee_code')})",
                 entity_type="employee", entity_id=employee_id,
                 metadata={"changed_fields": [k for k in data if k != "updated_at"]})
    return {"message": "Employee updated successfully", "employee": res.data[0] if res.data else emp}


@router.post("/{employee_id}/deactivate")
def deactivate_employee(employee_id: str, payload: DeactivateRequest, actor: dict = Depends(require_hr)):
    """Offboard: block sign-in and kiosk check-in, record the exit date, and move their
    direct reports up to their own manager."""
    client = get_admin_supabase_client()
    emp = _get_profile(client, employee_id)
    if emp["role"] == "founder" or employee_id == actor["id"]:
        raise HTTPException(status_code=403, detail="This account cannot be deactivated")
    if emp["role"] == "hr" and actor["role"] != "founder":
        raise HTTPException(status_code=403, detail="Only the Admin can deactivate HR accounts")

    exit_date = payload.exit_date or local_today(get_settings(client))
    client.table("profiles").update({
        "is_active": False, "exit_date": exit_date.isoformat(),
        "updated_at": datetime.datetime.now(datetime.timezone.utc).isoformat(),
    }).eq("id", employee_id).execute()
    reports = team_ids(client, employee_id)
    if reports:
        client.table("profiles").update({"manager_id": emp.get("manager_id")}).in_("id", reports).execute()
    client.table("leave_requests").update({"status": "cancelled"}).eq("user_id", employee_id).eq("status", "pending").execute()

    log_activity(client, actor, action="employee_deactivated",
                 description=f"Deactivated {emp.get('full_name')} ({emp.get('employee_code')}), exit {exit_date}",
                 entity_type="employee", entity_id=employee_id, metadata={"reason": payload.reason})
    return {"message": f"{emp.get('full_name')} has been deactivated", "reassigned_reports": len(reports)}
