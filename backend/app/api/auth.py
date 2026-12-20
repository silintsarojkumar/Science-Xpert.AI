from datetime import timedelta
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Request, status
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.config.settings import settings
from app.core.database import get_db, logger
from app.models.models import (
    AdminAccount,
    AdminLoginRecord,
    AuditLog,
    EmailVerificationToken,
    PasswordResetToken,
    User,
    UserLoginRecord,
    UserProfile,
)
from app.security.auth import (
    as_utc,
    create_access_token,
    create_refresh_token,
    decode_token,
    generate_secure_token,
    hash_password,
    hash_token,
    rate_limiter,
    utcnow,
    validate_password_strength,
    verify_password,
)
from app.security.deps import (
    get_current_user,
    get_current_user_allow_unverified,
    get_session_id,
    refresh_user_subscriptions,
)
from app.services.email_service import send_password_reset_email, send_verification_email

router = APIRouter(prefix="/auth", tags=["Authentication"])


def _client_ip(request: Request) -> str:
    return request.client.host if request.client else "unknown"


def _rate_check(request: Request, bucket: str, limit: int = 20):
    key = f"{bucket}:{_client_ip(request)}"
    if not rate_limiter.allow(key, limit=limit, window_seconds=60):
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail="Too many requests. Please wait a minute and try again.",
        )


class RegisterRequest(BaseModel):
    full_name: str = Field(..., min_length=2, max_length=200)
    email: str = Field(..., min_length=5, max_length=255)
    institution: str = Field(..., min_length=2, max_length=255)
    password: str = Field(..., min_length=8, max_length=128)
    confirm_password: str = Field(..., min_length=8, max_length=128)


class LoginRequest(BaseModel):
    email: str
    password: str


class EmailOnlyRequest(BaseModel):
    email: str


class ResetPasswordRequest(BaseModel):
    token: str
    new_password: str = Field(..., min_length=8, max_length=128)
    confirm_password: str = Field(..., min_length=8, max_length=128)


class VerifyEmailRequest(BaseModel):
    token: str


class UpdateProfileRequest(BaseModel):
    full_name: str = Field(..., min_length=2, max_length=200)
    institution: str = Field(..., min_length=1, max_length=255)
    department: Optional[str] = Field(None, max_length=200)
    designation: Optional[str] = Field(None, max_length=200)
    bio: Optional[str] = Field(None, max_length=2000)
    phone: Optional[str] = Field(None, max_length=40)


class ChangePasswordRequest(BaseModel):
    current_password: str
    new_password: str = Field(..., min_length=8, max_length=128)
    confirm_password: str = Field(..., min_length=8, max_length=128)


class RequestEmailChangeRequest(BaseModel):
    new_email: str
    current_password: str


class RefreshTokenRequest(BaseModel):
    refresh_token: str


def _serialize_user(db: Session, user: User) -> dict:
    active_sub, has_expired = refresh_user_subscriptions(db, user.id)
    prof = user.profile
    return {
        "id": user.id,
        "full_name": user.full_name,
        "email": user.email,
        "institution": user.institution,
        "is_email_verified": user.is_email_verified,
        "is_blocked": user.is_blocked,
        "role": user.role,
        "created_at": as_utc(user.created_at).isoformat() if user.created_at else None,
        "last_login_at": as_utc(user.last_login_at).isoformat() if user.last_login_at else None,
        "pending_email": user.pending_email,
        "profile": {
            "department": prof.department if prof else None,
            "designation": prof.designation if prof else None,
            "bio": prof.bio if prof else None,
            "phone": prof.phone if prof else None,
        },
        "subscription": {
            "status": active_sub.status if active_sub else ("expired" if has_expired else "none"),
            "plan_name": active_sub.plan_name if active_sub else None,
            "plan_code": active_sub.plan_code if active_sub else None,
            "starts_at": as_utc(active_sub.starts_at).isoformat() if active_sub and active_sub.starts_at else None,
            "ends_at": as_utc(active_sub.ends_at).isoformat() if active_sub and active_sub.ends_at else None,
            "message": "Your subscription has ended. Please subscribe again." if (not active_sub and has_expired) else None,
        },
    }


@router.post("/register", status_code=status.HTTP_201_CREATED)
def register_user(data: RegisterRequest, request: Request, db: Session = Depends(get_db)):
    _rate_check(request, "register", settings.RATE_LIMIT_AUTH_PER_MIN)
    email = data.email.strip().lower()
    if "@" not in email or "." not in email.split("@")[-1]:
        raise HTTPException(status_code=400, detail="Please enter a valid email address.")
    if data.password != data.confirm_password:
        raise HTTPException(status_code=400, detail="Password and Confirm Password do not match.")
    pw_err = validate_password_strength(data.password)
    if pw_err:
        raise HTTPException(status_code=400, detail=pw_err)

    existing = db.query(User).filter(User.email == email).first()
    if existing:
        if existing.is_blocked:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="This email address is blocked from registering.",
            )
        raise HTTPException(status_code=409, detail="An account with this email already exists.")

    user = User(
        full_name=data.full_name.strip(),
        email=email,
        institution=data.institution.strip(),
        password_hash=hash_password(data.password),
        is_email_verified=False,
        is_blocked=False,
        role="user",
    )
    db.add(user)
    db.flush()
    db.add(UserProfile(user_id=user.id))

    raw_token = generate_secure_token(32)
    db.add(
        EmailVerificationToken(
            user_id=user.id,
            token_hash=hash_token(raw_token),
            purpose="signup",
            target_email=email,
            expires_at=utcnow() + timedelta(hours=settings.EMAIL_VERIFICATION_EXPIRE_HOURS),
        )
    )
    db.add(AuditLog(actor_type="user", actor_id=user.id, actor_email=email, action="user_registered", target=email))
    db.commit()

    verify_url = f"{settings.FRONTEND_URL.rstrip('/')}/verify-email?token={raw_token}"
    sent, note = send_verification_email(email, user.full_name, verify_url, purpose="signup")

    resp = {
        "message": "Registration successful. Please verify your email before logging in.",
        "email_sent": sent,
        "email_delivery_note": note,
        "user_id": user.id,
    }
    # In local development only when SMTP is unconfigured, expose verification URL clearly for testing
    if settings.APP_ENV == "development" and not sent:
        resp["dev_verification_url"] = verify_url
    return resp


@router.post("/verify-email")
def verify_email(data: VerifyEmailRequest, db: Session = Depends(get_db)):
    th = hash_token(data.token.strip())
    rec = db.query(EmailVerificationToken).filter(EmailVerificationToken.token_hash == th).first()
    if not rec:
        raise HTTPException(status_code=400, detail="Invalid email verification token.")
    if rec.used_at is not None:
        raise HTTPException(status_code=400, detail="This verification link has already been used.")
    if as_utc(rec.expires_at) <= utcnow():
        raise HTTPException(status_code=400, detail="This verification link has expired. Please request a new one.")

    user = db.query(User).filter(User.id == rec.user_id).first()
    if not user:
        raise HTTPException(status_code=404, detail="User not found.")

    if rec.purpose == "email_change":
        clash = db.query(User).filter(User.email == rec.target_email, User.id != user.id).first()
        if clash:
            raise HTTPException(status_code=409, detail="That email address is already registered.")
        user.email = rec.target_email
        user.pending_email = None
    user.is_email_verified = True
    rec.used_at = utcnow()
    db.commit()
    return {"message": "Email verified successfully. You may now log in."}


@router.post("/resend-verification")
def resend_verification(data: EmailOnlyRequest, request: Request, db: Session = Depends(get_db)):
    _rate_check(request, "resend_verify", 10)
    email = data.email.strip().lower()
    user = db.query(User).filter(User.email == email).first()
    if user and not user.is_email_verified and not user.is_blocked:
        raw_token = generate_secure_token(32)
        db.add(
            EmailVerificationToken(
                user_id=user.id,
                token_hash=hash_token(raw_token),
                purpose="signup",
                target_email=email,
                expires_at=utcnow() + timedelta(hours=settings.EMAIL_VERIFICATION_EXPIRE_HOURS),
            )
        )
        db.commit()
        verify_url = f"{settings.FRONTEND_URL.rstrip('/')}/verify-email?token={raw_token}"
        sent, note = send_verification_email(email, user.full_name, verify_url, purpose="signup")
        resp = {"message": "If an unverified account exists for that email, a verification link has been prepared.", "email_sent": sent}
        if settings.APP_ENV == "development" and not sent:
            resp["dev_verification_url"] = verify_url
            resp["email_delivery_note"] = note
        return resp
    return {"message": "If an unverified account exists for that email, a verification link has been prepared."}


@router.post("/login")
def login_user(data: LoginRequest, request: Request, db: Session = Depends(get_db)):
    _rate_check(request, "login", settings.RATE_LIMIT_AUTH_PER_MIN)
    email = data.email.strip().lower()
    user = db.query(User).filter(User.email == email).first()
    if not user or not verify_password(data.password, user.password_hash):
        logger.warning("Failed user login attempt for email=%s", email)
        raise HTTPException(status_code=401, detail="Invalid email or password.")
    if user.is_blocked:
        raise HTTPException(status_code=403, detail="Your account has been blocked by the administrator.")
    if not user.is_email_verified:
        raise HTTPException(
            status_code=403,
            detail="Please verify your email address before logging in.",
        )

    now = utcnow()
    user.last_login_at = now
    user.ever_logged_in = True
    login_rec = UserLoginRecord(
        user_id=user.id,
        user_name=user.full_name,
        email=user.email,
        institution=user.institution,
        login_date=now.strftime("%Y-%m-%d"),
        time_in=now,
        ip_address=_client_ip(request),
        user_agent=(request.headers.get("user-agent") or "")[:290],
        is_active=True,
    )
    db.add(login_rec)
    db.flush()
    db.add(AuditLog(actor_type="user", actor_id=user.id, actor_email=user.email, action="user_login"))
    db.commit()

    access_token = create_access_token(str(user.id), role="user", session_id=login_rec.id)
    refresh_token = create_refresh_token(str(user.id), role="user", session_id=login_rec.id)
    return {
        "access_token": access_token,
        "refresh_token": refresh_token,
        "token_type": "bearer",
        "session_id": login_rec.id,
        "user": _serialize_user(db, user),
    }


@router.post("/admin/login")
def login_admin(data: LoginRequest, request: Request, db: Session = Depends(get_db)):
    _rate_check(request, "admin_login", 15)
    email = data.email.strip().lower()
    admin = db.query(AdminAccount).filter(AdminAccount.email == email).first()
    if not admin or not verify_password(data.password, admin.password_hash):
        logger.warning("Failed admin login attempt for email=%s", email)
        raise HTTPException(status_code=401, detail="Invalid admin email or password.")
    if not admin.is_active:
        raise HTTPException(status_code=403, detail="Admin account is inactive.")

    now = utcnow()
    admin.last_login_at = now
    rec = AdminLoginRecord(
        admin_id=admin.id,
        admin_name=admin.full_name,
        admin_email=admin.email,
        login_date=now.strftime("%Y-%m-%d"),
        time_in=now,
        ip_address=_client_ip(request),
        is_active=True,
    )
    db.add(rec)
    db.flush()
    db.add(AuditLog(actor_type="admin", actor_id=admin.id, actor_email=admin.email, action="admin_login"))
    db.commit()

    access_token = create_access_token(
        str(admin.id), role="admin", session_id=rec.id, extra={"admin_role": admin.admin_role or "super_admin"}
    )
    refresh_token = create_refresh_token(str(admin.id), role="admin", session_id=rec.id)
    return {
        "access_token": access_token,
        "refresh_token": refresh_token,
        "token_type": "bearer",
        "session_id": rec.id,
        "admin": {
            "id": admin.id,
            "full_name": admin.full_name,
            "email": admin.email,
            "role": "admin",
            "admin_role": admin.admin_role or "super_admin",
        },
    }


@router.post("/logout")
def logout(
    request: Request,
    db: Session = Depends(get_db),
):
    auth_hdr = request.headers.get("authorization", "")
    if auth_hdr.lower().startswith("bearer "):
        payload = decode_token(auth_hdr[7:].strip())
        if payload and payload.get("sid"):
            sid = int(payload["sid"])
            now = utcnow()
            if payload.get("role") == "admin":
                rec = db.query(AdminLoginRecord).filter(AdminLoginRecord.id == sid).first()
                if rec:
                    rec.time_out = now
                    rec.is_active = False
                    db.commit()
            elif payload.get("role") == "user":
                rec = db.query(UserLoginRecord).filter(UserLoginRecord.id == sid).first()
                if rec:
                    rec.time_out = now
                    rec.is_active = False
                    db.commit()
    return {"message": "Logged out successfully."}


@router.post("/refresh")
def refresh_access_token(data: RefreshTokenRequest, db: Session = Depends(get_db)):
    payload = decode_token(data.refresh_token)
    if not payload or payload.get("type") != "refresh":
        raise HTTPException(status_code=401, detail="Invalid or expired refresh token.")
    role = payload.get("role")
    sub = payload.get("sub")
    sid = payload.get("sid")
    if role == "user":
        user = db.query(User).filter(User.id == int(sub)).first()
        if not user or user.is_blocked:
            raise HTTPException(status_code=403, detail="Account unavailable.")
    elif role == "admin":
        admin = db.query(AdminAccount).filter(AdminAccount.id == int(sub)).first()
        if not admin or not admin.is_active:
            raise HTTPException(status_code=403, detail="Admin account unavailable.")
    else:
        raise HTTPException(status_code=401, detail="Invalid token role.")
    new_access = create_access_token(str(sub), role=role, session_id=int(sid) if sid else None)
    return {"access_token": new_access, "token_type": "bearer"}


@router.post("/forgot-password")
def forgot_password(data: EmailOnlyRequest, request: Request, db: Session = Depends(get_db)):
    _rate_check(request, "forgot_password", 10)
    email = data.email.strip().lower()
    # Generic response prevents email enumeration
    generic_msg = "If an account exists for that email address, a password reset link has been sent."
    dev_url = None
    sent = False

    user = db.query(User).filter(User.email == email).first()
    admin = db.query(AdminAccount).filter(AdminAccount.email == email).first() if not user else None

    target_type, target_id, target_name = None, None, None
    if user and not user.is_blocked:
        target_type, target_id, target_name = "user", user.id, user.full_name
    elif admin and admin.is_active:
        target_type, target_id, target_name = "admin", admin.id, admin.full_name

    if target_type and target_id is not None:
        raw_token = generate_secure_token(32)
        db.add(
            PasswordResetToken(
                subject_type=target_type,
                subject_id=target_id,
                email=email,
                token_hash=hash_token(raw_token),
                expires_at=utcnow() + timedelta(minutes=settings.PASSWORD_RESET_EXPIRE_MINUTES),
            )
        )
        db.commit()
        reset_url = f"{settings.FRONTEND_URL.rstrip('/')}/reset-password?token={raw_token}"
        sent, _ = send_password_reset_email(email, target_name or "Researcher", reset_url)
        if settings.APP_ENV == "development" and not sent:
            dev_url = reset_url

    resp = {"message": generic_msg}
    if dev_url:
        resp["dev_reset_url"] = dev_url
        resp["email_sent"] = sent
    return resp


@router.post("/reset-password")
def reset_password(data: ResetPasswordRequest, request: Request, db: Session = Depends(get_db)):
    _rate_check(request, "reset_password", 15)
    if data.new_password != data.confirm_password:
        raise HTTPException(status_code=400, detail="New password and confirmation do not match.")
    pw_err = validate_password_strength(data.new_password)
    if pw_err:
        raise HTTPException(status_code=400, detail=pw_err)

    th = hash_token(data.token.strip())
    rec = db.query(PasswordResetToken).filter(PasswordResetToken.token_hash == th).first()
    if not rec or rec.used_at is not None:
        raise HTTPException(status_code=400, detail="Invalid or already used password reset token.")
    if as_utc(rec.expires_at) <= utcnow():
        raise HTTPException(status_code=400, detail="Password reset token has expired.")

    if rec.subject_type == "user":
        subject = db.query(User).filter(User.id == rec.subject_id).first()
    else:
        subject = db.query(AdminAccount).filter(AdminAccount.id == rec.subject_id).first()

    if not subject:
        raise HTTPException(status_code=404, detail="Account not found.")

    subject.password_hash = hash_password(data.new_password)
    rec.used_at = utcnow()
    db.add(AuditLog(actor_type=rec.subject_type, actor_id=rec.subject_id, actor_email=rec.email, action="password_reset"))
    db.commit()
    return {"message": "Your password has been reset successfully. You may now log in."}


@router.get("/me")
def get_me(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    return _serialize_user(db, user)


@router.put("/profile")
def update_profile(
    data: UpdateProfileRequest,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    user.full_name = data.full_name.strip()
    user.institution = data.institution.strip()
    if not user.profile:
        user.profile = UserProfile(user_id=user.id)
        db.add(user.profile)
    user.profile.department = data.department
    user.profile.designation = data.designation
    user.profile.bio = data.bio
    user.profile.phone = data.phone
    db.commit()
    db.refresh(user)
    return {"message": "Profile updated successfully.", "user": _serialize_user(db, user)}


@router.post("/change-password")
def change_password(
    data: ChangePasswordRequest,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    if not verify_password(data.current_password, user.password_hash):
        raise HTTPException(status_code=400, detail="Current password is incorrect.")
    if data.new_password != data.confirm_password:
        raise HTTPException(status_code=400, detail="New passwords do not match.")
    pw_err = validate_password_strength(data.new_password)
    if pw_err:
        raise HTTPException(status_code=400, detail=pw_err)
    user.password_hash = hash_password(data.new_password)
    db.commit()
    return {"message": "Password changed successfully."}


@router.post("/request-email-change")
def request_email_change(
    data: RequestEmailChangeRequest,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    if not verify_password(data.current_password, user.password_hash):
        raise HTTPException(status_code=400, detail="Current password is incorrect.")
    new_email = data.new_email.strip().lower()
    if "@" not in new_email:
        raise HTTPException(status_code=400, detail="Enter a valid email address.")
    if db.query(User).filter(User.email == new_email).first():
        raise HTTPException(status_code=409, detail="That email address is already registered.")
    user.pending_email = new_email
    raw_token = generate_secure_token(32)
    db.add(
        EmailVerificationToken(
            user_id=user.id,
            token_hash=hash_token(raw_token),
            purpose="email_change",
            target_email=new_email,
            expires_at=utcnow() + timedelta(hours=settings.EMAIL_VERIFICATION_EXPIRE_HOURS),
        )
    )
    db.commit()
    verify_url = f"{settings.FRONTEND_URL.rstrip('/')}/verify-email?token={raw_token}"
    sent, note = send_verification_email(new_email, user.full_name, verify_url, purpose="email_change")
    resp = {"message": f"Verification link prepared for {new_email}.", "email_sent": sent, "note": note}
    if settings.APP_ENV == "development" and not sent:
        resp["dev_verification_url"] = verify_url
    return resp
