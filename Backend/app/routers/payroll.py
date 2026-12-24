"""Monthly payroll for Indian statutory rules.

Earnings are prorated by paid days / working days (LOP = absent days + unpaid leave
+ days before joining / after exit). Deductions from the employee: PF 12% of basic
(optionally on wages capped at the ceiling), ESI 0.75% when monthly gross <= Rs 21,000,
Professional Tax from configurable slabs, TDS and other deductions. Employer PF (12%)
and ESI (3.25%) are shown as employer cost and are never deducted from the employee."""
import csv
import datetime
import io
import math
from typing import Optional, List

from fastapi import APIRouter, HTTPException, Depends
from fastapi.responses import StreamingResponse, Response
from pydantic import BaseModel, Field

from app.db.supabase_client import get_supabase_client
from app.routers.auth import get_current_user, require_hr, is_hr, STAFF_ROLES
from app.services.activity_log_service import log_activity
from app.services.hr_common import get_settings, local_today, working_dates, fetch_all, notify_user

router = APIRouter(prefix="/api/payroll", tags=["Payroll"])

COMPONENTS = ("basic", "hra", "conveyance", "medical", "special_allowance", "other_allowance")
ESI_LIMIT = 21000.0
PF_RATE, ESI_EMP_RATE, ESI_ER_RATE = 0.12, 0.0075, 0.0325
DEFAULT_PT = [{"min_gross": 25000, "amount": 200}]
EMP_JOIN = "profiles:user_id(full_name, employee_code, department, designation, date_of_joining)"


class SalaryStructure(BaseModel):
    basic: float = Field(..., ge=0)
    hra: float = Field(0, ge=0)
    conveyance: float = Field(0, ge=0)
    medical: float = Field(0, ge=0)
    special_allowance: float = Field(0, ge=0)
    other_allowance: float = Field(0, ge=0)
    pf_applicable: bool = True
    esi_applicable: bool = True
    pt_applicable: bool = True
    monthly_tds: float = Field(0, ge=0)
    effective_from: Optional[datetime.date] = None


class GenerateRequest(BaseModel):
    year: int = Field(..., ge=2000, le=2100)
    month: int = Field(..., ge=1, le=12)
    employee_ids: Optional[List[str]] = None


class EditRecord(BaseModel):
    lop_days: Optional[float] = Field(None, ge=0)
    bonus: Optional[float] = Field(None, ge=0)
    tds: Optional[float] = Field(None, ge=0)
    other_deductions: Optional[float] = Field(None, ge=0)
    notes: Optional[str] = Field(None, max_length=500)


class PeriodRequest(BaseModel):
    year: int
    month: int
    paid_on: Optional[datetime.date] = None


def _r(x) -> float:
    return round(float(x or 0) + 1e-9, 2)


def _month_bounds(year: int, month: int):
    start = datetime.date(year, month, 1)
    end = (start + datetime.timedelta(days=32)).replace(day=1) - datetime.timedelta(days=1)
    return start, end


def _pt(settings: dict, gross: float) -> float:
    slabs = settings.get("pt_slabs") or DEFAULT_PT
    amt = 0.0
    for s in sorted(slabs, key=lambda s: float(s["min_gross"])):
        if gross >= float(s["min_gross"]):
            amt = float(s["amount"])
    return amt


def compute_pay(settings: dict, struct: dict, working_days: float, lop_days: float,
                bonus: float = 0, tds: Optional[float] = None, other_deductions: float = 0) -> dict:
    working_days = float(working_days)
    lop_days = min(float(lop_days), working_days)
    paid_days = working_days - lop_days
    ratio = paid_days / working_days if working_days else 0.0
    out = {c: _r(float(struct.get(c) or 0) * ratio) for c in COMPONENTS}
    full_gross = sum(float(struct.get(c) or 0) for c in COMPONENTS)
    earned = sum(out[c] for c in COMPONENTS)
    gross = _r(earned + float(bonus or 0))

    pf_emp = pf_er = 0.0
    if settings.get("pf_enabled", True) and struct.get("pf_applicable", True):
        pf_wage = out["basic"]
        raw = settings.get("pf_wage_ceiling")
        # Guard against the old BOOLEAN column from migration 003 (True would mean a Rs 1 cap)
        ceiling = 15000.0 if isinstance(raw, bool) or raw is None else float(raw)
        if ceiling > 0:
            pf_wage = min(pf_wage, ceiling)
        pf_emp = pf_er = float(round(pf_wage * PF_RATE))

    esi_emp = esi_er = 0.0
    if settings.get("esi_enabled", True) and struct.get("esi_applicable", True) and 0 < full_gross <= ESI_LIMIT:
        esi_emp = float(math.ceil(earned * ESI_EMP_RATE))
        esi_er = float(math.ceil(earned * ESI_ER_RATE))

    pt = _pt(settings, gross) if struct.get("pt_applicable", True) and paid_days > 0 else 0.0
    tds = float(struct.get("monthly_tds") or 0) if tds is None else float(tds)
    total_ded = _r(pf_emp + esi_emp + pt + tds + float(other_deductions or 0))
    return {
        **out, "working_days": working_days, "lop_days": lop_days, "paid_days": paid_days,
        "bonus": _r(bonus), "gross": gross,
        "pf_employee": pf_emp, "pf_employer": pf_er, "esi_employee": esi_emp, "esi_employer": esi_er,
        "professional_tax": pt, "tds": _r(tds), "other_deductions": _r(other_deductions),
        "total_deductions": total_ded, "net_pay": _r(gross - total_ded),
        "employer_cost": _r(gross + pf_er + esi_er),
    }


def compute_lop(client, settings: dict, emp: dict, year: int, month: int):
    """Returns (working_days, lop_days, unmarked_days)."""
    start, end = _month_bounds(year, month)
    wdays = working_dates(client, settings, start, end)
    today = local_today(settings)
    doj = emp.get("date_of_joining")
    exit_d = emp.get("exit_date")
    att = {r["attendance_date"]: r["status"] for r in client.table("attendance").select(
        "attendance_date, status").eq("user_id", emp["id"]).gte("attendance_date", start.isoformat()).lte(
        "attendance_date", end.isoformat()).execute().data or []}
    unpaid = {}
    for lv in client.table("leave_requests").select("start_date, end_date, is_half_day").eq("user_id", emp["id"]).eq(
            "status", "approved").eq("leave_type", "unpaid").lte("start_date", end.isoformat()).gte(
            "end_date", start.isoformat()).execute().data or []:
        d = datetime.date.fromisoformat(lv["start_date"])
        while d <= datetime.date.fromisoformat(lv["end_date"]):
            unpaid[d.isoformat()] = 0.5 if lv.get("is_half_day") else 1.0
            d += datetime.timedelta(days=1)

    lop, unmarked = 0.0, 0
    for d in wdays:
        key = d.isoformat()
        if (doj and key < doj) or (exit_d and key > exit_d):
            lop += 1
            continue
        day = 0.0
        st = att.get(key)
        if st == "absent":
            day = 1.0
        elif st == "half_day":
            day = 0.5
        elif st is None and d < today and key not in unpaid:
            unmarked += 1
        day = max(day, unpaid.get(key, 0.0))
        lop += day
    return float(len(wdays)), lop, unmarked


def _structure(client, user_id: str) -> Optional[dict]:
    res = client.table("salary_structures").select("*").eq("user_id", user_id).execute().data
    return res[0] if res else None


def _record(client, record_id: str) -> dict:
    res = client.table("payroll_records").select(f"*, {EMP_JOIN}").eq("id", record_id).execute().data
    if not res:
        raise HTTPException(status_code=404, detail="Payroll record not found")
    return res[0]


# ---------------- Salary structures ----------------

@router.get("/structures")
def list_structures(actor: dict = Depends(require_hr)):
    client = get_supabase_client()
    staff = client.table("profiles").select("id, full_name, employee_code, department, designation, role").in_(
        "role", list(STAFF_ROLES)).eq("is_active", True).order("full_name").execute().data or []
    structs = {s["user_id"]: s for s in client.table("salary_structures").select("*").execute().data or []}
    for s in staff:
        st = structs.get(s["id"])
        s["structure"] = st
        s["monthly_gross"] = _r(sum(float(st.get(c) or 0) for c in COMPONENTS)) if st else None
    return staff


@router.get("/structures/{user_id}")
def get_structure(user_id: str, user: dict = Depends(get_current_user)):
    if user_id != user["id"] and not is_hr(user):
        raise HTTPException(status_code=403, detail="Not allowed")
    return _structure(get_supabase_client(), user_id)


@router.put("/structures/{user_id}")
def save_structure(user_id: str, payload: SalaryStructure, actor: dict = Depends(require_hr)):
    client = get_supabase_client()
    emp = client.table("profiles").select("id, full_name, role").eq("id", user_id).execute().data
    if not emp or emp[0]["role"] not in STAFF_ROLES:
        raise HTTPException(status_code=404, detail="Employee not found")
    if emp[0]["role"] == "hr" and actor["role"] != "founder" and user_id != actor["id"]:
        raise HTTPException(status_code=403, detail="Only the Admin can set salaries for HR staff")
    if user_id == actor["id"] and actor["role"] != "founder":
        raise HTTPException(status_code=403, detail="You can't set your own salary; ask the Admin")
    data = payload.model_dump()
    data["effective_from"] = data["effective_from"].isoformat() if data["effective_from"] else None
    data.update({"user_id": user_id, "updated_at": datetime.datetime.now(datetime.timezone.utc).isoformat()})
    row = client.table("salary_structures").upsert(data, on_conflict="user_id").execute().data[0]
    log_activity(client, actor, action="salary_structure_saved",
                 description=f"Updated salary structure for {emp[0]['full_name']}",
                 entity_type="employee", entity_id=user_id)
    return {"message": "Salary structure saved", "structure": row}


@router.post("/preview")
def preview(payload: SalaryStructure, actor: dict = Depends(require_hr)):
    """Full-month calculation for a structure (no LOP) — used by the structure editor."""
    settings = get_settings(get_supabase_client())
    return compute_pay(settings, payload.model_dump(), 22, 0)


# ---------------- Monthly runs ----------------

@router.post("/generate")
def generate_payroll(payload: GenerateRequest, actor: dict = Depends(require_hr)):
    """Create/refresh draft payroll for the month. Finalized or paid records are left untouched;
    on drafts, HR's bonus, other deductions, TDS and notes are kept."""
    client = get_supabase_client()
    settings = get_settings(client)
    start, end = _month_bounds(payload.year, payload.month)
    q = client.table("profiles").select("id, full_name, role, is_active, date_of_joining, exit_date").in_(
        "role", list(STAFF_ROLES))
    if payload.employee_ids:
        q = q.in_("id", payload.employee_ids)
    emps = [e for e in q.execute().data or []
            if (not e.get("date_of_joining") or e["date_of_joining"] <= end.isoformat())
            and (e.get("is_active") or (e.get("exit_date") and e["exit_date"] >= start.isoformat()))]
    existing = {r["user_id"]: r for r in client.table("payroll_records").select("*").eq("year", payload.year).eq(
        "month", payload.month).execute().data or []}

    created, skipped, missing, warnings = 0, 0, [], []
    for e in emps:
        struct = _structure(client, e["id"])
        if not struct:
            missing.append(e["full_name"])
            continue
        prev = existing.get(e["id"])
        if prev and prev["status"] != "draft":
            skipped += 1
            continue
        wd, lop, unmarked = compute_lop(client, settings, e, payload.year, payload.month)
        if unmarked:
            warnings.append(f"{e['full_name']}: {unmarked} past working day(s) have no attendance record (not counted as LOP)")
        pay = compute_pay(settings, struct, wd, lop,
                          bonus=float(prev["bonus"]) if prev else 0,
                          tds=float(prev["tds"]) if prev else None,
                          other_deductions=float(prev["other_deductions"]) if prev else 0)
        row = {**pay, "user_id": e["id"], "year": payload.year, "month": payload.month, "status": "draft",
               "notes": prev.get("notes") if prev else None, "created_by": actor["id"],
               "updated_at": datetime.datetime.now(datetime.timezone.utc).isoformat()}
        client.table("payroll_records").upsert(row, on_conflict="user_id,year,month").execute()
        created += 1

    log_activity(client, actor, action="payroll_generated",
                 description=f"Generated payroll for {payload.month:02d}/{payload.year} ({created} employee(s))",
                 entity_type="payroll")
    msg = f"Draft payroll ready for {created} employee(s)"
    if skipped:
        msg += f"; {skipped} already finalized"
    return {"message": msg, "generated": created, "skipped": skipped,
            "missing_structure": missing, "warnings": warnings}


@router.get("/records")
def list_records(year: int, month: int, actor: dict = Depends(require_hr)):
    client = get_supabase_client()
    return fetch_all(lambda: client.table("payroll_records").select(f"*, {EMP_JOIN}").eq("year", year).eq(
        "month", month).order("id"))


@router.get("/summary")
def payroll_summary(year: int, month: int, actor: dict = Depends(require_hr)):
    recs = list_records(year, month, actor)
    keys = ("gross", "net_pay", "total_deductions", "pf_employee", "pf_employer", "esi_employee",
            "esi_employer", "professional_tax", "tds", "employer_cost")
    out = {k: _r(sum(float(r.get(k) or 0) for r in recs)) for k in keys}
    out.update({"employees": len(recs), "by_status": {s: sum(1 for r in recs if r["status"] == s)
                                                       for s in ("draft", "finalized", "paid")}})
    return out


@router.put("/records/{record_id}")
def edit_record(record_id: str, payload: EditRecord, actor: dict = Depends(require_hr)):
    client = get_supabase_client()
    rec = _record(client, record_id)
    if rec["status"] != "draft":
        raise HTTPException(status_code=409, detail="Only draft payroll can be edited")
    struct = _structure(client, rec["user_id"])
    if not struct:
        raise HTTPException(status_code=400, detail="Employee has no salary structure")
    p = payload.model_dump(exclude_none=True)
    if p.get("lop_days", 0) > float(rec["working_days"]):
        raise HTTPException(status_code=400, detail="LOP days can't exceed working days")
    pay = compute_pay(get_settings(client), struct, rec["working_days"],
                      p.get("lop_days", rec["lop_days"]), p.get("bonus", rec["bonus"]),
                      p.get("tds", rec["tds"]), p.get("other_deductions", rec["other_deductions"]))
    client.table("payroll_records").update({**pay, "notes": p.get("notes", rec.get("notes")),
                                            "updated_at": datetime.datetime.now(datetime.timezone.utc).isoformat()}).eq(
        "id", record_id).execute()
    return {"message": "Payroll record updated", "record": _record(client, record_id)}


@router.post("/finalize")
def finalize_month(payload: PeriodRequest, actor: dict = Depends(require_hr)):
    client = get_supabase_client()
    res = client.table("payroll_records").update({"status": "finalized"}).eq("year", payload.year).eq(
        "month", payload.month).eq("status", "draft").execute().data or []
    label = datetime.date(payload.year, payload.month, 1).strftime("%B %Y")
    for r in res:
        notify_user(client, r["user_id"], "payslip_ready", "Payslip available",
                    f"Your payslip for {label} is ready to download.", "payslips")
    log_activity(client, actor, action="payroll_finalized", description=f"Finalized payroll for {label} ({len(res)})",
                 entity_type="payroll")
    return {"message": f"Finalized {len(res)} payslip(s) for {label}"}


@router.post("/mark-paid")
def mark_paid(payload: PeriodRequest, actor: dict = Depends(require_hr)):
    client = get_supabase_client()
    paid_on = (payload.paid_on or local_today(get_settings(client))).isoformat()
    res = client.table("payroll_records").update({"status": "paid", "paid_on": paid_on}).eq(
        "year", payload.year).eq("month", payload.month).eq("status", "finalized").execute().data or []
    log_activity(client, actor, action="payroll_paid",
                 description=f"Marked {len(res)} payslip(s) paid for {payload.month:02d}/{payload.year}",
                 entity_type="payroll")
    return {"message": f"Marked {len(res)} payslip(s) as paid"}


@router.post("/records/{record_id}/reopen")
def reopen_record(record_id: str, actor: dict = Depends(require_hr)):
    client = get_supabase_client()
    rec = _record(client, record_id)
    if rec["status"] == "paid":
        raise HTTPException(status_code=409, detail="Paid payroll can't be reopened")
    client.table("payroll_records").update({"status": "draft"}).eq("id", record_id).execute()
    return {"message": "Reopened as draft"}


@router.get("/export")
def export_csv(year: int, month: int, actor: dict = Depends(require_hr)):
    recs = list_records(year, month, actor)
    buf = io.StringIO()
    cols = ["employee_code", "full_name", "department", "working_days", "lop_days", "paid_days", *COMPONENTS,
            "bonus", "gross", "pf_employee", "esi_employee", "professional_tax", "tds", "other_deductions",
            "total_deductions", "net_pay", "pf_employer", "esi_employer", "employer_cost", "status", "paid_on"]
    w = csv.writer(buf)
    w.writerow(cols)
    for r in sorted(recs, key=lambda r: (r.get("profiles") or {}).get("employee_code") or ""):
        p = r.get("profiles") or {}
        w.writerow([p.get("employee_code"), p.get("full_name"), p.get("department")] + [r.get(c) for c in cols[3:]])
    return StreamingResponse(iter([buf.getvalue()]), media_type="text/csv",
                             headers={"Content-Disposition": f'attachment; filename="payroll_{year}_{month:02d}.csv"'})


# ---------------- Employee self-service ----------------

@router.get("/my-payslips")
def my_payslips(user: dict = Depends(get_current_user)):
    client = get_supabase_client()
    return client.table("payroll_records").select("*").eq("user_id", user["id"]).in_(
        "status", ["finalized", "paid"]).order("year", desc=True).order("month", desc=True).execute().data or []


def _payslip_pdf(rec: dict, settings: dict, details: dict) -> bytes:
    from fpdf import FPDF

    def money(v):
        return f"{float(v or 0):,.2f}"

    p = rec.get("profiles") or {}
    pdf = FPDF(format="A4")
    pdf.set_auto_page_break(True, margin=15)
    pdf.add_page()
    pdf.set_font("Helvetica", "B", 16)
    pdf.cell(0, 9, settings.get("company_name") or "Company", align="C", new_x="LMARGIN", new_y="NEXT")
    pdf.set_font("Helvetica", "", 11)
    period = datetime.date(rec["year"], rec["month"], 1).strftime("%B %Y")
    pdf.cell(0, 7, f"Payslip for {period}", align="C", new_x="LMARGIN", new_y="NEXT")
    pdf.ln(4)

    acct = (details.get("bank_account_number") or "")
    info = [
        ("Employee", p.get("full_name") or "-"), ("Employee code", p.get("employee_code") or "-"),
        ("Designation", p.get("designation") or "-"), ("Department", p.get("department") or "-"),
        ("Date of joining", p.get("date_of_joining") or "-"), ("PAN", details.get("pan_number") or "-"),
        ("Bank", details.get("bank_name") or "-"), ("Account", ("XXXX" + acct[-4:]) if acct else "-"),
        ("Working days", f"{float(rec['working_days']):g}"), ("LOP days", f"{float(rec['lop_days']):g}"),
        ("Paid days", f"{float(rec['paid_days']):g}"), ("Status", rec["status"].capitalize()),
    ]
    pdf.set_font("Helvetica", "", 9)
    for i in range(0, len(info), 2):
        for label, val in info[i:i + 2]:
            pdf.set_font("Helvetica", "B", 9)
            pdf.cell(32, 6, label)
            pdf.set_font("Helvetica", "", 9)
            pdf.cell(63, 6, str(val)[:40])
        pdf.ln(6)
    pdf.ln(4)

    earnings = [("Basic", rec["basic"]), ("HRA", rec["hra"]), ("Conveyance", rec["conveyance"]),
                ("Medical", rec["medical"]), ("Special allowance", rec["special_allowance"]),
                ("Other allowance", rec["other_allowance"]), ("Bonus", rec["bonus"])]
    deductions = [("Provident Fund", rec["pf_employee"]), ("ESI", rec["esi_employee"]),
                  ("Professional Tax", rec["professional_tax"]), ("TDS", rec["tds"]),
                  ("Other deductions", rec["other_deductions"])]
    earnings = [e for e in earnings if float(e[1] or 0)] or [("Basic", 0)]
    deductions = [d for d in deductions if float(d[1] or 0)] or [("None", 0)]

    pdf.set_fill_color(15, 23, 42)
    pdf.set_text_color(255, 255, 255)
    pdf.set_font("Helvetica", "B", 10)
    for t, w in (("Earnings", 60), ("Rs.", 35), ("Deductions", 60), ("Rs.", 35)):
        pdf.cell(w, 8, t, border=1, fill=True, align="R" if t == "Rs." else "L")
    pdf.ln(8)
    pdf.set_text_color(0, 0, 0)
    pdf.set_font("Helvetica", "", 10)
    for i in range(max(len(earnings), len(deductions))):
        e = earnings[i] if i < len(earnings) else ("", None)
        d = deductions[i] if i < len(deductions) else ("", None)
        pdf.cell(60, 7, e[0], border=1)
        pdf.cell(35, 7, money(e[1]) if e[1] is not None else "", border=1, align="R")
        pdf.cell(60, 7, d[0], border=1)
        pdf.cell(35, 7, money(d[1]) if d[1] is not None else "", border=1, align="R")
        pdf.ln(7)
    pdf.set_font("Helvetica", "B", 10)
    pdf.cell(60, 8, "Gross earnings", border=1)
    pdf.cell(35, 8, money(rec["gross"]), border=1, align="R")
    pdf.cell(60, 8, "Total deductions", border=1)
    pdf.cell(35, 8, money(rec["total_deductions"]), border=1, align="R")
    pdf.ln(12)
    pdf.set_font("Helvetica", "B", 13)
    pdf.cell(0, 9, f"Net pay: Rs. {money(rec['net_pay'])}", new_x="LMARGIN", new_y="NEXT")
    pdf.set_font("Helvetica", "", 8)
    pdf.set_text_color(100, 116, 139)
    pdf.ln(2)
    pdf.multi_cell(0, 5, f"Employer contributions (not deducted from salary): PF Rs. {money(rec['pf_employer'])}, "
                         f"ESI Rs. {money(rec['esi_employer'])}. This is a computer-generated payslip and "
                         "does not require a signature.")
    return bytes(pdf.output())


@router.get("/records/{record_id}/payslip")
def download_payslip(record_id: str, user: dict = Depends(get_current_user)):
    client = get_supabase_client()
    rec = _record(client, record_id)
    if not is_hr(user):
        if rec["user_id"] != user["id"] or rec["status"] == "draft":
            raise HTTPException(status_code=404, detail="Payslip not found")
    det = client.table("employee_details").select("pan_number, bank_name, bank_account_number").eq(
        "user_id", rec["user_id"]).execute().data
    pdf = _payslip_pdf(rec, get_settings(client), det[0] if det else {})
    code = (rec.get("profiles") or {}).get("employee_code") or "employee"
    return Response(content=pdf, media_type="application/pdf",
                    headers={"Content-Disposition": f'attachment; filename="payslip_{code}_{rec["year"]}_{rec["month"]:02d}.pdf"'})
