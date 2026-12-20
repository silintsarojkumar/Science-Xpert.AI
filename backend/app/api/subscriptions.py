from typing import Optional

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.config.settings import settings
from app.core.database import get_db
from app.models.models import (
    AppConfig,
    AuditLog,
    PaymentMethod,
    PaymentRecord,
    SubscriptionPlan,
    User,
)
from app.security.auth import as_utc
from app.security.deps import (
    get_current_user,
    is_subscription_enforced,
    refresh_user_subscriptions,
)

router = APIRouter(prefix="/subscriptions", tags=["Subscriptions & Payments"])


class SubmitPaymentRequest(BaseModel):
    plan_id: int
    transaction_reference: str = Field(..., min_length=4, max_length=200)
    payer_name: Optional[str] = Field(None, max_length=200)
    payer_upi: Optional[str] = Field(None, max_length=200)
    payment_method_used: str = Field("UPI", max_length=100)
    notes: Optional[str] = Field(None, max_length=1000)


@router.get("/status")
def get_my_subscription_status(
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    enforced = is_subscription_enforced(db)
    active_sub, has_expired = refresh_user_subscriptions(db, user.id)
    has_access = (not enforced) or (active_sub is not None)
    return {
        "subscription_enforced": enforced,
        "has_access": has_access,
        "status": active_sub.status if active_sub else ("expired" if has_expired else "none"),
        "active_subscription": (
            {
                "id": active_sub.id,
                "plan_name": active_sub.plan_name,
                "plan_code": active_sub.plan_code,
                "amount_inr": active_sub.amount_inr,
                "starts_at": as_utc(active_sub.starts_at).isoformat(),
                "ends_at": as_utc(active_sub.ends_at).isoformat(),
                "status": active_sub.status,
                "payment_status": active_sub.payment_status,
            }
            if active_sub
            else None
        ),
        "message": (
            "Your subscription has ended. Please subscribe again."
            if (enforced and not active_sub and has_expired)
            else ("Subscription required for protected modules." if (enforced and not active_sub) else "Access granted.")
        ),
    }


@router.get("/plans")
def list_plans(db: Session = Depends(get_db)):
    enforced = is_subscription_enforced(db)
    plans = (
        db.query(SubscriptionPlan)
        .filter(SubscriptionPlan.is_active == True)  # noqa: E712
        .order_by(SubscriptionPlan.display_order.asc())
        .all()
    )
    return {
        "subscription_enforced": enforced,
        "currency": "INR",
        "plans": [
            {
                "id": p.id,
                "code": p.code,
                "name": p.name,
                "duration_hours": p.duration_hours,
                "amount_inr": p.amount_inr,
                "formatted_inr": f"₹{p.amount_inr:,.2f}",
                "description": p.description,
            }
            for p in plans
        ],
    }


@router.get("/active-payment-method")
def get_active_payment_method(db: Session = Depends(get_db)):
    pm = (
        db.query(PaymentMethod)
        .filter(PaymentMethod.is_active == True)  # noqa: E712
        .order_by(PaymentMethod.updated_at.desc())
        .first()
    )
    if not pm:
        return {"active_method": None, "gateway_provider": settings.PAYMENT_GATEWAY_PROVIDER}
    return {
        "gateway_provider": settings.PAYMENT_GATEWAY_PROVIDER,
        "active_method": {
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
        },
        "verification_mode": (
            "Manual verification required: subscriptions are activated ONLY after administrator review and approval of your transaction reference."
            if settings.PAYMENT_GATEWAY_PROVIDER == "manual"
            else f"Gateway provider: {settings.PAYMENT_GATEWAY_PROVIDER}"
        ),
    }


@router.post("/submit-payment", status_code=201)
def submit_payment_for_verification(
    data: SubmitPaymentRequest,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    plan = db.query(SubscriptionPlan).filter(SubscriptionPlan.id == data.plan_id, SubscriptionPlan.is_active == True).first()  # noqa: E712
    if not plan:
        raise HTTPException(status_code=404, detail="Selected subscription plan not found.")

    dup = (
        db.query(PaymentRecord)
        .filter(PaymentRecord.transaction_reference == data.transaction_reference.strip())
        .first()
    )
    if dup:
        raise HTTPException(status_code=409, detail="This transaction reference has already been submitted.")

    rec = PaymentRecord(
        user_id=user.id,
        plan_id=plan.id,
        plan_name=plan.name,
        amount_inr=plan.amount_inr,
        payment_method_used=data.payment_method_used.strip(),
        transaction_reference=data.transaction_reference.strip(),
        payer_name=(data.payer_name or user.full_name).strip(),
        payer_upi=(data.payer_upi or "").strip() or None,
        notes=data.notes,
        verification_status="pending",
        gateway_provider=settings.PAYMENT_GATEWAY_PROVIDER,
    )
    db.add(rec)
    db.flush()
    db.add(
        AuditLog(
            actor_type="user",
            actor_id=user.id,
            actor_email=user.email,
            action="payment_submitted",
            target=f"payment:{rec.id}",
            details={"plan": plan.name, "amount_inr": plan.amount_inr},
        )
    )
    db.commit()
    return {
        "message": "Payment submission recorded. Your subscription will be activated after administrator verification.",
        "payment": {
            "id": rec.id,
            "plan_name": rec.plan_name,
            "amount_inr": rec.amount_inr,
            "transaction_reference": rec.transaction_reference,
            "verification_status": rec.verification_status,
            "created_at": as_utc(rec.created_at).isoformat(),
        },
    }


@router.get("/my-payments")
def get_my_payments(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    rows = (
        db.query(PaymentRecord)
        .filter(PaymentRecord.user_id == user.id)
        .order_by(PaymentRecord.created_at.desc())
        .all()
    )
    return [
        {
            "id": r.id,
            "plan_name": r.plan_name,
            "amount_inr": r.amount_inr,
            "formatted_inr": f"₹{r.amount_inr:,.2f}",
            "transaction_reference": r.transaction_reference,
            "payment_method_used": r.payment_method_used,
            "verification_status": r.verification_status,
            "admin_remarks": r.admin_remarks,
            "created_at": as_utc(r.created_at).isoformat(),
            "verified_at": as_utc(r.verified_at).isoformat() if r.verified_at else None,
        }
        for r in rows
    ]
