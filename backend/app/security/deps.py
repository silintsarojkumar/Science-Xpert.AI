from typing import Optional, Tuple
from fastapi import Depends, HTTPException, Request, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.models.models import (
    AdminAccount,
    AppConfig,
    Feature,
    FeatureUsageDaily,
    Subscription,
    User,
)
from app.security.auth import as_utc, decode_token, utcnow

bearer_scheme = HTTPBearer(auto_error=False)


def _get_token_payload(
    credentials: Optional[HTTPAuthorizationCredentials] = Depends(bearer_scheme),
) -> dict:
    if not credentials or not credentials.credentials:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Authentication credentials were not provided.",
        )
    payload = decode_token(credentials.credentials)
    if not payload or payload.get("type") != "access":
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid or expired authentication token.",
        )
    return payload


def get_current_user(
    payload: dict = Depends(_get_token_payload),
    db: Session = Depends(get_db),
) -> User:
    if payload.get("role") != "user":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="User access token required.",
        )
    user_id = payload.get("sub")
    user = db.query(User).filter(User.id == int(user_id)).first() if user_id else None
    if not user:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="User not found.")
    if user.is_blocked:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Your account has been blocked by the administrator.",
        )
    if not user.is_email_verified:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Please verify your email address before accessing protected features.",
        )
    return user


def get_current_user_allow_unverified(
    payload: dict = Depends(_get_token_payload),
    db: Session = Depends(get_db),
) -> User:
    if payload.get("role") != "user":
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="User token required.")
    user = db.query(User).filter(User.id == int(payload["sub"])).first()
    if not user:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="User not found.")
    if user.is_blocked:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Account is blocked.")
    return user


def get_current_admin(
    payload: dict = Depends(_get_token_payload),
    db: Session = Depends(get_db),
) -> AdminAccount:
    if payload.get("role") != "admin":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Administrator privileges required.",
        )
    admin_id = payload.get("sub")
    admin = db.query(AdminAccount).filter(AdminAccount.id == int(admin_id)).first() if admin_id else None
    if not admin or not admin.is_active:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Admin account not found or inactive.")
    return admin


def require_admin_roles(*allowed_roles: str):
    """Enforce fine-grained admin role RBAC. super_admin always has full access."""
    def _checker(admin: AdminAccount = Depends(get_current_admin)) -> AdminAccount:
        role = (getattr(admin, "admin_role", None) or "super_admin").lower()
        if role == "super_admin" or role in allowed_roles:
            return admin
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail=f"Your role ({role}) does not have permission for this action.",
        )
    return _checker


def get_optional_user(
    credentials: Optional[HTTPAuthorizationCredentials] = Depends(bearer_scheme),
    db: Session = Depends(get_db),
) -> Optional[User]:
    if not credentials:
        return None
    payload = decode_token(credentials.credentials)
    if not payload or payload.get("type") != "access" or payload.get("role") != "user":
        return None
    user = db.query(User).filter(User.id == int(payload["sub"])).first()
    if not user or user.is_blocked:
        return None
    return user


def get_session_id(payload: dict = Depends(_get_token_payload)) -> Optional[int]:
    sid = payload.get("sid")
    return int(sid) if sid is not None else None


def is_subscription_enforced(db: Session) -> bool:
    cfg = db.query(AppConfig).filter(AppConfig.key == "subscription_settings").first()
    if not cfg or not isinstance(cfg.value_json, dict):
        return False
    return bool(cfg.value_json.get("enabled", False))


def refresh_user_subscriptions(db: Session, user_id: int) -> Tuple[Optional[Subscription], bool]:
    """Expires overdue subscriptions and returns (active_sub, had_expired_sub)."""
    now = utcnow()
    subs = (
        db.query(Subscription)
        .filter(Subscription.user_id == user_id)
        .order_by(Subscription.ends_at.desc())
        .all()
    )
    active_sub: Optional[Subscription] = None
    has_expired = False
    dirty = False
    for s in subs:
        ends = as_utc(s.ends_at)
        if s.status == "active" and ends and ends <= now:
            s.status = "expired"
            dirty = True
            has_expired = True
        elif s.status == "expired":
            has_expired = True
        elif s.status == "active" and ends and ends > now and active_sub is None:
            active_sub = s
    if dirty:
        db.commit()
    return active_sub, has_expired


_PATH_TO_FEATURE_SLUG = (
    ("/api/v1/dilutionxpert/", "dilutionxpert"),
    ("/api/v1/drugxpert/", "drugxpert"),
    ("/api/v1/review-writing/diagram/", "diagram-xpert"),
    ("/api/v1/review-writing/", "review-writing-xpert"),
    ("/api/v1/modules/references/", "reference-xpert"),
    ("/api/v1/modules/ai-plag/", "ai-plag-xpert"),
    ("/api/v1/modules/paper-reading/", "paper-reading-xpert"),
    ("/api/v1/paper-setting/", "paper-setting-xpert"),
    ("/api/v1/shree/", "shree-ai-assistant"),
)

_EXPORT_SUFFIXES = (
    "/export",
    "/export-pdf",
    "/export-docx",
    "/export-ai-pdf",
    "/export-plag-pdf",
    "/export-cited-docx",
    "/export-trust-pdf",
    "/export-trust-docx",
    "/export/pdf",
    "/export/excel",
)


def resolve_feature_slug_from_path(path: str) -> Optional[str]:
    p = (path or "").lower()
    for prefix, slug in _PATH_TO_FEATURE_SLUG:
        if p.startswith(prefix):
            return slug
    return None


def _is_usage_counted_request(method: str, path: str) -> bool:
    if method.upper() not in {"POST", "PUT", "PATCH"}:
        return False
    p = (path or "").lower().rstrip("/")
    if any(p.endswith(sfx) for sfx in _EXPORT_SUFFIXES):
        return False
    return True


def require_subscription(
    request: Request,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> User:
    path = request.url.path
    slug = resolve_feature_slug_from_path(path)
    feat: Optional[Feature] = (
        db.query(Feature).filter(Feature.slug == slug).first() if slug else None
    )

    # 1. Admin Service Enable / Disable switch
    if feat and not feat.is_enabled:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail=f"{feat.name} is currently disabled by the administrator.",
        )

    # 2. Per-module Free vs Paid Subscription check
    requires_paid = True if feat is None else bool(feat.is_protected)
    if requires_paid and is_subscription_enforced(db):
        active_sub, has_expired = refresh_user_subscriptions(db, user.id)
        if not active_sub:
            if has_expired:
                raise HTTPException(
                    status_code=status.HTTP_402_PAYMENT_REQUIRED,
                    detail="Your subscription has ended. Please subscribe again.",
                )
            raise HTTPException(
                status_code=status.HTTP_402_PAYMENT_REQUIRED,
                detail=f"An active subscription is required to access {feat.name if feat else 'this feature'}.",
            )

    # 3. Admin per-user daily usage limit (counted on mutating action calls, never exports/GETs)
    if feat and feat.daily_limit and feat.daily_limit > 0 and _is_usage_counted_request(request.method, path):
        today = utcnow().strftime("%Y-%m-%d")
        rec = (
            db.query(FeatureUsageDaily)
            .filter(
                FeatureUsageDaily.user_id == user.id,
                FeatureUsageDaily.feature_slug == feat.slug,
                FeatureUsageDaily.usage_date == today,
            )
            .first()
        )
        if rec and rec.usage_count >= feat.daily_limit:
            raise HTTPException(
                status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                detail=(
                    f"Daily usage limit reached for {feat.name} "
                    f"({feat.daily_limit}/{feat.daily_limit} uses today). Please try again tomorrow."
                ),
            )
        if not rec:
            rec = FeatureUsageDaily(
                user_id=user.id,
                feature_slug=feat.slug,
                usage_date=today,
                usage_count=1,
            )
            db.add(rec)
        else:
            rec.usage_count += 1
        db.commit()

    return user


def get_current_user_or_admin(
    payload: dict = Depends(_get_token_payload),
    db: Session = Depends(get_db),
) -> dict:
    role = payload.get("role")
    sub = payload.get("sub")
    if role == "admin":
        admin = db.query(AdminAccount).filter(AdminAccount.id == int(sub)).first()
        if not admin or not admin.is_active:
            raise HTTPException(status_code=401, detail="Admin not found.")
        return {"role": "admin", "admin": admin, "user": None}
    if role == "user":
        user = db.query(User).filter(User.id == int(sub)).first()
        if not user or user.is_blocked:
            raise HTTPException(status_code=403, detail="User access denied.")
        return {"role": "user", "user": user, "admin": None}
    raise HTTPException(status_code=403, detail="Invalid role.")
