import csv
import io
import secrets
from datetime import timedelta
from pathlib import Path
from typing import Optional

from fastapi import APIRouter, Depends, File, HTTPException, Query, UploadFile
from fastapi.responses import Response
from pydantic import BaseModel, Field
from sqlalchemy import func
from sqlalchemy.orm import Session

from app.ai.shree_service import resolve_ai_config, test_ai_connection
from app.api.public import DEFAULT_SEO, DEFAULT_VOICE
from app.config.settings import settings
from app.security.crypto import decrypt_secret, encrypt_secret, mask_secret
from app.core.database import ensure_upload_dir, get_db
from app.models.models import (
    AdminAccount,
    AdminLoginRecord,
    AppConfig,
    AuditLog,
    DeveloperProfile,
    Feature,
    FeatureBriefing,
    FeatureUsageDaily,
    HelpDeskQuery,
    PaymentMethod,
    PaymentRecord,
    Polymer,
    ReferenceItem,
    ResearchDocument,
    ReviewComment,
    ScientificAnalysisRecord,
    SoftwareMessage,
    Solvent,
    Subscription,
    SubscriptionPlan,
    User,
    UserLoginRecord,
    UserProfile,
)
from app.security.auth import as_utc, hash_password, utcnow, validate_password_strength, verify_password
from app.security.deps import get_current_admin, refresh_user_subscriptions, require_admin_roles
from app.services.export_service import build_table_pdf

router = APIRouter(prefix="/admin", tags=["Admin Control Panel"])


class BlockUserRequest(BaseModel):
    reason: Optional[str] = Field(None, max_length=500)


class SubscriptionToggleRequest(BaseModel):
    enabled: bool
    message: Optional[str] = None


class PlanUpdateRequest(BaseModel):
    amount_inr: float = Field(..., gt=0)
    description: Optional[str] = None
    is_active: Optional[bool] = None


class PaymentReviewRequest(BaseModel):
    action: str  # approve | reject
    admin_remarks: Optional[str] = Field(None, max_length=1000)


class PaymentMethodCreateRequest(BaseModel):
    method_type: str = Field("upi", max_length=40)
    label: str = Field(..., min_length=2, max_length=150)
    upi_id: Optional[str] = None
    upi_number: Optional[str] = None
    account_holder: Optional[str] = None
    bank_name: Optional[str] = None
    account_number: Optional[str] = None
    ifsc_code: Optional[str] = None
    notes: Optional[str] = None
    activate_now: bool = True


class FeatureCreateRequest(BaseModel):
    name: str = Field(..., min_length=2, max_length=150)
    slug: str = Field(..., min_length=2, max_length=100)
    route: str = Field(..., max_length=200)
    icon: str = Field("FlaskConical", max_length=64)
    category: str = Field("Custom Module", max_length=80)
    is_protected: bool = True
    what_it_does: str = ""
    scientific_purpose: str = ""
    input_requirements: str = ""
    output_description: str = ""
    research_use_case: str = ""


class FeatureUpdateRequest(BaseModel):
    is_enabled: Optional[bool] = None
    is_protected: Optional[bool] = None
    daily_limit: Optional[int] = Field(None, ge=0, le=100000)
    what_it_does: Optional[str] = None
    scientific_purpose: Optional[str] = None
    input_requirements: Optional[str] = None
    output_description: Optional[str] = None
    research_use_case: Optional[str] = None


class MessageCreateRequest(BaseModel):
    title: str = Field(..., min_length=2, max_length=200)
    content: str = Field(..., min_length=2, max_length=4000)
    message_type: str = Field("announcement", max_length=40)
    is_active: bool = True


class ThemeUpdateRequest(BaseModel):
    theme_name: str = Field("Navy Blue 3D", max_length=80)
    primary_hex: str = Field("#0e1b3d", max_length=20)
    accent_hex: str = Field("#22d3ee", max_length=20)
    bg_hex: str = Field("#040814", max_length=20)


class DeveloperUpdateRequest(BaseModel):
    name: str = Field(..., min_length=2, max_length=200)
    software_developed: str = Field("ScienceXpert.AI", max_length=200)
    role_title: str = Field("Developer & Researcher", max_length=200)
    organization: Optional[str] = None
    email: Optional[str] = None
    bio: Optional[str] = None


class HelpDeskUpdateRequest(BaseModel):
    status: str  # open | in_progress | resolved
    admin_response: Optional[str] = None


class ReviewVisibilityRequest(BaseModel):
    is_visible: bool


def _pdf_response(content: bytes, filename: str) -> Response:
    return Response(
        content=content,
        media_type="application/pdf",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


def _fmt_dt(dt) -> str:
    d = as_utc(dt)
    return d.strftime("%Y-%m-%d %H:%M UTC") if d else "-"


@router.get("/dashboard")
def admin_dashboard_metrics(
    admin: AdminAccount = Depends(get_current_admin),
    db: Session = Depends(get_db),
):
    now = utcnow()
    # Expire overdue subscriptions before counting
    overdue = db.query(Subscription).filter(Subscription.status == "active", Subscription.ends_at <= now).all()
    if overdue:
        for s in overdue:
            s.status = "expired"
        db.commit()

    total_users = db.query(func.count(User.id)).scalar() or 0
    ever_logged_in = db.query(func.count(User.id)).filter(User.ever_logged_in == True).scalar() or 0  # noqa: E712
    currently_active = db.query(func.count(func.distinct(UserLoginRecord.user_id))).filter(UserLoginRecord.is_active == True).scalar() or 0  # noqa: E712
    total_admin_logins = db.query(func.count(AdminLoginRecord.id)).scalar() or 0
    active_subs = db.query(func.count(Subscription.id)).filter(Subscription.status == "active").scalar() or 0
    expired_subs = db.query(func.count(Subscription.id)).filter(Subscription.status == "expired").scalar() or 0
    blocked_users = db.query(func.count(User.id)).filter(User.is_blocked == True).scalar() or 0  # noqa: E712
    total_subs = db.query(func.count(Subscription.id)).scalar() or 0
    pending_payments = db.query(func.count(PaymentRecord.id)).filter(PaymentRecord.verification_status == "pending").scalar() or 0
    help_desk_count = db.query(func.count(HelpDeskQuery.id)).scalar() or 0
    reviews_count = db.query(func.count(ReviewComment.id)).scalar() or 0
    sub_cfg = db.query(AppConfig).filter(AppConfig.key == "subscription_settings").first()

    return {
        "total_registered_users": total_users,
        "total_users_ever_logged_in": ever_logged_in,
        "currently_active_users": currently_active,
        "total_admin_login_count": total_admin_logins,
        "active_subscriptions": active_subs,
        "expired_subscriptions": expired_subs,
        "blocked_users": blocked_users,
        "total_subscription_records": total_subs,
        "pending_payments": pending_payments,
        "help_desk_queries": help_desk_count,
        "reviews_and_comments": reviews_count,
        "subscription_enabled": bool(sub_cfg.value_json.get("enabled", False)) if sub_cfg and isinstance(sub_cfg.value_json, dict) else False,
    }


@router.get("/users")
def list_users(
    search: Optional[str] = Query(None),
    page: int = Query(1, ge=1),
    page_size: int = Query(50, ge=1, le=200),
    admin: AdminAccount = Depends(get_current_admin),
    db: Session = Depends(get_db),
):
    q = db.query(User)
    if search:
        like = f"%{search.strip()}%"
        q = q.filter((User.full_name.ilike(like)) | (User.email.ilike(like)) | (User.institution.ilike(like)))
    total = q.count()
    users = q.order_by(User.created_at.desc()).offset((page - 1) * page_size).limit(page_size).all()
    items = []
    for u in users:
        active_sub, has_expired = refresh_user_subscriptions(db, u.id)
        last_rec = (
            db.query(UserLoginRecord)
            .filter(UserLoginRecord.user_id == u.id)
            .order_by(UserLoginRecord.time_in.desc())
            .first()
        )
        items.append(
            {
                "id": u.id,
                "full_name": u.full_name,
                "email": u.email,
                "phone": u.profile.phone if u.profile else None,
                "institution": u.institution,
                "department": u.profile.department if u.profile else None,
                "designation": u.profile.designation if u.profile else None,
                "is_email_verified": u.is_email_verified,
                "is_blocked": u.is_blocked,
                "blocked_reason": u.blocked_reason,
                "account_status": "blocked" if u.is_blocked else ("verified" if u.is_email_verified else "unverified"),
                "created_at": as_utc(u.created_at).isoformat(),
                "last_login_at": as_utc(u.last_login_at).isoformat() if u.last_login_at else None,
                "last_time_in": as_utc(last_rec.time_in).isoformat() if last_rec else None,
                "last_time_out": as_utc(last_rec.time_out).isoformat() if last_rec and last_rec.time_out else None,
                "subscription_status": active_sub.status if active_sub else ("expired" if has_expired else "none"),
                "subscription_plan": active_sub.plan_name if active_sub else None,
                "subscription_ends_at": as_utc(active_sub.ends_at).isoformat() if active_sub else None,
            }
        )
    return {"total": total, "page": page, "page_size": page_size, "items": items}


@router.post("/users/{user_id}/block")
def block_user(user_id: int, data: BlockUserRequest, admin: AdminAccount = Depends(require_admin_roles("operations_admin")), db: Session = Depends(get_db)):
    user = db.query(User).filter(User.id == user_id).first()
    if not user:
        raise HTTPException(status_code=404, detail="User not found.")
    user.is_blocked = True
    user.blocked_reason = data.reason or "Blocked by administrator."
    db.query(UserLoginRecord).filter(UserLoginRecord.user_id == user.id, UserLoginRecord.is_active == True).update({"is_active": False, "time_out": utcnow()})  # noqa: E712
    db.add(AuditLog(actor_type="admin", actor_id=admin.id, actor_email=admin.email, action="user_blocked", target=user.email, details={"reason": user.blocked_reason}))
    db.commit()
    return {"message": f"User {user.email} has been blocked."}


@router.post("/users/{user_id}/unblock")
def unblock_user(user_id: int, admin: AdminAccount = Depends(require_admin_roles("operations_admin")), db: Session = Depends(get_db)):
    user = db.query(User).filter(User.id == user_id).first()
    if not user:
        raise HTTPException(status_code=404, detail="User not found.")
    user.is_blocked = False
    user.blocked_reason = None
    db.add(AuditLog(actor_type="admin", actor_id=admin.id, actor_email=admin.email, action="user_unblocked", target=user.email))
    db.commit()
    return {"message": f"User {user.email} has been unblocked."}


class AdminGrantSubscriptionRequest(BaseModel):
    plan_id: int
    custom_days: Optional[int] = Field(None, ge=1, le=3650)
    extend_existing: bool = True
    notes: Optional[str] = Field(None, max_length=500)


class AdminRevokeSubscriptionRequest(BaseModel):
    reason: Optional[str] = Field(None, max_length=500)


@router.get("/users/{user_id}/details")
def get_user_full_details(
    user_id: int,
    admin: AdminAccount = Depends(get_current_admin),
    db: Session = Depends(get_db),
):
    user = db.query(User).filter(User.id == user_id).first()
    if not user:
        raise HTTPException(status_code=404, detail="User not found.")

    active_sub, has_expired = refresh_user_subscriptions(db, user.id)
    prof = user.profile

    logins = (
        db.query(UserLoginRecord)
        .filter(UserLoginRecord.user_id == user.id)
        .order_by(UserLoginRecord.time_in.desc())
        .limit(25)
        .all()
    )
    total_logins = db.query(func.count(UserLoginRecord.id)).filter(UserLoginRecord.user_id == user.id).scalar() or 0

    subs = (
        db.query(Subscription)
        .filter(Subscription.user_id == user.id)
        .order_by(Subscription.created_at.desc())
        .all()
    )
    payments = (
        db.query(PaymentRecord)
        .filter(PaymentRecord.user_id == user.id)
        .order_by(PaymentRecord.created_at.desc())
        .all()
    )
    tickets = (
        db.query(HelpDeskQuery)
        .filter((HelpDeskQuery.user_id == user.id) | (HelpDeskQuery.email == user.email))
        .order_by(HelpDeskQuery.created_at.desc())
        .limit(20)
        .all()
    )
    reviews = (
        db.query(ReviewComment)
        .filter((ReviewComment.user_id == user.id) | (ReviewComment.email == user.email))
        .order_by(ReviewComment.created_at.desc())
        .limit(20)
        .all()
    )
    docs_count = db.query(func.count(ResearchDocument.id)).filter(ResearchDocument.user_id == user.id).scalar() or 0
    analyses_count = db.query(func.count(ScientificAnalysisRecord.id)).filter(ScientificAnalysisRecord.user_id == user.id).scalar() or 0
    refs_count = db.query(func.count(ReferenceItem.id)).filter(ReferenceItem.user_id == user.id).scalar() or 0

    return {
        "user": {
            "id": user.id,
            "full_name": user.full_name,
            "email": user.email,
            "pending_email": user.pending_email,
            "institution": user.institution,
            "is_email_verified": user.is_email_verified,
            "is_blocked": user.is_blocked,
            "blocked_reason": user.blocked_reason,
            "account_status": "blocked" if user.is_blocked else ("verified" if user.is_email_verified else "unverified"),
            "created_at": as_utc(user.created_at).isoformat() if user.created_at else None,
            "updated_at": as_utc(user.updated_at).isoformat() if user.updated_at else None,
            "last_login_at": as_utc(user.last_login_at).isoformat() if user.last_login_at else None,
            "profile": {
                "phone": prof.phone if prof else None,
                "department": prof.department if prof else None,
                "designation": prof.designation if prof else None,
                "bio": prof.bio if prof else None,
                "updated_at": as_utc(prof.updated_at).isoformat() if prof and prof.updated_at else None,
            },
        },
        "stats": {
            "total_logins": total_logins,
            "saved_documents": docs_count,
            "scientific_analyses": analyses_count,
            "references_saved": refs_count,
            "help_desk_tickets": len(tickets),
            "reviews_count": len(reviews),
        },
        "subscription_summary": {
            "status": active_sub.status if active_sub else ("expired" if has_expired else "none"),
            "plan_name": active_sub.plan_name if active_sub else None,
            "ends_at": as_utc(active_sub.ends_at).isoformat() if active_sub else None,
            "payment_status": active_sub.payment_status if active_sub else None,
        },
        "subscriptions": [
            {
                "id": s.id,
                "plan_name": s.plan_name,
                "plan_code": s.plan_code,
                "amount_inr": s.amount_inr,
                "formatted_inr": f"₹{s.amount_inr:,.2f}",
                "starts_at": as_utc(s.starts_at).isoformat(),
                "ends_at": as_utc(s.ends_at).isoformat(),
                "status": s.status,
                "payment_status": s.payment_status,
                "created_at": as_utc(s.created_at).isoformat(),
            }
            for s in subs
        ],
        "payments": [
            {
                "id": p.id,
                "plan_name": p.plan_name,
                "amount_inr": p.amount_inr,
                "formatted_inr": f"₹{p.amount_inr:,.2f}",
                "transaction_reference": p.transaction_reference,
                "payment_method_used": p.payment_method_used,
                "verification_status": p.verification_status,
                "admin_remarks": p.admin_remarks,
                "created_at": as_utc(p.created_at).isoformat(),
            }
            for p in payments
        ],
        "login_records": [
            {
                "id": l.id,
                "login_date": l.login_date,
                "time_in": as_utc(l.time_in).isoformat(),
                "time_out": as_utc(l.time_out).isoformat() if l.time_out else None,
                "ip_address": l.ip_address,
                "is_active": l.is_active,
            }
            for l in logins
        ],
        "help_desk_queries": [
            {
                "id": q.id,
                "subject": q.subject,
                "query_category": q.query_category,
                "status": q.status,
                "message": q.message,
                "created_at": as_utc(q.created_at).isoformat(),
            }
            for q in tickets
        ],
        "reviews": [
            {
                "id": r.id,
                "rating": r.rating,
                "review_title": r.review_title,
                "comment": r.comment,
                "feedback_type": r.feedback_type,
                "created_at": as_utc(r.created_at).isoformat(),
            }
            for r in reviews
        ],
    }


@router.post("/users/{user_id}/grant-subscription", status_code=201)
def admin_grant_subscription(
    user_id: int,
    data: AdminGrantSubscriptionRequest,
    admin: AdminAccount = Depends(require_admin_roles("operations_admin", "finance_admin")),
    db: Session = Depends(get_db),
):
    user = db.query(User).filter(User.id == user_id).first()
    if not user:
        raise HTTPException(status_code=404, detail="User not found.")
    plan = db.query(SubscriptionPlan).filter(SubscriptionPlan.id == data.plan_id).first()
    if not plan:
        raise HTTPException(status_code=404, detail="Selected subscription plan not found.")

    active_sub, _ = refresh_user_subscriptions(db, user.id)
    now = utcnow()
    duration_hours = (data.custom_days * 24) if data.custom_days else plan.duration_hours
    if data.extend_existing and active_sub and as_utc(active_sub.ends_at) > now:
        starts_at = as_utc(active_sub.ends_at)
    else:
        starts_at = now
    ends_at = starts_at + timedelta(hours=duration_hours)

    sub = Subscription(
        user_id=user.id,
        plan_id=plan.id,
        plan_code=plan.code,
        plan_name=plan.name if not data.custom_days else f"{plan.name} ({data.custom_days}d Admin Grant)",
        amount_inr=0.0,
        starts_at=starts_at,
        ends_at=ends_at,
        status="active",
        payment_status="admin_granted",
    )
    db.add(sub)
    db.flush()
    db.add(
        AuditLog(
            actor_type="admin",
            actor_id=admin.id,
            actor_email=admin.email,
            action="subscription_granted_by_admin",
            target=user.email,
            details={
                "subscription_id": sub.id,
                "plan_code": plan.code,
                "duration_hours": duration_hours,
                "extended": bool(data.extend_existing and active_sub),
                "notes": data.notes,
            },
        )
    )
    db.commit()
    return {
        "message": f"Granted {sub.plan_name} to {user.full_name} until {ends_at.strftime('%Y-%m-%d %H:%M UTC')}.",
        "subscription": {
            "id": sub.id,
            "plan_name": sub.plan_name,
            "starts_at": starts_at.isoformat(),
            "ends_at": ends_at.isoformat(),
            "status": sub.status,
            "payment_status": sub.payment_status,
        },
    }


@router.post("/users/{user_id}/revoke-subscription")
def admin_revoke_subscription(
    user_id: int,
    data: AdminRevokeSubscriptionRequest,
    admin: AdminAccount = Depends(require_admin_roles("operations_admin", "finance_admin")),
    db: Session = Depends(get_db),
):
    user = db.query(User).filter(User.id == user_id).first()
    if not user:
        raise HTTPException(status_code=404, detail="User not found.")

    active_rows = (
        db.query(Subscription)
        .filter(Subscription.user_id == user.id, Subscription.status == "active")
        .all()
    )
    if not active_rows:
        raise HTTPException(status_code=400, detail="User has no active subscription to revoke.")

    now = utcnow()
    for s in active_rows:
        s.status = "cancelled"
        s.ends_at = now
    db.add(
        AuditLog(
            actor_type="admin",
            actor_id=admin.id,
            actor_email=admin.email,
            action="subscription_revoked_by_admin",
            target=user.email,
            details={"count": len(active_rows), "reason": data.reason},
        )
    )
    db.commit()
    return {"message": f"Revoked {len(active_rows)} active subscription(s) for {user.email}."}


@router.get("/login-records")
def get_user_login_records(
    search: Optional[str] = Query(None),
    limit: int = Query(200, ge=1, le=1000),
    admin: AdminAccount = Depends(get_current_admin),
    db: Session = Depends(get_db),
):
    q = db.query(UserLoginRecord)
    if search:
        like = f"%{search.strip()}%"
        q = q.filter((UserLoginRecord.user_name.ilike(like)) | (UserLoginRecord.email.ilike(like)))
    rows = q.order_by(UserLoginRecord.time_in.desc()).limit(limit).all()
    return [
        {
            "id": r.id,
            "user_id": r.user_id,
            "user_name": r.user_name,
            "email": r.email,
            "institution": r.institution,
            "login_date": r.login_date,
            "time_in": as_utc(r.time_in).isoformat(),
            "time_out": as_utc(r.time_out).isoformat() if r.time_out else None,
            "is_active": r.is_active,
        }
        for r in rows
    ]


@router.get("/login-records/pdf")
def export_user_login_records_pdf(
    admin: AdminAccount = Depends(get_current_admin),
    db: Session = Depends(get_db),
):
    rows = db.query(UserLoginRecord).order_by(UserLoginRecord.time_in.desc()).limit(500).all()
    pdf = build_table_pdf(
        title="User Login Records",
        subtitle=f"Total exported records: {len(rows)}",
        headers=["User Name", "Email ID", "Institution", "Login Date", "Time In", "Time Out"],
        rows=[[r.user_name, r.email, r.institution, r.login_date, _fmt_dt(r.time_in), _fmt_dt(r.time_out)] for r in rows],
    )
    return _pdf_response(pdf, "science-xpert-user-login-records.pdf")


@router.get("/admin-login-records")
def get_admin_login_records(
    admin: AdminAccount = Depends(get_current_admin),
    db: Session = Depends(get_db),
):
    rows = db.query(AdminLoginRecord).order_by(AdminLoginRecord.time_in.desc()).limit(300).all()
    return {
        "total_admin_login_count": db.query(func.count(AdminLoginRecord.id)).scalar() or 0,
        "records": [
            {
                "id": r.id,
                "admin_name": r.admin_name,
                "admin_email": r.admin_email,
                "login_date": r.login_date,
                "time_in": as_utc(r.time_in).isoformat(),
                "time_out": as_utc(r.time_out).isoformat() if r.time_out else None,
                "is_active": r.is_active,
            }
            for r in rows
        ],
    }


@router.get("/admin-login-records/pdf")
def export_admin_login_records_pdf(
    admin: AdminAccount = Depends(get_current_admin),
    db: Session = Depends(get_db),
):
    rows = db.query(AdminLoginRecord).order_by(AdminLoginRecord.time_in.desc()).limit(500).all()
    pdf = build_table_pdf(
        title="Admin Login Records",
        subtitle=f"Total admin login count: {db.query(func.count(AdminLoginRecord.id)).scalar() or 0}",
        headers=["Admin Name", "Admin Email", "Login Date", "Time In", "Time Out"],
        rows=[[r.admin_name, r.admin_email, r.login_date, _fmt_dt(r.time_in), _fmt_dt(r.time_out)] for r in rows],
    )
    return _pdf_response(pdf, "science-xpert-admin-login-records.pdf")


# ===== Feature Management =====
@router.post("/features", status_code=201)
def add_feature(data: FeatureCreateRequest, admin: AdminAccount = Depends(get_current_admin), db: Session = Depends(get_db)):
    if db.query(Feature).filter(Feature.slug == data.slug.strip().lower()).first():
        raise HTTPException(status_code=409, detail="Feature slug already exists.")
    max_order = db.query(func.max(Feature.display_order)).scalar() or 15
    feat = Feature(
        slug=data.slug.strip().lower(),
        name=data.name.strip(),
        display_order=max_order + 1,
        route=data.route.strip(),
        icon=data.icon.strip(),
        is_enabled=True,
        is_core=False,
        is_protected=data.is_protected,
        category=data.category.strip(),
    )
    db.add(feat)
    db.flush()
    db.add(
        FeatureBriefing(
            feature_id=feat.id,
            what_it_does=data.what_it_does,
            scientific_purpose=data.scientific_purpose,
            input_requirements=data.input_requirements,
            output_description=data.output_description,
            research_use_case=data.research_use_case,
        )
    )
    db.add(AuditLog(actor_type="admin", actor_id=admin.id, actor_email=admin.email, action="feature_added", target=feat.slug))
    db.commit()
    return {"id": feat.id, "message": "Feature added successfully."}


@router.put("/features/{feature_id}")
def update_feature(feature_id: int, data: FeatureUpdateRequest, admin: AdminAccount = Depends(get_current_admin), db: Session = Depends(get_db)):
    feat = db.query(Feature).filter(Feature.id == feature_id).first()
    if not feat:
        raise HTTPException(status_code=404, detail="Feature not found.")
    if data.is_enabled is not None:
        feat.is_enabled = data.is_enabled
    if data.is_protected is not None:
        feat.is_protected = data.is_protected
    if data.daily_limit is not None:
        feat.daily_limit = None if data.daily_limit == 0 else int(data.daily_limit)
    if not feat.briefing:
        feat.briefing = FeatureBriefing(feature_id=feat.id)
        db.add(feat.briefing)
    for field in ("what_it_does", "scientific_purpose", "input_requirements", "output_description", "research_use_case"):
        val = getattr(data, field)
        if val is not None:
            setattr(feat.briefing, field, val)
    db.add(AuditLog(
        actor_type="admin",
        actor_id=admin.id,
        actor_email=admin.email,
        action="feature_updated",
        target=feat.slug,
        details={"is_enabled": feat.is_enabled, "is_protected": feat.is_protected, "daily_limit": feat.daily_limit},
    ))
    db.commit()
    return {
        "message": "Feature updated successfully.",
        "is_enabled": feat.is_enabled,
        "is_protected": feat.is_protected,
        "daily_limit": feat.daily_limit,
    }


@router.get("/usage/daily-summary")
def daily_usage_summary(admin: AdminAccount = Depends(get_current_admin), db: Session = Depends(get_db)):
    today = utcnow().strftime("%Y-%m-%d")
    rows = (
        db.query(FeatureUsageDaily.feature_slug, func.sum(FeatureUsageDaily.usage_count))
        .filter(FeatureUsageDaily.usage_date == today)
        .group_by(FeatureUsageDaily.feature_slug)
        .all()
    )
    by_slug = {slug: int(total or 0) for slug, total in rows}
    return {"date": today, "by_slug": by_slug}


@router.delete("/features/{feature_id}")
def remove_feature(feature_id: int, admin: AdminAccount = Depends(get_current_admin), db: Session = Depends(get_db)):
    feat = db.query(Feature).filter(Feature.id == feature_id).first()
    if not feat:
        raise HTTPException(status_code=404, detail="Feature not found.")
    if feat.is_core:
        raise HTTPException(status_code=400, detail="Core specified features cannot be deleted; disable them instead to preserve scientific modules.")
    db.delete(feat)
    db.commit()
    return {"message": "Custom feature removed."}


# ===== Software Messages & Theme =====
@router.get("/messages")
def list_all_messages(admin: AdminAccount = Depends(get_current_admin), db: Session = Depends(get_db)):
    rows = db.query(SoftwareMessage).order_by(SoftwareMessage.created_at.desc()).all()
    return [
        {"id": m.id, "title": m.title, "content": m.content, "message_type": m.message_type, "is_active": m.is_active, "created_at": as_utc(m.created_at).isoformat()}
        for m in rows
    ]


@router.post("/messages", status_code=201)
def create_message(data: MessageCreateRequest, admin: AdminAccount = Depends(get_current_admin), db: Session = Depends(get_db)):
    m = SoftwareMessage(title=data.title.strip(), content=data.content.strip(), message_type=data.message_type.strip(), is_active=data.is_active)
    db.add(m)
    db.commit()
    return {"id": m.id, "message": "Message created."}


@router.put("/messages/{msg_id}")
def update_message(msg_id: int, data: MessageCreateRequest, admin: AdminAccount = Depends(get_current_admin), db: Session = Depends(get_db)):
    m = db.query(SoftwareMessage).filter(SoftwareMessage.id == msg_id).first()
    if not m:
        raise HTTPException(status_code=404, detail="Message not found.")
    m.title = data.title.strip()
    m.content = data.content.strip()
    m.message_type = data.message_type.strip()
    m.is_active = data.is_active
    db.commit()
    return {"message": "Message updated."}


@router.delete("/messages/{msg_id}")
def delete_message(msg_id: int, admin: AdminAccount = Depends(get_current_admin), db: Session = Depends(get_db)):
    m = db.query(SoftwareMessage).filter(SoftwareMessage.id == msg_id).first()
    if not m:
        raise HTTPException(status_code=404, detail="Message not found.")
    db.delete(m)
    db.commit()
    return {"message": "Message deleted."}


@router.put("/theme")
def update_theme(data: ThemeUpdateRequest, admin: AdminAccount = Depends(get_current_admin), db: Session = Depends(get_db)):
    cfg = db.query(AppConfig).filter(AppConfig.key == "theme_settings").first()
    if not cfg:
        cfg = AppConfig(key="theme_settings", value_json={}, description="Global theme configuration")
        db.add(cfg)
    cfg.value_json = data.model_dump()
    db.commit()
    return {"message": "Theme configuration updated.", "theme": cfg.value_json}


# ===== Subscriptions Management =====
@router.put("/subscriptions/toggle")
def toggle_subscriptions(data: SubscriptionToggleRequest, admin: AdminAccount = Depends(require_admin_roles("finance_admin")), db: Session = Depends(get_db)):
    cfg = db.query(AppConfig).filter(AppConfig.key == "subscription_settings").first()
    if not cfg:
        cfg = AppConfig(key="subscription_settings", value_json={})
        db.add(cfg)
    val = dict(cfg.value_json or {})
    val["enabled"] = data.enabled
    if data.message is not None:
        val["message"] = data.message
    cfg.value_json = val
    db.add(AuditLog(actor_type="admin", actor_id=admin.id, actor_email=admin.email, action="subscription_toggle", details={"enabled": data.enabled}))
    db.commit()
    return {"message": f"Subscription enforcement turned {'ON' if data.enabled else 'OFF'}.", "enabled": data.enabled}


@router.get("/subscriptions/plans")
def admin_list_plans(admin: AdminAccount = Depends(get_current_admin), db: Session = Depends(get_db)):
    plans = db.query(SubscriptionPlan).order_by(SubscriptionPlan.display_order.asc()).all()
    return [
        {"id": p.id, "code": p.code, "name": p.name, "duration_hours": p.duration_hours, "amount_inr": p.amount_inr, "formatted_inr": f"₹{p.amount_inr:,.2f}", "description": p.description, "is_active": p.is_active}
        for p in plans
    ]


@router.put("/subscriptions/plans/{plan_id}")
def update_plan_price(plan_id: int, data: PlanUpdateRequest, admin: AdminAccount = Depends(require_admin_roles("finance_admin")), db: Session = Depends(get_db)):
    p = db.query(SubscriptionPlan).filter(SubscriptionPlan.id == plan_id).first()
    if not p:
        raise HTTPException(status_code=404, detail="Plan not found.")
    p.amount_inr = round(float(data.amount_inr), 2)
    if data.description is not None:
        p.description = data.description
    if data.is_active is not None:
        p.is_active = data.is_active
    db.add(AuditLog(actor_type="admin", actor_id=admin.id, actor_email=admin.email, action="plan_price_updated", target=p.code, details={"amount_inr": p.amount_inr}))
    db.commit()
    return {"message": f"Updated {p.name} to ₹{p.amount_inr:,.2f}."}


@router.get("/subscriptions/records")
def list_subscription_records(
    status_filter: Optional[str] = Query(None, alias="status"),
    search: Optional[str] = Query(None),
    admin: AdminAccount = Depends(get_current_admin),
    db: Session = Depends(get_db),
):
    now = utcnow()
    for s in db.query(Subscription).filter(Subscription.status == "active", Subscription.ends_at <= now).all():
        s.status = "expired"
    db.commit()

    q = db.query(Subscription, User).join(User, Subscription.user_id == User.id)
    if status_filter in {"active", "expired", "cancelled"}:
        q = q.filter(Subscription.status == status_filter)
    if search:
        like = f"%{search.strip()}%"
        q = q.filter((User.full_name.ilike(like)) | (User.email.ilike(like)) | (Subscription.plan_name.ilike(like)))
    rows = q.order_by(Subscription.created_at.desc()).limit(500).all()
    return [
        {
            "id": s.id,
            "user_id": u.id,
            "user_name": u.full_name,
            "user_email": u.email,
            "plan_name": s.plan_name,
            "amount_inr": s.amount_inr,
            "formatted_inr": f"₹{s.amount_inr:,.2f}",
            "starts_at": as_utc(s.starts_at).isoformat(),
            "ends_at": as_utc(s.ends_at).isoformat(),
            "status": s.status,
            "payment_status": s.payment_status,
        }
        for s, u in rows
    ]


@router.get("/subscriptions/records/pdf")
def export_subscription_records_pdf(
    admin: AdminAccount = Depends(get_current_admin),
    db: Session = Depends(get_db),
):
    rows = db.query(Subscription, User).join(User, Subscription.user_id == User.id).order_by(Subscription.created_at.desc()).limit(500).all()
    pdf = build_table_pdf(
        title="Subscription Records",
        subtitle=f"Total exported records: {len(rows)}",
        headers=["User Name", "Email", "Plan", "Amount (INR)", "Starts At", "Ends At", "Status", "Payment Status"],
        rows=[
            [u.full_name, u.email, s.plan_name, f"INR {s.amount_inr:,.2f}", _fmt_dt(s.starts_at), _fmt_dt(s.ends_at), s.status, s.payment_status]
            for s, u in rows
        ],
    )
    return _pdf_response(pdf, "science-xpert-subscription-records.pdf")


# ===== Payment Methods & Verification =====
@router.get("/payment-methods")
def list_payment_methods(admin: AdminAccount = Depends(get_current_admin), db: Session = Depends(get_db)):
    rows = db.query(PaymentMethod).order_by(PaymentMethod.is_active.desc(), PaymentMethod.updated_at.desc()).all()
    return [
        {
            "id": pm.id,
            "method_type": pm.method_type,
            "label": pm.label,
            "upi_id": pm.upi_id,
            "upi_number": pm.upi_number,
            "account_holder": pm.account_holder,
            "bank_name": pm.bank_name,
            "account_number": pm.account_number,
            "ifsc_code": pm.ifsc_code,
            "image_url": f"/api/v1/public/payment-qr/{pm.image_filename}" if pm.image_filename else None,
            "notes": pm.notes,
            "is_active": pm.is_active,
        }
        for pm in rows
    ]


@router.post("/payment-methods", status_code=201)
def create_payment_method(data: PaymentMethodCreateRequest, admin: AdminAccount = Depends(get_current_admin), db: Session = Depends(get_db)):
    if data.activate_now:
        # Prompt section 11.1: deactivate all previous payment methods
        db.query(PaymentMethod).update({"is_active": False})
    pm = PaymentMethod(
        method_type=data.method_type,
        label=data.label,
        upi_id=data.upi_id,
        upi_number=data.upi_number,
        account_holder=data.account_holder,
        bank_name=data.bank_name,
        account_number=data.account_number,
        ifsc_code=data.ifsc_code,
        notes=data.notes,
        is_active=data.activate_now,
    )
    db.add(pm)
    db.flush()
    db.add(AuditLog(actor_type="admin", actor_id=admin.id, actor_email=admin.email, action="payment_method_created", target=f"pm:{pm.id}"))
    db.commit()
    return {"id": pm.id, "message": "Payment method saved."}


@router.post("/payment-methods/{pm_id}/upload-image")
async def upload_payment_qr(
    pm_id: int,
    file: UploadFile = File(...),
    admin: AdminAccount = Depends(get_current_admin),
    db: Session = Depends(get_db),
):
    pm = db.query(PaymentMethod).filter(PaymentMethod.id == pm_id).first()
    if not pm:
        raise HTTPException(status_code=404, detail="Payment method not found.")
    ext = Path(file.filename or "").suffix.lower()
    if ext not in {".png", ".jpg", ".jpeg", ".webp"}:
        raise HTTPException(status_code=400, detail="Only PNG, JPG, JPEG, or WEBP QR/barcode images are allowed.")
    content = await file.read()
    if len(content) > 5 * 1024 * 1024:
        raise HTTPException(status_code=400, detail="Image file must be under 5 MB.")
    filename = f"qr_{pm_id}_{secrets.token_hex(6)}{ext}"
    out_path = ensure_upload_dir() / "qr" / filename
    out_path.write_bytes(content)  # Preserves original uploaded QR unmodified
    pm.image_filename = filename
    db.commit()
    return {"message": "Original QR/barcode image uploaded successfully.", "image_url": f"/api/v1/public/payment-qr/{filename}"}


@router.post("/payment-methods/{pm_id}/activate")
def activate_payment_method(pm_id: int, admin: AdminAccount = Depends(get_current_admin), db: Session = Depends(get_db)):
    pm = db.query(PaymentMethod).filter(PaymentMethod.id == pm_id).first()
    if not pm:
        raise HTTPException(status_code=404, detail="Payment method not found.")
    db.query(PaymentMethod).update({"is_active": False})
    pm.is_active = True
    db.commit()
    return {"message": f"'{pm.label}' is now the sole active payment method."}


@router.get("/payments")
def list_payment_submissions(
    status_filter: Optional[str] = Query(None, alias="status"),
    admin: AdminAccount = Depends(get_current_admin),
    db: Session = Depends(get_db),
):
    q = db.query(PaymentRecord, User).join(User, PaymentRecord.user_id == User.id)
    if status_filter in {"pending", "approved", "rejected"}:
        q = q.filter(PaymentRecord.verification_status == status_filter)
    rows = q.order_by(PaymentRecord.created_at.desc()).limit(300).all()
    return [
        {
            "id": r.id,
            "user_id": u.id,
            "user_name": u.full_name,
            "user_email": u.email,
            "plan_name": r.plan_name,
            "amount_inr": r.amount_inr,
            "formatted_inr": f"₹{r.amount_inr:,.2f}",
            "payment_method_used": r.payment_method_used,
            "transaction_reference": r.transaction_reference,
            "payer_name": r.payer_name,
            "payer_upi": r.payer_upi,
            "notes": r.notes,
            "verification_status": r.verification_status,
            "admin_remarks": r.admin_remarks,
            "created_at": as_utc(r.created_at).isoformat(),
            "verified_at": as_utc(r.verified_at).isoformat() if r.verified_at else None,
        }
        for r, u in rows
    ]


@router.post("/payments/{payment_id}/review")
def review_payment(
    payment_id: int,
    data: PaymentReviewRequest,
    admin: AdminAccount = Depends(require_admin_roles("finance_admin")),
    db: Session = Depends(get_db),
):
    rec = db.query(PaymentRecord).filter(PaymentRecord.id == payment_id).first()
    if not rec:
        raise HTTPException(status_code=404, detail="Payment record not found.")
    if rec.verification_status != "pending":
        raise HTTPException(status_code=400, detail=f"Payment has already been {rec.verification_status}.")
    action = data.action.lower().strip()
    if action not in {"approve", "reject"}:
        raise HTTPException(status_code=400, detail="Action must be 'approve' or 'reject'.")

    now = utcnow()
    rec.admin_remarks = data.admin_remarks
    rec.verified_by_admin_id = admin.id
    rec.verified_at = now

    if action == "approve":
        plan = db.query(SubscriptionPlan).filter(SubscriptionPlan.id == rec.plan_id).first()
        if not plan:
            raise HTTPException(status_code=404, detail="Associated subscription plan not found.")
        rec.verification_status = "approved"
        ends_at = now + timedelta(hours=plan.duration_hours)
        sub = Subscription(
            user_id=rec.user_id,
            plan_id=plan.id,
            plan_code=plan.code,
            plan_name=plan.name,
            amount_inr=rec.amount_inr,
            starts_at=now,
            ends_at=ends_at,
            status="active",
            payment_status="manual_approved",
            payment_id=rec.id,
        )
        db.add(sub)
        db.add(AuditLog(actor_type="admin", actor_id=admin.id, actor_email=admin.email, action="payment_approved", target=f"payment:{rec.id}", details={"user_id": rec.user_id, "ends_at": ends_at.isoformat()}))
        db.commit()
        return {"message": "Payment approved and subscription activated.", "subscription_ends_at": ends_at.isoformat()}
    else:
        rec.verification_status = "rejected"
        db.add(AuditLog(actor_type="admin", actor_id=admin.id, actor_email=admin.email, action="payment_rejected", target=f"payment:{rec.id}"))
        db.commit()
        return {"message": "Payment rejected. Subscription was NOT activated."}


# ===== Developers Management (Full Add / Edit / Photo / Delete) =====
@router.post("/developers", status_code=201)
def create_developer(data: DeveloperUpdateRequest, admin: AdminAccount = Depends(get_current_admin), db: Session = Depends(get_db)):
    max_order = db.query(func.max(DeveloperProfile.display_order)).scalar() or 0
    dev = DeveloperProfile(
        name=data.name.strip(),
        software_developed=data.software_developed.strip(),
        role_title=data.role_title.strip(),
        organization=data.organization,
        email=data.email,
        bio=data.bio,
        display_order=max_order + 1,
    )
    db.add(dev)
    db.commit()
    db.refresh(dev)
    return {"id": dev.id, "message": "Developer profile added."}


@router.put("/developers/{dev_id}")
def update_developer(dev_id: int, data: DeveloperUpdateRequest, admin: AdminAccount = Depends(get_current_admin), db: Session = Depends(get_db)):
    dev = db.query(DeveloperProfile).filter(DeveloperProfile.id == dev_id).first()
    if not dev:
        raise HTTPException(status_code=404, detail="Developer profile not found.")
    dev.name = data.name.strip()
    dev.software_developed = data.software_developed.strip()
    dev.role_title = data.role_title.strip()
    dev.organization = data.organization
    dev.email = data.email
    dev.bio = data.bio
    db.commit()
    return {"message": "Developer profile updated."}


@router.delete("/developers/{dev_id}")
def delete_developer(dev_id: int, admin: AdminAccount = Depends(get_current_admin), db: Session = Depends(get_db)):
    dev = db.query(DeveloperProfile).filter(DeveloperProfile.id == dev_id).first()
    if not dev:
        raise HTTPException(status_code=404, detail="Developer profile not found.")
    db.delete(dev)
    db.commit()
    return {"message": "Developer profile removed."}


@router.post("/developers/{dev_id}/photo")
async def upload_developer_photo(
    dev_id: int,
    file: UploadFile = File(...),
    admin: AdminAccount = Depends(get_current_admin),
    db: Session = Depends(get_db),
):
    dev = db.query(DeveloperProfile).filter(DeveloperProfile.id == dev_id).first()
    if not dev:
        raise HTTPException(status_code=404, detail="Developer profile not found.")
    ext = Path(file.filename or "").suffix.lower()
    if ext not in {".png", ".jpg", ".jpeg", ".webp"}:
        raise HTTPException(status_code=400, detail="Only PNG, JPG, JPEG, or WEBP images are allowed.")
    content = await file.read()
    if len(content) > 5 * 1024 * 1024:
        raise HTTPException(status_code=400, detail="Photo must be under 5 MB.")
    filename = f"dev_{dev_id}_{secrets.token_hex(6)}{ext}"
    (ensure_upload_dir() / "developers" / filename).write_bytes(content)
    dev.photo_filename = filename
    db.commit()
    return {"message": "Developer photograph uploaded.", "photo_url": f"/api/v1/public/developers/photo/{filename}"}


# ===== Help Desk & Reviews Management =====
@router.get("/help-desk")
def list_help_desk_admin(admin: AdminAccount = Depends(get_current_admin), db: Session = Depends(get_db)):
    rows = db.query(HelpDeskQuery).order_by(HelpDeskQuery.created_at.desc()).all()
    return [
        {
            "id": r.id,
            "name": r.name,
            "email": r.email,
            "subject": r.subject,
            "query_category": r.query_category,
            "message": r.message,
            "status": r.status,
            "admin_response": r.admin_response,
            "email_notification_sent": r.email_notification_sent,
            "email_notification_note": r.email_notification_note,
            "created_at": as_utc(r.created_at).isoformat(),
        }
        for r in rows
    ]


@router.put("/help-desk/{query_id}")
def update_help_desk_admin(query_id: int, data: HelpDeskUpdateRequest, admin: AdminAccount = Depends(get_current_admin), db: Session = Depends(get_db)):
    q = db.query(HelpDeskQuery).filter(HelpDeskQuery.id == query_id).first()
    if not q:
        raise HTTPException(status_code=404, detail="Help Desk query not found.")
    if data.status not in {"open", "in_progress", "resolved"}:
        raise HTTPException(status_code=400, detail="Invalid status.")
    q.status = data.status
    if data.admin_response is not None:
        q.admin_response = data.admin_response
    db.commit()
    return {"message": "Query updated."}


@router.get("/reviews")
def list_reviews_admin(admin: AdminAccount = Depends(get_current_admin), db: Session = Depends(get_db)):
    rows = db.query(ReviewComment).order_by(ReviewComment.created_at.desc()).all()
    return [
        {
            "id": r.id,
            "name": r.name,
            "email": r.email,
            "rating": r.rating,
            "review_title": r.review_title,
            "comment": r.comment,
            "feedback_type": r.feedback_type,
            "is_visible": r.is_visible,
            "email_notification_sent": r.email_notification_sent,
            "email_notification_note": r.email_notification_note,
            "created_at": as_utc(r.created_at).isoformat(),
        }
        for r in rows
    ]


@router.put("/reviews/{review_id}")
def toggle_review_visibility(review_id: int, data: ReviewVisibilityRequest, admin: AdminAccount = Depends(get_current_admin), db: Session = Depends(get_db)):
    r = db.query(ReviewComment).filter(ReviewComment.id == review_id).first()
    if not r:
        raise HTTPException(status_code=404, detail="Review not found.")
    r.is_visible = data.is_visible
    db.commit()
    return {"message": "Review visibility updated."}


@router.delete("/reviews/{review_id}")
def delete_review(review_id: int, admin: AdminAccount = Depends(get_current_admin), db: Session = Depends(get_db)):
    r = db.query(ReviewComment).filter(ReviewComment.id == review_id).first()
    if not r:
        raise HTTPException(status_code=404, detail="Review not found.")
    db.delete(r)
    db.commit()
    return {"message": "Review deleted."}


# ===== Admin Account Profile & Password Management =====
class AdminProfileUpdateRequest(BaseModel):
    full_name: str = Field(..., min_length=2, max_length=200)
    email: str = Field(..., min_length=5, max_length=255)
    current_password: str = Field(..., min_length=1, max_length=128)


class AdminPasswordChangeRequest(BaseModel):
    current_password: str = Field(..., min_length=1, max_length=128)
    new_password: str = Field(..., min_length=8, max_length=128)
    confirm_password: str = Field(..., min_length=8, max_length=128)


@router.get("/profile")
def get_admin_profile(admin: AdminAccount = Depends(get_current_admin), db: Session = Depends(get_db)):
    total_logins = db.query(func.count(AdminLoginRecord.id)).filter(AdminLoginRecord.admin_id == admin.id).scalar() or 0
    return {
        "id": admin.id,
        "full_name": admin.full_name,
        "email": admin.email,
        "is_active": admin.is_active,
        "role": "admin",
        "admin_role": admin.admin_role or "super_admin",
        "created_at": as_utc(admin.created_at).isoformat() if admin.created_at else None,
        "last_login_at": as_utc(admin.last_login_at).isoformat() if admin.last_login_at else None,
        "total_logins": total_logins,
    }


@router.put("/profile")
def update_admin_profile(
    data: AdminProfileUpdateRequest,
    admin: AdminAccount = Depends(get_current_admin),
    db: Session = Depends(get_db),
):
    if not verify_password(data.current_password, admin.password_hash):
        raise HTTPException(status_code=400, detail="Current password is incorrect.")
    new_email = data.email.strip().lower()
    if "@" not in new_email or "." not in new_email.split("@")[-1]:
        raise HTTPException(status_code=400, detail="Enter a valid administrator email address.")
    if new_email != admin.email:
        clash = db.query(AdminAccount).filter(AdminAccount.email == new_email, AdminAccount.id != admin.id).first()
        if clash:
            raise HTTPException(status_code=409, detail="Another admin account already uses that email.")

    old_email = admin.email
    admin.full_name = data.full_name.strip()
    admin.email = new_email
    db.add(
        AuditLog(
            actor_type="admin",
            actor_id=admin.id,
            actor_email=admin.email,
            action="admin_profile_updated",
            target=f"admin:{admin.id}",
            details={"old_email": old_email, "new_email": new_email, "full_name": admin.full_name},
        )
    )
    db.commit()
    db.refresh(admin)
    return {
        "message": "Administrator profile updated successfully.",
        "admin": {
            "id": admin.id,
            "full_name": admin.full_name,
            "email": admin.email,
            "role": "admin",
            "admin_role": admin.admin_role or "super_admin",
        },
    }


@router.post("/change-password")
def change_admin_password(
    data: AdminPasswordChangeRequest,
    admin: AdminAccount = Depends(get_current_admin),
    db: Session = Depends(get_db),
):
    if not verify_password(data.current_password, admin.password_hash):
        raise HTTPException(status_code=400, detail="Current password is incorrect.")
    if data.new_password != data.confirm_password:
        raise HTTPException(status_code=400, detail="New password and confirm password do not match.")
    if data.new_password == data.current_password:
        raise HTTPException(status_code=400, detail="New password must be different from your current password.")
    pw_err = validate_password_strength(data.new_password)
    if pw_err:
        raise HTTPException(status_code=400, detail=pw_err)
    admin.password_hash = hash_password(data.new_password)
    db.add(
        AuditLog(
            actor_type="admin",
            actor_id=admin.id,
            actor_email=admin.email,
            action="admin_password_changed",
            target=f"admin:{admin.id}",
        )
    )
    db.commit()
    return {"message": "Administrator password updated successfully."}


# ===== SEO Management =====
class SeoUpdateRequest(BaseModel):
    site_title: str = Field(..., min_length=3, max_length=120)
    title_template: str = Field("%s | Science Xpert.AI", max_length=120)
    meta_description: str = Field(..., min_length=10, max_length=320)
    meta_keywords: str = Field("", max_length=1000)
    author: str = Field("Anmol Rajan", max_length=160)
    canonical_base_url: str = Field("http://localhost:3000", max_length=300)
    robots_index: bool = True
    robots_follow: bool = True
    og_title: str = Field("", max_length=160)
    og_description: str = Field("", max_length=320)
    og_image_url: str = Field("", max_length=500)
    twitter_card: str = Field("summary_large_image", max_length=40)
    google_site_verification: str = Field("", max_length=200)
    bing_site_verification: str = Field("", max_length=200)
    organization_name: str = Field("Science Xpert.AI", max_length=160)
    application_category: str = Field("ScientificApplication", max_length=120)
    sitemap_enabled: bool = True
    custom_head_note: str = Field("", max_length=500)


@router.get("/seo")
def get_admin_seo(admin: AdminAccount = Depends(get_current_admin), db: Session = Depends(get_db)):
    cfg = db.query(AppConfig).filter(AppConfig.key == "seo_settings").first()
    data = dict(DEFAULT_SEO)
    if cfg and isinstance(cfg.value_json, dict):
        data.update(cfg.value_json)
    return data


@router.put("/seo")
def update_admin_seo(
    data: SeoUpdateRequest,
    admin: AdminAccount = Depends(require_admin_roles("content_admin")),
    db: Session = Depends(get_db),
):
    cfg = db.query(AppConfig).filter(AppConfig.key == "seo_settings").first()
    if not cfg:
        cfg = AppConfig(key="seo_settings", value_json={}, description="Global SEO configuration")
        db.add(cfg)
    payload = data.model_dump()
    payload["canonical_base_url"] = payload["canonical_base_url"].strip().rstrip("/")
    cfg.value_json = payload
    db.add(
        AuditLog(
            actor_type="admin",
            actor_id=admin.id,
            actor_email=admin.email,
            action="seo_settings_updated",
            target="seo_settings",
            details={"site_title": payload["site_title"], "robots_index": payload["robots_index"]},
        )
    )
    db.commit()
    return {"message": "SEO settings saved successfully.", "seo": payload}


# ===== Audit Logs =====
@router.get("/audit-logs")
def list_audit_logs(
    action: Optional[str] = Query(None),
    actor_type: Optional[str] = Query(None),
    limit: int = Query(150, ge=1, le=500),
    admin: AdminAccount = Depends(get_current_admin),
    db: Session = Depends(get_db),
):
    q = db.query(AuditLog)
    if action:
        q = q.filter(AuditLog.action.ilike(f"%{action.strip()}%"))
    if actor_type in {"user", "admin", "system"}:
        q = q.filter(AuditLog.actor_type == actor_type)
    rows = q.order_by(AuditLog.created_at.desc()).limit(limit).all()
    return [
        {
            "id": r.id,
            "actor_type": r.actor_type,
            "actor_id": r.actor_id,
            "actor_email": r.actor_email,
            "action": r.action,
            "target": r.target,
            "details": r.details,
            "created_at": as_utc(r.created_at).isoformat() if r.created_at else None,
        }
        for r in rows
    ]


# ===== System Health & Theme Read =====
@router.get("/system-health")
def get_system_health(admin: AdminAccount = Depends(get_current_admin), db: Session = Depends(get_db)):
    up_dir = ensure_upload_dir()
    upload_bytes = 0
    upload_files = 0
    for p in up_dir.rglob("*"):
        if p.is_file():
            upload_files += 1
            upload_bytes += p.stat().st_size

    theme_cfg = db.query(AppConfig).filter(AppConfig.key == "theme_settings").first()
    db_dialect = "sqlite" if settings.DATABASE_URL.startswith("sqlite") else "postgresql"
    return {
        "database_dialect": db_dialect,
        "app_env": settings.APP_ENV,
        "smtp_configured": settings.smtp_configured,
        "admin_notification_email": settings.ADMIN_NOTIFICATION_EMAIL,
        "ai_provider": settings.AI_PROVIDER,
        "ai_configured": settings.ai_configured,
        "payment_gateway_provider": settings.PAYMENT_GATEWAY_PROVIDER,
        "upload_files_count": upload_files,
        "upload_size_mb": round(upload_bytes / (1024 * 1024), 2),
        "polymers_count": db.query(func.count(Polymer.id)).scalar() or 0,
        "solvents_count": db.query(func.count(Solvent.id)).scalar() or 0,
        "features_count": db.query(func.count(Feature.id)).scalar() or 0,
        "audit_logs_count": db.query(func.count(AuditLog.id)).scalar() or 0,
        "theme": theme_cfg.value_json if theme_cfg else {"theme_name": "Navy Blue 3D", "primary_hex": "#2563eb", "accent_hex": "#3b82f6", "bg_hex": "#070d19"},
    }


# ===== CSV Exports =====
@router.get("/users/csv")
def export_users_csv(admin: AdminAccount = Depends(get_current_admin), db: Session = Depends(get_db)):
    users = db.query(User).order_by(User.created_at.desc()).all()
    buf = io.StringIO()
    w = csv.writer(buf)
    w.writerow(["ID", "Full Name", "Email", "Institution", "Email Verified", "Blocked", "Registered At", "Last Login"])
    for u in users:
        w.writerow([u.id, u.full_name, u.email, u.institution, u.is_email_verified, u.is_blocked, _fmt_dt(u.created_at), _fmt_dt(u.last_login_at)])
    return Response(
        content=buf.getvalue().encode("utf-8"),
        media_type="text/csv; charset=utf-8",
        headers={"Content-Disposition": 'attachment; filename="science-xpert-users.csv"'},
    )


@router.get("/subscriptions/records/csv")
def export_subscriptions_csv(admin: AdminAccount = Depends(get_current_admin), db: Session = Depends(get_db)):
    rows = db.query(Subscription, User).join(User, Subscription.user_id == User.id).order_by(Subscription.created_at.desc()).all()
    buf = io.StringIO()
    w = csv.writer(buf)
    w.writerow(["Subscription ID", "User Name", "Email", "Plan", "Amount INR", "Starts At", "Ends At", "Status", "Payment Status"])
    for s, u in rows:
        w.writerow([s.id, u.full_name, u.email, s.plan_name, s.amount_inr, _fmt_dt(s.starts_at), _fmt_dt(s.ends_at), s.status, s.payment_status])
    return Response(
        content=buf.getvalue().encode("utf-8"),
        media_type="text/csv; charset=utf-8",
        headers={"Content-Disposition": 'attachment; filename="science-xpert-subscriptions.csv"'},
    )


# ===== Admin LLM / API Key Management (Encrypted at Rest) =====
class AIConfigUpdateRequest(BaseModel):
    provider: str = Field(..., max_length=40)  # none | openai | anthropic | gemini | ollama
    model: str = Field("", max_length=120)
    base_url: str = Field("", max_length=300)
    api_key: Optional[str] = Field(None, max_length=500)
    clear_api_key: bool = False
    temperature: float = Field(0.3, ge=0.0, le=2.0)
    max_tokens: int = Field(1024, ge=64, le=8192)


@router.get("/ai-config")
def get_admin_ai_config(admin: AdminAccount = Depends(get_current_admin), db: Session = Depends(get_db)):
    cfg = resolve_ai_config(db)
    # NEVER return plaintext API key!
    return {
        "provider": cfg["provider"],
        "model": cfg["model"],
        "base_url": cfg["base_url"],
        "api_key_configured": cfg["api_key_configured"],
        "api_key_masked": cfg["api_key_masked"],
        "temperature": cfg["temperature"],
        "max_tokens": cfg["max_tokens"],
        "connected": cfg["connected"],
        "source": cfg["source"],
    }


@router.put("/ai-config")
def update_admin_ai_config(
    data: AIConfigUpdateRequest,
    admin: AdminAccount = Depends(require_admin_roles("super_admin")),
    db: Session = Depends(get_db),
):
    provider = data.provider.lower().strip()
    if provider not in {"none", "openai", "anthropic", "gemini", "groq", "openrouter", "ollama"}:
        raise HTTPException(status_code=400, detail="Unsupported AI provider. Choose none, openai, anthropic, gemini, groq, openrouter, or ollama.")

    row = db.query(AppConfig).filter(AppConfig.key == "ai_settings").first()
    if not row:
        row = AppConfig(key="ai_settings", value_json={}, description="Admin LLM config")
        db.add(row)
    existing = dict(row.value_json or {})

    new_key_enc = existing.get("api_key_enc", "")
    key_changed = False
    if data.clear_api_key:
        new_key_enc = ""
        key_changed = True
    elif data.api_key and data.api_key.strip():
        new_key_enc = encrypt_secret(data.api_key.strip())
        key_changed = True

    row.value_json = {
        "provider": provider,
        "model": data.model.strip(),
        "base_url": data.base_url.strip(),
        "api_key_enc": new_key_enc,
        "temperature": round(float(data.temperature), 2),
        "max_tokens": int(data.max_tokens),
    }
    db.add(
        AuditLog(
            actor_type="admin",
            actor_id=admin.id,
            actor_email=admin.email,
            action="ai_config_updated",
            target="ai_settings",
            details={"provider": provider, "model": data.model.strip(), "api_key_changed": key_changed},
        )
    )
    db.commit()
    eff = resolve_ai_config(db)
    return {
        "message": f"LLM configuration saved (provider: {provider}).",
        "config": {
            "provider": eff["provider"],
            "model": eff["model"],
            "base_url": eff["base_url"],
            "api_key_configured": eff["api_key_configured"],
            "api_key_masked": eff["api_key_masked"],
            "temperature": eff["temperature"],
            "max_tokens": eff["max_tokens"],
            "connected": eff["connected"],
            "source": eff["source"],
        },
    }


@router.post("/ai-config/test")
async def probe_admin_ai_config(admin: AdminAccount = Depends(require_admin_roles("super_admin")), db: Session = Depends(get_db)):
    return await test_ai_connection(db)


# ===== Admin Academic Literature Search Connectors (Encrypted at Rest) =====
class AcademicSearchConfigUpdateRequest(BaseModel):
    elsevier_api_key: Optional[str] = Field(None, max_length=500)
    elsevier_inst_token: Optional[str] = Field(None, max_length=500)
    clarivate_api_key: Optional[str] = Field(None, max_length=500)
    serpapi_key: Optional[str] = Field(None, max_length=500)
    openalex_api_key: Optional[str] = Field(None, max_length=500)
    clear_keys: list[str] = Field(default_factory=list)


def _masked_academic_search_response(db: Session) -> dict:
    row = db.query(AppConfig).filter(AppConfig.key == "academic_search_settings").first()
    raw = row.value_json if (row and isinstance(row.value_json, dict)) else {}
    fields = ("elsevier_api_key", "elsevier_inst_token", "clarivate_api_key", "serpapi_key", "openalex_api_key")
    out: dict = {}
    for f in fields:
        plain = decrypt_secret(raw.get(f"{f}_enc") or "")
        out[f"{f}_configured"] = bool(plain)
        out[f"{f}_masked"] = mask_secret(plain)
    return out


@router.get("/academic-search-config")
def get_admin_academic_search_config(
    admin: AdminAccount = Depends(get_current_admin),
    db: Session = Depends(get_db),
):
    return _masked_academic_search_response(db)


@router.put("/academic-search-config")
def update_admin_academic_search_config(
    data: AcademicSearchConfigUpdateRequest,
    admin: AdminAccount = Depends(require_admin_roles("super_admin")),
    db: Session = Depends(get_db),
):
    row = db.query(AppConfig).filter(AppConfig.key == "academic_search_settings").first()
    if not row:
        row = AppConfig(key="academic_search_settings", value_json={}, description="Encrypted academic search API keys")
        db.add(row)
    val = dict(row.value_json or {})
    allowed = ("elsevier_api_key", "elsevier_inst_token", "clarivate_api_key", "serpapi_key", "openalex_api_key")
    changed = []
    clear_set = {k.strip() for k in data.clear_keys}
    for f in allowed:
        if f in clear_set:
            val[f"{f}_enc"] = ""
            changed.append(f"{f}:cleared")
        else:
            incoming = getattr(data, f)
            if incoming and incoming.strip():
                val[f"{f}_enc"] = encrypt_secret(incoming.strip())
                changed.append(f"{f}:updated")
    row.value_json = val
    db.add(
        AuditLog(
            actor_type="admin",
            actor_id=admin.id,
            actor_email=admin.email,
            action="academic_search_keys_updated",
            target="academic_search_settings",
            details={"changed": changed},
        )
    )
    db.commit()
    return {
        "message": "Academic literature connector keys saved.",
        "config": _masked_academic_search_response(db),
    }


# ===== Admin Image Generation Provider (Encrypted at Rest) =====
class ImageConfigUpdateRequest(BaseModel):
    provider: str = Field("pollinations_free", max_length=40)  # pollinations_free | cloudflare | openai | huggingface | gemini | disabled
    model: str = Field("", max_length=160)
    account_id: str = Field("", max_length=120)
    api_key: Optional[str] = Field(None, max_length=500)
    clear_api_key: bool = False


def _masked_image_config(db: Session) -> dict:
    row = db.query(AppConfig).filter(AppConfig.key == "image_settings").first()
    raw = row.value_json if (row and isinstance(row.value_json, dict)) else {}
    provider = (raw.get("provider") or "pollinations_free").lower().strip()
    if provider not in {"pollinations_free", "cloudflare", "openai", "huggingface", "gemini", "disabled"}:
        provider = "pollinations_free"
    model = (raw.get("model") or "").strip()
    account_id = (raw.get("account_id") or "").strip()
    plain_key = decrypt_secret(raw.get("api_key_enc") or "")
    return {
        "provider": provider,
        "model": model,
        "account_id": account_id,
        "api_key_configured": bool(plain_key),
        "api_key_masked": mask_secret(plain_key),
    }


@router.get("/image-config")
def get_admin_image_config(admin: AdminAccount = Depends(get_current_admin), db: Session = Depends(get_db)):
    return _masked_image_config(db)


@router.put("/image-config")
def update_admin_image_config(
    data: ImageConfigUpdateRequest,
    admin: AdminAccount = Depends(require_admin_roles("super_admin")),
    db: Session = Depends(get_db),
):
    provider = data.provider.lower().strip()
    if provider not in {"pollinations_free", "cloudflare", "openai", "huggingface", "gemini", "disabled"}:
        raise HTTPException(status_code=400, detail="Unsupported image provider.")
    row = db.query(AppConfig).filter(AppConfig.key == "image_settings").first()
    if not row:
        row = AppConfig(key="image_settings", value_json={}, description="Encrypted image generation settings")
        db.add(row)
    val = dict(row.value_json or {})
    new_enc = val.get("api_key_enc", "")
    if data.clear_api_key:
        new_enc = ""
    elif data.api_key and data.api_key.strip():
        clean_key = data.api_key.strip()
        if provider == "cloudflare":
            if clean_key.lower().startswith("bearer "):
                clean_key = clean_key[7:].strip()
            if clean_key.startswith("cfk_"):
                raise HTTPException(
                    status_code=400,
                    detail=(
                        "Global API Key (cfk_...) detected. Workers AI requires a scoped API Token (starts with cfut_ or cfat_), "
                        "not your Global API Key. Create one in Cloudflare Dashboard → My Profile → API Tokens → Create Token (Workers AI)."
                    ),
                )
        new_enc = encrypt_secret(clean_key)
    row.value_json = {
        "provider": provider,
        "model": data.model.strip(),
        "account_id": data.account_id.strip(),
        "api_key_enc": new_enc,
    }
    db.add(
        AuditLog(
            actor_type="admin",
            actor_id=admin.id,
            actor_email=admin.email,
            action="image_config_updated",
            target="image_settings",
            details={"provider": provider, "model": data.model.strip(), "account_id_set": bool(data.account_id.strip())},
        )
    )
    db.commit()
    return {"message": f"Image generator settings saved (provider: {provider}).", "config": _masked_image_config(db)}


# ===== Admin Voice Assistant ON/OFF Controls =====
class VoiceSettingsUpdateRequest(BaseModel):
    voice_enabled: bool = True
    welcome_voice_enabled: bool = True
    wake_word_enabled: bool = True
    spoken_replies_enabled: bool = True
    welcome_template: str = Field("Welcome {name} to the Science Xpert.AI.", min_length=3, max_length=240)
    speech_rate: float = Field(0.98, ge=0.6, le=1.5)
    speech_pitch: float = Field(1.05, ge=0.6, le=1.5)
    preferred_gender: str = Field("female", max_length=20)


@router.get("/voice-settings")
def get_admin_voice_settings(admin: AdminAccount = Depends(get_current_admin), db: Session = Depends(get_db)):
    row = db.query(AppConfig).filter(AppConfig.key == "voice_settings").first()
    data = dict(DEFAULT_VOICE)
    if row and isinstance(row.value_json, dict):
        data.update(row.value_json)
    return data


@router.put("/voice-settings")
def update_admin_voice_settings(
    data: VoiceSettingsUpdateRequest,
    admin: AdminAccount = Depends(require_admin_roles("super_admin")),
    db: Session = Depends(get_db),
):
    row = db.query(AppConfig).filter(AppConfig.key == "voice_settings").first()
    if not row:
        row = AppConfig(key="voice_settings", value_json={}, description="Admin voice assistant ON/OFF controls")
        db.add(row)
    payload = data.model_dump()
    row.value_json = payload
    db.add(
        AuditLog(
            actor_type="admin",
            actor_id=admin.id,
            actor_email=admin.email,
            action="voice_settings_updated",
            target="voice_settings",
            details={
                "voice_enabled": payload["voice_enabled"],
                "welcome_voice_enabled": payload["welcome_voice_enabled"],
                "wake_word_enabled": payload["wake_word_enabled"],
            },
        )
    )
    db.commit()
    return {"message": "Voice assistant controls saved successfully.", "voice": payload}


# ===== Multi-Role Admin Team Management (Super Admin Only) =====
ADMIN_ROLES_META = [
    {
        "code": "super_admin",
        "label": "Super Admin",
        "description": "Full access to everything including adding/removing admins, LLM API keys, voice controls, billing, SEO, and security logs.",
    },
    {
        "code": "operations_admin",
        "label": "Operations Admin",
        "description": "Manage users (view/block/unblock/grant plan), sign-in logs, modules, announcements, support tickets, and reviews.",
    },
    {
        "code": "finance_admin",
        "label": "Finance & Billing Admin",
        "description": "Manage subscription gate, plan prices, manual payment approvals/rejections, QR codes, grants, and billing exports.",
    },
    {
        "code": "content_admin",
        "label": "Content & SEO Admin",
        "description": "Manage Search & SEO, module briefings, announcements, developer profiles, HSP databases, and reviews.",
    },
    {
        "code": "support_admin",
        "label": "Support Admin",
        "description": "View user profiles/contact details, reply to Help Desk tickets, and moderate community reviews.",
    },
]
VALID_ADMIN_ROLES = {r["code"] for r in ADMIN_ROLES_META}


class AdminTeamCreateRequest(BaseModel):
    full_name: str = Field(..., min_length=2, max_length=200)
    email: str = Field(..., min_length=5, max_length=255)
    password: str = Field(..., min_length=8, max_length=128)
    admin_role: str = Field("operations_admin", max_length=40)


class AdminTeamUpdateRequest(BaseModel):
    full_name: Optional[str] = Field(None, min_length=2, max_length=200)
    admin_role: Optional[str] = Field(None, max_length=40)
    is_active: Optional[bool] = None
    new_password: Optional[str] = Field(None, min_length=8, max_length=128)


@router.get("/team")
def list_admin_team(
    admin: AdminAccount = Depends(require_admin_roles("super_admin")),
    db: Session = Depends(get_db),
):
    rows = db.query(AdminAccount).order_by(AdminAccount.created_at.asc()).all()
    items = []
    for a in rows:
        cnt = db.query(func.count(AdminLoginRecord.id)).filter(AdminLoginRecord.admin_id == a.id).scalar() or 0
        items.append(
            {
                "id": a.id,
                "full_name": a.full_name,
                "email": a.email,
                "admin_role": a.admin_role or "super_admin",
                "is_active": a.is_active,
                "created_at": as_utc(a.created_at).isoformat() if a.created_at else None,
                "last_login_at": as_utc(a.last_login_at).isoformat() if a.last_login_at else None,
                "login_count": cnt,
                "is_self": a.id == admin.id,
            }
        )
    return {"roles": ADMIN_ROLES_META, "members": items}


@router.post("/team", status_code=201)
def create_admin_member(
    data: AdminTeamCreateRequest,
    admin: AdminAccount = Depends(require_admin_roles("super_admin")),
    db: Session = Depends(get_db),
):
    email = data.email.strip().lower()
    if "@" not in email or "." not in email.split("@")[-1]:
        raise HTTPException(status_code=400, detail="Enter a valid email address.")
    role = data.admin_role.strip().lower()
    if role not in VALID_ADMIN_ROLES:
        raise HTTPException(status_code=400, detail=f"Invalid admin role. Choose one of: {', '.join(sorted(VALID_ADMIN_ROLES))}.")
    pw_err = validate_password_strength(data.password)
    if pw_err:
        raise HTTPException(status_code=400, detail=pw_err)
    if db.query(AdminAccount).filter(AdminAccount.email == email).first():
        raise HTTPException(status_code=409, detail="An admin with this email already exists.")

    member = AdminAccount(
        full_name=data.full_name.strip(),
        email=email,
        password_hash=hash_password(data.password),
        admin_role=role,
        is_active=True,
    )
    db.add(member)
    db.flush()
    db.add(
        AuditLog(
            actor_type="admin",
            actor_id=admin.id,
            actor_email=admin.email,
            action="admin_created",
            target=email,
            details={"admin_role": role, "full_name": member.full_name},
        )
    )
    db.commit()
    return {
        "message": f"Added {member.full_name} as {role.replace('_', ' ').title()}.",
        "member": {
            "id": member.id,
            "full_name": member.full_name,
            "email": member.email,
            "admin_role": member.admin_role,
            "is_active": member.is_active,
        },
    }


@router.put("/team/{target_admin_id}")
def update_admin_member(
    target_admin_id: int,
    data: AdminTeamUpdateRequest,
    admin: AdminAccount = Depends(require_admin_roles("super_admin")),
    db: Session = Depends(get_db),
):
    target = db.query(AdminAccount).filter(AdminAccount.id == target_admin_id).first()
    if not target:
        raise HTTPException(status_code=404, detail="Admin account not found.")

    active_super_count = (
        db.query(func.count(AdminAccount.id))
        .filter(AdminAccount.admin_role == "super_admin", AdminAccount.is_active == True)  # noqa: E712
        .scalar()
        or 0
    )

    if data.admin_role is not None:
        new_role = data.admin_role.strip().lower()
        if new_role not in VALID_ADMIN_ROLES:
            raise HTTPException(status_code=400, detail="Invalid admin role.")
        if target.admin_role == "super_admin" and new_role != "super_admin" and active_super_count <= 1:
            raise HTTPException(status_code=400, detail="Cannot demote the last active Super Admin.")
        target.admin_role = new_role

    if data.is_active is not None:
        if not data.is_active and target.id == admin.id:
            raise HTTPException(status_code=400, detail="You cannot deactivate your own admin account.")
        if not data.is_active and target.admin_role == "super_admin" and active_super_count <= 1:
            raise HTTPException(status_code=400, detail="Cannot deactivate the last active Super Admin.")
        target.is_active = data.is_active

    if data.full_name is not None:
        target.full_name = data.full_name.strip()

    if data.new_password:
        pw_err = validate_password_strength(data.new_password)
        if pw_err:
            raise HTTPException(status_code=400, detail=pw_err)
        target.password_hash = hash_password(data.new_password)

    db.add(
        AuditLog(
            actor_type="admin",
            actor_id=admin.id,
            actor_email=admin.email,
            action="admin_updated",
            target=target.email,
            details={"admin_role": target.admin_role, "is_active": target.is_active},
        )
    )
    db.commit()
    return {"message": f"Updated {target.full_name}."}


@router.delete("/team/{target_admin_id}")
def delete_admin_member(
    target_admin_id: int,
    admin: AdminAccount = Depends(require_admin_roles("super_admin")),
    db: Session = Depends(get_db),
):
    target = db.query(AdminAccount).filter(AdminAccount.id == target_admin_id).first()
    if not target:
        raise HTTPException(status_code=404, detail="Admin account not found.")
    if target.id == admin.id:
        raise HTTPException(status_code=400, detail="You cannot delete your own admin account.")
    active_super_count = (
        db.query(func.count(AdminAccount.id))
        .filter(AdminAccount.admin_role == "super_admin", AdminAccount.is_active == True)  # noqa: E712
        .scalar()
        or 0
    )
    if target.admin_role == "super_admin" and target.is_active and active_super_count <= 1:
        raise HTTPException(status_code=400, detail="Cannot delete the last active Super Admin.")
    email = target.email
    db.delete(target)
    db.add(
        AuditLog(
            actor_type="admin",
            actor_id=admin.id,
            actor_email=admin.email,
            action="admin_deleted",
            target=email,
        )
    )
    db.commit()
    return {"message": f"Removed admin account {email}."}
