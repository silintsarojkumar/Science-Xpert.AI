from typing import Optional

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.models.models import HelpDeskQuery, ReviewComment, User
from app.security.auth import as_utc
from app.security.deps import get_optional_user
from app.services.email_service import notify_admin_helpdesk, notify_admin_review

router = APIRouter(tags=["Help Desk & Reviews"])


class HelpDeskSubmit(BaseModel):
    name: str = Field(..., min_length=2, max_length=200)
    email: str = Field(..., min_length=5, max_length=255)
    subject: str = Field(..., min_length=3, max_length=255)
    query_category: str = Field("General", max_length=120)
    message: str = Field(..., min_length=10, max_length=5000)


class ReviewSubmit(BaseModel):
    name: str = Field(..., min_length=2, max_length=200)
    email: str = Field(..., min_length=5, max_length=255)
    rating: int = Field(5, ge=1, le=5)
    review_title: Optional[str] = Field(None, max_length=200)
    comment: str = Field(..., min_length=5, max_length=4000)
    feedback_type: str = Field("review", max_length=40)


@router.post("/help-desk", status_code=201)
def submit_help_desk_query(
    data: HelpDeskSubmit,
    db: Session = Depends(get_db),
    user: Optional[User] = Depends(get_optional_user),
):
    sent, note = notify_admin_helpdesk(
        data.name.strip(), data.email.strip(), data.subject.strip(), data.query_category.strip(), data.message.strip()
    )
    q = HelpDeskQuery(
        user_id=user.id if user else None,
        name=data.name.strip(),
        email=data.email.strip().lower(),
        subject=data.subject.strip(),
        query_category=data.query_category.strip(),
        message=data.message.strip(),
        status="open",
        email_notification_sent=sent,
        email_notification_note=note,
    )
    db.add(q)
    db.commit()
    db.refresh(q)
    return {
        "id": q.id,
        "status": q.status,
        "message": "Your Help Desk query has been saved and is visible in the Admin Control Panel.",
        "email_notification_sent": sent,
        "email_notification_note": note,
        "created_at": as_utc(q.created_at).isoformat(),
    }


@router.get("/help-desk/my-queries")
def my_help_desk_queries(
    db: Session = Depends(get_db),
    user: Optional[User] = Depends(get_optional_user),
):
    if not user:
        raise HTTPException(status_code=401, detail="Login required to view your ticket history.")
    rows = (
        db.query(HelpDeskQuery)
        .filter((HelpDeskQuery.user_id == user.id) | (HelpDeskQuery.email == user.email))
        .order_by(HelpDeskQuery.created_at.desc())
        .all()
    )
    return [
        {
            "id": r.id,
            "subject": r.subject,
            "query_category": r.query_category,
            "message": r.message,
            "status": r.status,
            "admin_response": r.admin_response,
            "created_at": as_utc(r.created_at).isoformat(),
        }
        for r in rows
    ]


@router.post("/reviews", status_code=201)
def submit_review(
    data: ReviewSubmit,
    db: Session = Depends(get_db),
    user: Optional[User] = Depends(get_optional_user),
):
    ftype = data.feedback_type.lower() if data.feedback_type.lower() in {"review", "comment", "feedback"} else "review"
    sent, note = notify_admin_review(
        data.name.strip(), data.email.strip(), ftype, data.rating, data.review_title or "", data.comment.strip()
    )
    rec = ReviewComment(
        user_id=user.id if user else None,
        name=data.name.strip(),
        email=data.email.strip().lower(),
        rating=data.rating,
        review_title=(data.review_title or "").strip() or None,
        comment=data.comment.strip(),
        feedback_type=ftype,
        is_visible=True,
        email_notification_sent=sent,
        email_notification_note=note,
    )
    db.add(rec)
    db.commit()
    db.refresh(rec)
    return {
        "id": rec.id,
        "message": "Thank you! Your feedback has been saved to the database.",
        "email_notification_sent": sent,
        "email_notification_note": note,
        "created_at": as_utc(rec.created_at).isoformat(),
    }


@router.get("/reviews")
def list_public_reviews(db: Session = Depends(get_db)):
    rows = (
        db.query(ReviewComment)
        .filter(ReviewComment.is_visible == True)  # noqa: E712
        .order_by(ReviewComment.created_at.desc())
        .limit(100)
        .all()
    )
    return [
        {
            "id": r.id,
            "name": r.name,
            "rating": r.rating,
            "review_title": r.review_title,
            "comment": r.comment,
            "feedback_type": r.feedback_type,
            "created_at": as_utc(r.created_at).isoformat(),
        }
        for r in rows
    ]
