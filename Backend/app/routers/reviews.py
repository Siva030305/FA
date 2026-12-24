"""Performance reviews: a manager (or HR) drafts and submits a review; the employee reads it,
adds comments and acknowledges it."""
import datetime
from typing import Optional, Dict

from fastapi import APIRouter, HTTPException, Depends, status
from pydantic import BaseModel, Field, field_validator

from app.db.supabase_client import get_supabase_client
from app.routers.auth import get_current_user, require_approver, can_manage, is_hr, team_ids
from app.services.activity_log_service import log_activity
from app.services.hr_common import fetch_all, notify_user

router = APIRouter(prefix="/api/reviews", tags=["Performance Reviews"])
JOIN = ("employee:employee_id(full_name, employee_code, department, designation, manager_id), "
        "reviewer:reviewer_id(full_name)")
NO_IDS = ["00000000-0000-0000-0000-000000000000"]
COMPETENCIES = ["Quality of work", "Productivity", "Communication", "Teamwork",
                "Initiative", "Punctuality & attendance", "Job knowledge"]


def _now():
    return datetime.datetime.now(datetime.timezone.utc).isoformat()


class ReviewPayload(BaseModel):
    employee_id: Optional[str] = None
    period_label: Optional[str] = Field(None, min_length=2, max_length=60)
    period_start: Optional[datetime.date] = None
    period_end: Optional[datetime.date] = None
    ratings: Optional[Dict[str, float]] = None
    strengths: Optional[str] = None
    improvements: Optional[str] = None
    goals: Optional[str] = None

    @field_validator("ratings")
    @classmethod
    def _r(cls, v):
        if v is not None and any(not 1 <= x <= 5 for x in v.values()):
            raise ValueError("Ratings must be between 1 and 5")
        return v


class AckPayload(BaseModel):
    employee_comments: Optional[str] = Field(None, max_length=2000)


def _overall(ratings: dict):
    vals = [float(x) for x in (ratings or {}).values()]
    return round(sum(vals) / len(vals), 1) if vals else None


def _get(client, review_id: str) -> dict:
    res = client.table("performance_reviews").select(f"*, {JOIN}").eq("id", review_id).execute().data
    if not res:
        raise HTTPException(status_code=404, detail="Review not found")
    return res[0]


def _can_edit(user, review) -> bool:
    emp = {**(review.get("employee") or {}), "id": review["employee_id"]}
    return can_manage(user, emp)


@router.get("/competencies")
def competencies(user: dict = Depends(get_current_user)):
    return {"competencies": COMPETENCIES}


@router.get("")
def list_reviews(scope: str = "mine", user: dict = Depends(get_current_user)):
    """mine: reviews about me (submitted ones only) · team: my reports · all: HR."""
    client = get_supabase_client()

    def build():
        q = client.table("performance_reviews").select(f"*, {JOIN}")
        if scope == "all" and is_hr(user):
            pass
        elif scope in ("team", "all"):
            q = q.in_("employee_id", team_ids(client, user["id"]) or NO_IDS)
        else:
            q = q.eq("employee_id", user["id"]).neq("status", "draft")
        return q.order("created_at", desc=True)
    return fetch_all(build)


@router.post("", status_code=status.HTTP_201_CREATED)
def create_review(payload: ReviewPayload, user: dict = Depends(require_approver)):
    if not payload.employee_id or not payload.period_label:
        raise HTTPException(status_code=400, detail="Employee and review period are required")
    client = get_supabase_client()
    emp = client.table("profiles").select("id, full_name, manager_id").eq("id", payload.employee_id).execute().data
    if not emp or not can_manage(user, emp[0]):
        raise HTTPException(status_code=403, detail="You can only review your own team members")
    if payload.period_start and payload.period_end and payload.period_end < payload.period_start:
        raise HTTPException(status_code=400, detail="Period end is before period start")
    data = payload.model_dump(exclude_none=True)
    for k in ("period_start", "period_end"):
        if k in data:
            data[k] = data[k].isoformat()
    data.update({"reviewer_id": user["id"], "overall_rating": _overall(data.get("ratings")), "status": "draft"})
    row = client.table("performance_reviews").insert(data).execute().data[0]
    log_activity(client, user, action="review_created",
                 description=f"Started a {payload.period_label} review for {emp[0]['full_name']}",
                 entity_type="performance_review", entity_id=row["id"])
    return {"message": "Review saved as draft", "review": row}


@router.put("/{review_id}")
def update_review(review_id: str, payload: ReviewPayload, user: dict = Depends(require_approver)):
    client = get_supabase_client()
    rev = _get(client, review_id)
    if not _can_edit(user, rev):
        raise HTTPException(status_code=403, detail="Not allowed to edit this review")
    if rev["status"] != "draft":
        raise HTTPException(status_code=409, detail="Only draft reviews can be edited")
    data = payload.model_dump(exclude_none=True, exclude={"employee_id"})
    for k in ("period_start", "period_end"):
        if k in data:
            data[k] = data[k].isoformat()
    if "ratings" in data:
        data["overall_rating"] = _overall(data["ratings"])
    data["updated_at"] = _now()
    client.table("performance_reviews").update(data).eq("id", review_id).execute()
    return {"message": "Review updated", "review": _get(client, review_id)}


@router.post("/{review_id}/submit")
def submit_review(review_id: str, user: dict = Depends(require_approver)):
    client = get_supabase_client()
    rev = _get(client, review_id)
    if not _can_edit(user, rev):
        raise HTTPException(status_code=403, detail="Not allowed to submit this review")
    if rev["status"] != "draft":
        raise HTTPException(status_code=409, detail="This review has already been submitted")
    if not rev.get("ratings"):
        raise HTTPException(status_code=400, detail="Add ratings before submitting")
    client.table("performance_reviews").update({"status": "submitted", "submitted_at": _now(),
                                                "updated_at": _now()}).eq("id", review_id).execute()
    log_activity(client, user, action="review_submitted",
                 description=f"Submitted {rev['period_label']} review for {(rev.get('employee') or {}).get('full_name')}",
                 entity_type="performance_review", entity_id=review_id)
    notify_user(client, rev["employee_id"], "review_submitted", "Performance review shared",
                f"Your {rev['period_label']} performance review is ready. Please read and acknowledge it.", "reviews")
    return {"message": "Review submitted to the employee"}


@router.post("/{review_id}/acknowledge")
def acknowledge_review(review_id: str, payload: AckPayload, user: dict = Depends(get_current_user)):
    client = get_supabase_client()
    rev = _get(client, review_id)
    if rev["employee_id"] != user["id"]:
        raise HTTPException(status_code=403, detail="Only the reviewed employee can acknowledge")
    if rev["status"] != "submitted":
        raise HTTPException(status_code=409, detail="This review isn't awaiting acknowledgement")
    client.table("performance_reviews").update({
        "status": "acknowledged", "acknowledged_at": _now(), "updated_at": _now(),
        "employee_comments": payload.employee_comments,
    }).eq("id", review_id).execute()
    if rev.get("reviewer_id"):
        notify_user(client, rev["reviewer_id"], "review_acknowledged", "Review acknowledged",
                    f"{user['full_name']} acknowledged their {rev['period_label']} review.", "reviews")
    return {"message": "Review acknowledged"}


@router.delete("/{review_id}")
def delete_review(review_id: str, user: dict = Depends(require_approver)):
    client = get_supabase_client()
    rev = _get(client, review_id)
    if not _can_edit(user, rev) or (rev["status"] != "draft" and not is_hr(user)):
        raise HTTPException(status_code=403, detail="Only drafts can be deleted (HR can delete any review)")
    client.table("performance_reviews").delete().eq("id", review_id).execute()
    return {"message": "Review deleted"}
