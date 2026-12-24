"""Company policies / handbook: HR publishes documents, staff read and acknowledge them."""
import datetime
import os
import uuid
from typing import Optional

from fastapi import APIRouter, HTTPException, Depends, UploadFile, File, Form, status

from app.db.supabase_client import get_supabase_client
from app.routers.auth import get_current_user, require_hr, STAFF_ROLES
from app.services.activity_log_service import log_activity
from app.services.hr_common import notify_user

router = APIRouter(prefix="/api/policies", tags=["Company Policies"])
BUCKET = "company-policies"
MAX_BYTES = 10 * 1024 * 1024
ALLOWED = {
    "application/pdf": ".pdf",
    "application/msword": ".doc",
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document": ".docx",
    "image/png": ".png",
    "image/jpeg": ".jpg",
}


def _staff(client) -> list:
    return client.table("profiles").select("id, full_name, employee_code, department").in_(
        "role", list(STAFF_ROLES)).eq("is_active", True).order("full_name").execute().data or []


@router.get("")
def list_policies(user: dict = Depends(get_current_user)):
    """Active policies with the caller's acknowledgement status (HR also gets counts)."""
    client = get_supabase_client()
    pols = client.table("policies").select("*").eq("is_active", True).order("created_at", desc=True).execute().data or []
    mine = {a["policy_id"]: a["acknowledged_at"] for a in client.table("policy_acknowledgements").select(
        "policy_id, acknowledged_at").eq("user_id", user["id"]).execute().data or []}
    hr = user.get("role") in ("founder", "hr")
    staff_total = len(_staff(client)) if hr else None
    counts = {}
    if hr and pols:
        for a in client.table("policy_acknowledgements").select("policy_id").in_(
                "policy_id", [p["id"] for p in pols]).execute().data or []:
            counts[a["policy_id"]] = counts.get(a["policy_id"], 0) + 1
    for p in pols:
        p["acknowledged_at"] = mine.get(p["id"])
        if hr:
            p["ack_count"], p["staff_total"] = counts.get(p["id"], 0), staff_total
    return pols


@router.get("/pending-count")
def pending_count(user: dict = Depends(get_current_user)):
    client = get_supabase_client()
    pols = client.table("policies").select("id").eq("is_active", True).eq("requires_ack", True).execute().data or []
    acked = {a["policy_id"] for a in client.table("policy_acknowledgements").select("policy_id").eq(
        "user_id", user["id"]).execute().data or []}
    return {"count": sum(1 for p in pols if p["id"] not in acked)}


@router.post("", status_code=status.HTTP_201_CREATED)
async def publish_policy(
    title: str = Form(...),
    category: str = Form("general"),
    description: Optional[str] = Form(None),
    version: str = Form("1.0"),
    requires_ack: bool = Form(True),
    file: UploadFile = File(...),
    actor: dict = Depends(require_hr),
):
    if len(title.strip()) < 3:
        raise HTTPException(status_code=400, detail="Title is too short")
    contents = await file.read()
    if not contents:
        raise HTTPException(status_code=400, detail="The file is empty")
    if len(contents) > MAX_BYTES:
        raise HTTPException(status_code=400, detail="Policy documents must be 10 MB or smaller")
    mime = (file.content_type or "").lower()
    if mime not in ALLOWED:
        raise HTTPException(status_code=400, detail="Upload a PDF, Word document or image")

    client = get_supabase_client()
    path = f"policies/{uuid.uuid4().hex}{ALLOWED[mime]}"
    try:
        client.storage.from_(BUCKET).upload(path=path, file=contents, file_options={"content-type": mime})
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Upload failed. Ensure the '{BUCKET}' bucket exists "
                                                    f"(migration 003). Error: {e}")
    row = client.table("policies").insert({
        "title": title.strip(), "category": category.strip() or "general", "description": description,
        "version": version.strip() or "1.0", "file_path": path,
        "file_name": os.path.basename(file.filename or f"policy{ALLOWED[mime]}"), "mime_type": mime,
        "requires_ack": requires_ack, "published_by": actor["id"],
    }).execute().data[0]
    log_activity(client, actor, action="policy_published", description=f"Published policy '{row['title']}' v{row['version']}",
                 entity_type="policy", entity_id=row["id"])
    for s in _staff(client):
        if s["id"] != actor["id"]:
            notify_user(client, s["id"], "policy_published", "New company policy",
                        f"'{row['title']}' was published." + (" Please read and acknowledge it." if requires_ack else ""),
                        "policies")
    return {"message": "Policy published", "policy": row}


@router.get("/{policy_id}/download")
def download_policy(policy_id: str, user: dict = Depends(get_current_user)):
    client = get_supabase_client()
    res = client.table("policies").select("file_path, file_name, is_active").eq("id", policy_id).execute().data
    if not res or (not res[0]["is_active"] and user.get("role") not in ("founder", "hr")):
        raise HTTPException(status_code=404, detail="Policy not found")
    try:
        signed = client.storage.from_(BUCKET).create_signed_url(res[0]["file_path"], 300)
        url = signed.get("signedURL") or signed.get("signedUrl")
        if not url:
            raise ValueError("No signed URL returned")
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Could not create download link: {e}")
    return {"url": url, "file_name": res[0]["file_name"]}


@router.post("/{policy_id}/acknowledge")
def acknowledge_policy(policy_id: str, user: dict = Depends(get_current_user)):
    client = get_supabase_client()
    if not client.table("policies").select("id").eq("id", policy_id).eq("is_active", True).execute().data:
        raise HTTPException(status_code=404, detail="Policy not found")
    client.table("policy_acknowledgements").upsert(
        {"policy_id": policy_id, "user_id": user["id"],
         "acknowledged_at": datetime.datetime.now(datetime.timezone.utc).isoformat()},
        on_conflict="policy_id,user_id", ignore_duplicates=True).execute()
    log_activity(client, user, action="policy_acknowledged", description="Acknowledged a company policy",
                 entity_type="policy", entity_id=policy_id)
    return {"message": "Thank you — acknowledgement recorded"}


@router.get("/{policy_id}/acknowledgements")
def policy_ack_report(policy_id: str, actor: dict = Depends(require_hr)):
    """Who has and hasn't acknowledged a policy."""
    client = get_supabase_client()
    acks = {a["user_id"]: a["acknowledged_at"] for a in client.table("policy_acknowledgements").select(
        "user_id, acknowledged_at").eq("policy_id", policy_id).execute().data or []}
    staff = _staff(client)
    return {
        "acknowledged": [{**s, "acknowledged_at": acks[s["id"]]} for s in staff if s["id"] in acks],
        "pending": [s for s in staff if s["id"] not in acks],
    }


@router.post("/{policy_id}/remind")
def remind_pending(policy_id: str, actor: dict = Depends(require_hr)):
    client = get_supabase_client()
    pol = client.table("policies").select("title").eq("id", policy_id).execute().data
    if not pol:
        raise HTTPException(status_code=404, detail="Policy not found")
    acked = {a["user_id"] for a in client.table("policy_acknowledgements").select("user_id").eq(
        "policy_id", policy_id).execute().data or []}
    pending = [s for s in _staff(client) if s["id"] not in acked]
    for s in pending:
        notify_user(client, s["id"], "policy_reminder", "Policy acknowledgement pending",
                    f"Please read and acknowledge '{pol[0]['title']}'.", "policies")
    return {"message": f"Reminder sent to {len(pending)} employee(s)"}


@router.delete("/{policy_id}")
def archive_policy(policy_id: str, actor: dict = Depends(require_hr)):
    """Archive (soft-delete) so acknowledgement history is kept."""
    client = get_supabase_client()
    res = client.table("policies").update({"is_active": False}).eq("id", policy_id).execute().data
    if not res:
        raise HTTPException(status_code=404, detail="Policy not found")
    log_activity(client, actor, action="policy_archived", description=f"Archived policy '{res[0]['title']}'",
                 entity_type="policy", entity_id=policy_id)
    return {"message": "Policy archived"}
