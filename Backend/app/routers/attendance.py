from fastapi import APIRouter, HTTPException, Depends, UploadFile, File, Form, status
from typing import Optional, List
import uuid
import datetime
from app.db.supabase_client import get_supabase_client
from app.routers.auth import get_current_user, require_hr, is_hr, team_ids, can_manage
from app.services.face_service import face_service, FaceEngineUnavailable
from app.services.geofence_service import verify_geofence
from app.services.hr_common import get_settings, local_today, working_dates, fetch_all

router = APIRouter(prefix="/api/attendance", tags=["Attendance Verification"])


def create_admin_notification(client, notif_type: str, title: str, message: str,
                              employee_id: str = None, metadata: dict = None):
    """Insert a notification into admin_notifications table."""
    try:
        client.table("admin_notifications").insert({
            "id": str(uuid.uuid4()),
            "type": notif_type,
            "title": title,
            "message": message,
            "employee_id": employee_id,
            "metadata": metadata or {},
            "is_read": False,
            "created_at": datetime.datetime.now(datetime.timezone.utc).isoformat(),
        }).execute()
    except Exception as e:
        import logging
        logging.getLogger("attendance").warning(f"Failed to create notification: {e}")


@router.post("/check-in")
async def employee_check_in(
    image: UploadFile = File(...),
    latitude: float = Form(...),
    longitude: float = Form(...),
    user_id: Optional[str] = Form(None)
):
    """
    Attendance Check-In Pipeline:
    1. Geofence check (allow even if outside, but flag + notify admin)
    2. SCRFD Face Detection
    3. Multi-signal Anti-Spoofing (flag + notify admin if suspected)
    4. ArcFace/GLinT360K Embedding Match
    5. Record attendance
    """
    client = get_supabase_client()

    # 1. Company settings
    settings_res = client.table("company_settings").select("*").limit(1).execute()
    if not settings_res.data:
        raise HTTPException(status_code=500, detail="Company settings not found in database")

    comp_settings = settings_res.data[0]
    office_lat = comp_settings["office_latitude"]
    office_lng = comp_settings["office_longitude"]
    radius_meters = comp_settings["geofence_radius_meters"]
    match_threshold = comp_settings.get("face_match_threshold", 0.45)

    # 2. Geofence — allow but flag violations
    geo_result = verify_geofence(latitude, longitude, office_lat, office_lng, radius_meters)
    is_outside_geofence = not geo_result["is_inside"]

    # 3. AI Face Processing + Anti-Spoofing
    image_bytes = await image.read()
    try:
        ai_res = face_service.process_image(image_bytes)
    except FaceEngineUnavailable as e:
        raise HTTPException(status_code=503, detail=f"Face recognition engine unavailable: {e}")
    except Exception as e:
        raise HTTPException(status_code=400, detail=f"Image processing error: {str(e)}")

    if not ai_res.get("face_detected"):
        raise HTTPException(status_code=400, detail=ai_res.get("error", "No face detected in live camera frame"))

    liveness_score = ai_res["liveness_score"]
    is_spoofed = ai_res.get("is_spoofed", False)
    spoofing_confidence = ai_res.get("spoofing_confidence", 0.0)

    if liveness_score < 0.30:
        raise HTTPException(
            status_code=400,
            detail=f"Anti-spoofing alert: Liveness check critically failed (score: {liveness_score}). Presentation attack suspected."
        )

    query_embedding = ai_res["embedding"]
    matched_user_id = user_id
    match_similarity = 1.0 - match_threshold

    # 4. Embedding Vector Matching
    if not matched_user_id:
        try:
            match_rpc = client.rpc("match_face", {
                "query_embedding": query_embedding,
                "match_threshold": match_threshold,
                "match_count": 1
            }).execute()
        except Exception as e:
            raise HTTPException(
                status_code=500,
                detail=f"Face matching failed. Ensure the match_face RPC function exists in Supabase. Error: {str(e)}"
            )

        if not match_rpc.data or len(match_rpc.data) == 0:
            raise HTTPException(
                status_code=404,
                detail="Face not recognized. You must be enrolled by the Administrator to mark attendance."
            )

        matched_user_id = match_rpc.data[0]["user_id"]
        cosine_dist = match_rpc.data[0]["distance"]
        match_similarity = round(1.0 - cosine_dist, 3)
    else:
        import numpy as np
        user_emb_res = client.table("face_embeddings").select("embedding").eq("user_id", matched_user_id).execute()
        if not user_emb_res.data or len(user_emb_res.data) == 0:
            raise HTTPException(status_code=400, detail="User does not have any enrolled facial profiles")

        q_vec = np.array(query_embedding, dtype=np.float32)
        best_dist = 1.0
        for row in user_emb_res.data:
            template = np.array(row["embedding"], dtype=np.float32)
            dist = 1.0 - float(np.dot(q_vec, template))
            if dist < best_dist:
                best_dist = dist

        if best_dist > match_threshold:
            raise HTTPException(
                status_code=400,
                detail=f"Face identity verification failed. Distance ({round(best_dist, 3)}) exceeds threshold ({match_threshold})."
            )
        match_similarity = round(1.0 - best_dist, 3)

    # Fetch employee profile — deactivated or admin accounts cannot mark attendance
    emp_res = client.table("profiles").select("id, full_name, employee_code, department, role, is_active").eq(
        "id", matched_user_id).execute()
    if not emp_res.data:
        raise HTTPException(status_code=404, detail="Matched face has no employee profile")
    employee = emp_res.data[0]
    if not employee.get("is_active", True):
        raise HTTPException(status_code=403, detail="This employee account is deactivated. Please contact HR.")
    employee = {k: employee.get(k) for k in ("id", "full_name", "employee_code", "department")}
    emp_name = employee.get("full_name", "Unknown")
    emp_code = employee.get("employee_code", "—")

    # 5. Upload attendance snapshot
    today_local = local_today(comp_settings)
    snapshot_path = f"checkins/{matched_user_id}_{today_local.isoformat()}_{uuid.uuid4().hex[:6]}.jpg"
    try:
        client.storage.from_("attendance-snapshots").upload(
            path=snapshot_path,
            file=image_bytes,
            file_options={"content-type": "image/jpeg", "upsert": "true"}
        )
    except Exception:
        snapshot_path = None

    # 6. Record Check-In
    try:
        checkin_res = client.rpc("record_employee_check_in", {
            "p_user_id": matched_user_id,
            "p_lat": latitude,
            "p_lng": longitude,
            "p_distance": geo_result["distance_meters"],
            "p_is_inside_geofence": not is_outside_geofence,
            "p_liveness_score": liveness_score,
            "p_match_similarity": match_similarity,
            "p_snapshot_path": snapshot_path
        }).execute()
        record_info = checkin_res.data[0] if checkin_res.data else {}
    except Exception as e:
        raise HTTPException(
            status_code=500,
            detail=f"Failed to record attendance. Ensure the record_employee_check_in RPC exists in Supabase. Error: {str(e)}"
        )

    action = record_info.get("action", "check_in")
    if action == "too_soon":
        wait = record_info.get("wait_minutes") or 0
        raise HTTPException(status_code=409, detail=f"{emp_name}, you are already checked in. "
                                                    f"Check-out opens in {wait} minute(s).")

    # 7. Admin notifications for violations
    if is_spoofed:
        create_admin_notification(
            client,
            notif_type="spoofing_alert",
            title="Spoofing Attempt Detected",
            message=f"{emp_name} ({emp_code}) may have used a phone/screen to mark attendance. "
                    f"Liveness score: {liveness_score}, Spoofing confidence: {spoofing_confidence}.",
            employee_id=matched_user_id,
            metadata={
                "liveness_score": liveness_score,
                "spoofing_confidence": spoofing_confidence,
                "anti_spoofing_signals": ai_res.get("anti_spoofing_signals", {}),
                "snapshot_path": snapshot_path,
                "timestamp": datetime.datetime.now(datetime.timezone.utc).isoformat(),
            },
        )

    if is_outside_geofence:
        create_admin_notification(
            client,
            notif_type="geofence_violation",
            title="Out-of-Geofence Attendance",
            message=f"{emp_name} ({emp_code}) marked attendance from {geo_result['distance_meters']}m away "
                    f"(permitted radius: {radius_meters}m).",
            employee_id=matched_user_id,
            metadata={
                "distance_meters": geo_result["distance_meters"],
                "permitted_radius": radius_meters,
                "latitude": latitude,
                "longitude": longitude,
                "snapshot_path": snapshot_path,
                "timestamp": datetime.datetime.now(datetime.timezone.utc).isoformat(),
            },
        )

    # Build response
    warnings = []
    worked = record_info.get("worked_minutes")
    if action == "check_out":
        hrs = f"{int(worked or 0) // 60}h {int(worked or 0) % 60}m"
        message = f"Checked out. Worked {hrs} today. Have a good evening!"
    elif record_info.get("is_late"):
        message = "Checked in — marked as LATE."
    else:
        message = "Checked in successfully! Have a productive day."
    if is_spoofed:
        warnings.append(f"Spoofing suspected (confidence: {spoofing_confidence}). Admin has been notified.")
    if is_outside_geofence:
        warnings.append(f"Outside geofence ({geo_result['distance_meters']}m away). Admin has been notified.")

    return {
        "success": True,
        "action": action,
        "check_out_time": record_info.get("check_out_time"),
        "worked_minutes": worked,
        "status": record_info.get("final_status", "present"),
        "is_late": record_info.get("is_late", False),
        "check_in_time": record_info.get("check_in_time"),
        "distance_meters": geo_result["distance_meters"],
        "is_outside_geofence": is_outside_geofence,
        "liveness_score": liveness_score,
        "is_spoofed": is_spoofed,
        "match_similarity": match_similarity,
        "employee": employee,
        "message": message,
        "warnings": warnings,
    }


ATT_JOIN = "profiles:user_id(full_name, employee_code, department, designation, avatar_url)"


def _scope_query(client, q, user: dict, scope: str):
    """mine: own rows · team: a manager's direct reports · all: HR/Admin only."""
    if scope == "all" and is_hr(user):
        return q
    if scope in ("team", "all"):
        return q.in_("user_id", team_ids(client, user["id"]) or ["00000000-0000-0000-0000-000000000000"])
    return q.eq("user_id", user["id"])


@router.get("/today")
def get_today_attendance(scope: Optional[str] = None, user: dict = Depends(get_current_user)):
    """Today's attendance (company timezone). Admin/HR default to everyone."""
    client = get_supabase_client()
    scope = scope or ("all" if is_hr(user) else "mine")
    today_str = local_today(get_settings(client)).isoformat()

    def build():
        q = client.table("attendance").select(f"*, {ATT_JOIN}").eq("attendance_date", today_str)
        return _scope_query(client, q, user, scope).order("check_in_time", desc=True)
    return fetch_all(build)


@router.get("/history")
def get_attendance_history(
    start_date: Optional[datetime.date] = None,
    end_date: Optional[datetime.date] = None,
    scope: Optional[str] = None,
    employee_id: Optional[str] = None,
    user: dict = Depends(get_current_user)
):
    """Historical attendance. Admin/HR default to everyone; managers may pass scope=team."""
    client = get_supabase_client()
    scope = scope or ("all" if is_hr(user) else "mine")

    def build():
        q = client.table("attendance").select(f"*, {ATT_JOIN}")
        q = _scope_query(client, q, user, scope)
        if employee_id:
            q = q.eq("user_id", employee_id)
        if start_date:
            q = q.gte("attendance_date", start_date.isoformat())
        if end_date:
            q = q.lte("attendance_date", end_date.isoformat())
        return q.order("attendance_date", desc=True).order("id")
    return fetch_all(build)


def _month_bounds(year: int, month: int):
    start = datetime.date(year, month, 1)
    end = (start + datetime.timedelta(days=32)).replace(day=1) - datetime.timedelta(days=1)
    return start, end


def monthly_summary(client, settings: dict, user_id: str, year: int, month: int) -> dict:
    """Per-employee month roll-up used by the dashboard and by payroll (LOP)."""
    start, end = _month_bounds(year, month)
    today = local_today(settings)
    upto = min(end, today)
    wdays = working_dates(client, settings, start, end)
    elapsed = [d for d in wdays if d <= upto]
    rows = client.table("attendance").select("attendance_date, status, check_in_time, check_out_time").eq(
        "user_id", user_id).gte("attendance_date", start.isoformat()).lte("attendance_date", end.isoformat()).execute().data or []
    counts = {"present": 0, "late": 0, "absent": 0, "on_leave": 0, "half_day": 0, "holiday": 0}
    minutes, days_with_hours = 0, 0
    for r in rows:
        counts[r["status"]] = counts.get(r["status"], 0) + 1
        if r.get("check_in_time") and r.get("check_out_time"):
            ci = datetime.datetime.fromisoformat(r["check_in_time"])
            co = datetime.datetime.fromisoformat(r["check_out_time"])
            minutes += max(0, int((co - ci).total_seconds() // 60))
            days_with_hours += 1
    return {
        "year": year, "month": month, "working_days": len(wdays), "elapsed_working_days": len(elapsed),
        **counts, "attended": counts["present"] + counts["late"] + counts["half_day"],
        "total_worked_minutes": minutes,
        "avg_worked_minutes": round(minutes / days_with_hours) if days_with_hours else 0,
    }


@router.get("/summary")
def get_monthly_summary(year: Optional[int] = None, month: Optional[int] = None,
                        employee_id: Optional[str] = None, user: dict = Depends(get_current_user)):
    client = get_supabase_client()
    settings = get_settings(client)
    today = local_today(settings)
    year, month = year or today.year, month or today.month
    if not 1 <= month <= 12:
        raise HTTPException(status_code=400, detail="Month must be 1-12")
    target = employee_id or user["id"]
    if target != user["id"]:
        emp = client.table("profiles").select("id, manager_id").eq("id", target).execute().data
        if not emp or not can_manage(user, emp[0]):
            raise HTTPException(status_code=403, detail="Not allowed to view this employee's attendance")
    return monthly_summary(client, settings, target, year, month)


@router.post("/run-morning-routine")
def trigger_morning_routine(actor: dict = Depends(require_hr)):
    """HR/Admin triggers the absence routine manually (marks today's absentees)."""
    from app.services.scheduler_service import run_morning_absence_check
    count = run_morning_absence_check(force=True)
    return {"message": "Morning absence routine executed", "records_processed": count}
