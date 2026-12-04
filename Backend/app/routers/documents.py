from fastapi import APIRouter, HTTPException, Depends, UploadFile, File, Form
from typing import Optional
import uuid
import os
from app.db.supabase_client import get_admin_supabase_client
from app.routers.auth import get_current_user, require_founder
from app.services.activity_log_service import log_activity

router = APIRouter(prefix="/api/documents", tags=["Document Management"])

BUCKET = "employee-documents"
MAX_SIZE_BYTES = 10 * 1024 * 1024  # 10 MB

ALLOWED_MIME = {
    "application/pdf",
    "image/jpeg",
    "image/png",
    "image/webp",
    "application/msword",
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    "application/vnd.ms-excel",
    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
}

DOCUMENT_TYPES = [
    "aadhaar", "pan", "resume", "offer_letter", "appointment_letter",
    "education_certificate", "experience_letter", "bank_passbook",
    "payslip", "id_proof", "address_proof", "other",
]


@router.get("/types")
def list_document_types(user: dict = Depends(get_current_user)):
    return {"types": DOCUMENT_TYPES}


@router.get("")
def list_documents(employee_id: Optional[str] = None, user: dict = Depends(get_current_user)):
    """Employees see their own documents; founders can see anyone's."""
    client = get_admin_supabase_client()

    target_id = employee_id or user["id"]
    if user["role"] != "founder" and target_id != user["id"]:
        raise HTTPException(status_code=403, detail="You can only view your own documents")

    try:
        query = client.table("employee_documents").select(
            "*, profiles:user_id(full_name, employee_code)"
        )
        # A founder omitting employee_id gets the whole company's documents.
        if not (user["role"] == "founder" and employee_id is None):
            query = query.eq("user_id", target_id)

        res = query.order("created_at", desc=True).execute()
        return res.data or []
    except Exception as e:
        if "employee_documents" in str(e):
            return []
        raise HTTPException(status_code=500, detail=str(e))


@router.post("/upload")
async def upload_document(
    file: UploadFile = File(...),
    document_type: str = Form(...),
    title: str = Form(...),
    employee_id: Optional[str] = Form(None),
    notes: Optional[str] = Form(None),
    user: dict = Depends(get_current_user),
):
    """Upload a document to Supabase Storage and register it."""
    client = get_admin_supabase_client()

    target_id = employee_id or user["id"]
    if user["role"] != "founder" and target_id != user["id"]:
        raise HTTPException(status_code=403, detail="You can only upload documents to your own profile")

    if document_type not in DOCUMENT_TYPES:
        raise HTTPException(status_code=400, detail=f"Invalid document type. Allowed: {', '.join(DOCUMENT_TYPES)}")

    contents = await file.read()
    if len(contents) > MAX_SIZE_BYTES:
        raise HTTPException(status_code=400, detail="File exceeds the 10 MB limit")
    if not contents:
        raise HTTPException(status_code=400, detail="Uploaded file is empty")

    mime = file.content_type or "application/octet-stream"
    if mime not in ALLOWED_MIME:
        raise HTTPException(
            status_code=400,
            detail="Unsupported file type. Allowed: PDF, JPG, PNG, WEBP, DOC/DOCX, XLS/XLSX",
        )

    ext = os.path.splitext(file.filename or "")[1].lower()[:10]
    storage_path = f"{target_id}/{document_type}/{uuid.uuid4().hex}{ext}"

    try:
        client.storage.from_(BUCKET).upload(
            path=storage_path,
            file=contents,
            file_options={"content-type": mime, "upsert": "false"},
        )
    except Exception as e:
        raise HTTPException(
            status_code=500,
            detail=f"Storage upload failed. Ensure the '{BUCKET}' bucket exists in Supabase. Error: {str(e)}",
        )

    try:
        res = client.table("employee_documents").insert({
            "user_id": target_id,
            "document_type": document_type,
            "title": title,
            "file_name": file.filename,
            "file_path": storage_path,
            "file_size": len(contents),
            "mime_type": mime,
            "uploaded_by": user["id"],
            "notes": notes,
        }).execute()
        record = res.data[0]
    except Exception as e:
        # Roll back the orphaned object so storage doesn't drift from the table.
        try:
            client.storage.from_(BUCKET).remove([storage_path])
        except Exception:
            pass
        raise HTTPException(status_code=500, detail=f"Failed to save document record: {str(e)}")

    log_activity(
        client, user,
        action="document_upload",
        description=f"Uploaded document '{title}' ({document_type})",
        entity_type="document",
        entity_id=record["id"],
        metadata={"target_user": target_id, "file_name": file.filename},
    )

    return {"message": "Document uploaded successfully", "document": record}


@router.get("/{document_id}/download")
def get_download_url(document_id: str, user: dict = Depends(get_current_user)):
    """Return a short-lived signed URL for the document."""
    client = get_admin_supabase_client()
    try:
        res = client.table("employee_documents").select("*").eq("id", document_id).single().execute()
    except Exception:
        raise HTTPException(status_code=404, detail="Document not found")

    doc = res.data
    if not doc:
        raise HTTPException(status_code=404, detail="Document not found")
    if user["role"] != "founder" and doc["user_id"] != user["id"]:
        raise HTTPException(status_code=403, detail="You can only download your own documents")

    try:
        signed = client.storage.from_(BUCKET).create_signed_url(doc["file_path"], 300)
        url = signed.get("signedURL") or signed.get("signedUrl")
        if not url:
            raise ValueError("No signed URL returned")
        return {"url": url, "expires_in": 300, "file_name": doc["file_name"]}
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Failed to generate download link: {str(e)}")


@router.delete("/{document_id}")
def delete_document(document_id: str, founder: dict = Depends(require_founder)):
    """Founder deletes a document from both storage and the table."""
    client = get_admin_supabase_client()
    try:
        res = client.table("employee_documents").select("*").eq("id", document_id).single().execute()
    except Exception:
        raise HTTPException(status_code=404, detail="Document not found")

    doc = res.data
    if not doc:
        raise HTTPException(status_code=404, detail="Document not found")

    try:
        client.storage.from_(BUCKET).remove([doc["file_path"]])
    except Exception:
        pass  # Table record is the source of truth; drop it even if the object is already gone.

    client.table("employee_documents").delete().eq("id", document_id).execute()

    log_activity(
        client, founder,
        action="document_delete",
        description=f"Deleted document '{doc['title']}'",
        entity_type="document",
        entity_id=document_id,
    )

    return {"message": "Document deleted successfully"}
