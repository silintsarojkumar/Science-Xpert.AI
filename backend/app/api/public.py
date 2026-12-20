from pathlib import Path

from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import FileResponse
from sqlalchemy import func
from sqlalchemy.orm import Session

from app.core.database import ensure_upload_dir, get_db
from app.models.models import (
    AppConfig,
    DeveloperProfile,
    Feature,
    Polymer,
    SoftwareMessage,
    Solvent,
    User,
    UserLoginRecord,
)

router = APIRouter(prefix="/public", tags=["Public & Dashboard Metadata"])


DEFAULT_SEO = {
    "site_title": "Science Xpert.AI — Pharmaceutical & Scientific Research Workbench",
    "title_template": "%s | Science Xpert.AI",
    "meta_description": "Precision analytical chemistry, DilutionXpert ICH Q2(R2) method validation, DrugXpert Hansen Solubility Parameters (Ra), academic writing workspaces, and Shree AI Assistant.",
    "meta_keywords": "Science Xpert.AI, pharmaceutical research software, DilutionXpert, DrugXpert, Hansen solubility parameters, Ra calculator, UV calibration curve, ICH Q2 R2 validation",
    "author": "Anmol Rajan",
    "canonical_base_url": "http://localhost:3000",
    "robots_index": True,
    "robots_follow": True,
    "og_title": "Science Xpert.AI — Scientific Research & Formulation Platform",
    "og_description": "Unified pharmaceutical research workstation with validated DilutionXpert calculations, DrugXpert HSP screening, academic writing studios, and Shree AI.",
    "og_image_url": "",
    "twitter_card": "summary_large_image",
    "google_site_verification": "",
    "bing_site_verification": "",
    "organization_name": "Science Xpert.AI",
    "application_category": "ScientificApplication",
    "sitemap_enabled": True,
}

DEFAULT_VOICE = {
    "voice_enabled": True,
    "welcome_voice_enabled": True,
    "wake_word_enabled": True,
    "spoken_replies_enabled": True,
    "welcome_template": "Welcome {name} to the Science Xpert.AI.",
    "speech_rate": 0.98,
    "speech_pitch": 1.05,
    "preferred_gender": "female",
}


@router.get("/dashboard-summary")
def get_dashboard_summary(db: Session = Depends(get_db)):
    total_users = db.query(func.count(User.id)).scalar() or 0
    total_visits = db.query(func.count(UserLoginRecord.id)).scalar() or 0
    polymer_count = db.query(func.count(Polymer.id)).scalar() or 0
    solvent_count = db.query(func.count(Solvent.id)).scalar() or 0
    active_messages = (
        db.query(SoftwareMessage)
        .filter(SoftwareMessage.is_active == True)  # noqa: E712
        .order_by(SoftwareMessage.created_at.desc())
        .all()
    )
    theme_cfg = db.query(AppConfig).filter(AppConfig.key == "theme_settings").first()
    sub_cfg = db.query(AppConfig).filter(AppConfig.key == "subscription_settings").first()

    return {
        "total_registered_users": total_users,
        "total_user_visits": total_visits,
        "polymer_count": polymer_count,
        "solvent_count": solvent_count,
        "subscription_enabled": bool(sub_cfg.value_json.get("enabled", False)) if sub_cfg and isinstance(sub_cfg.value_json, dict) else False,
        "theme": theme_cfg.value_json if theme_cfg else {"theme_name": "Navy Blue 3D"},
        "messages": [
            {
                "id": m.id,
                "title": m.title,
                "content": m.content,
                "message_type": m.message_type,
                "created_at": m.created_at.isoformat() if m.created_at else None,
            }
            for m in active_messages
        ],
    }


@router.get("/seo")
def get_public_seo(db: Session = Depends(get_db)):
    cfg = db.query(AppConfig).filter(AppConfig.key == "seo_settings").first()
    data = dict(DEFAULT_SEO)
    if cfg and isinstance(cfg.value_json, dict):
        data.update(cfg.value_json)
    return data


@router.get("/voice-settings")
def get_public_voice_settings(db: Session = Depends(get_db)):
    cfg = db.query(AppConfig).filter(AppConfig.key == "voice_settings").first()
    data = dict(DEFAULT_VOICE)
    if cfg and isinstance(cfg.value_json, dict):
        data.update(cfg.value_json)
    return data


@router.get("/features")
def list_features(db: Session = Depends(get_db)):
    features = (
        db.query(Feature)
        .order_by(Feature.display_order.asc(), Feature.id.asc())
        .all()
    )
    return [
        {
            "id": f.id,
            "slug": f.slug,
            "name": f.name,
            "display_order": f.display_order,
            "route": f.route,
            "icon": f.icon,
            "is_enabled": f.is_enabled,
            "is_core": f.is_core,
            "is_protected": f.is_protected,
            "daily_limit": f.daily_limit,
            "category": f.category,
            "briefing": {
                "what_it_does": f.briefing.what_it_does if f.briefing else "",
                "scientific_purpose": f.briefing.scientific_purpose if f.briefing else "",
                "input_requirements": f.briefing.input_requirements if f.briefing else "",
                "output_description": f.briefing.output_description if f.briefing else "",
                "research_use_case": f.briefing.research_use_case if f.briefing else "",
            },
        }
        for f in features
    ]


@router.get("/developers")
def list_developers(db: Session = Depends(get_db)):
    devs = db.query(DeveloperProfile).order_by(DeveloperProfile.display_order.asc()).all()
    return [
        {
            "id": d.id,
            "name": d.name,
            "software_developed": d.software_developed,
            "role_title": d.role_title,
            "organization": d.organization,
            "email": d.email,
            "bio": d.bio,
            "photo_url": f"/api/v1/public/developers/photo/{d.photo_filename}" if d.photo_filename else None,
        }
        for d in devs
    ]


@router.get("/developers/photo/{filename}")
def get_developer_photo(filename: str):
    safe = Path(filename).name
    path = ensure_upload_dir() / "developers" / safe
    if not path.is_file():
        raise HTTPException(status_code=404, detail="Developer photograph not found.")
    return FileResponse(path)


@router.get("/payment-qr/{filename}")
def get_payment_qr(filename: str):
    safe = Path(filename).name
    path = ensure_upload_dir() / "qr" / safe
    if not path.is_file():
        raise HTTPException(status_code=404, detail="Payment QR image not found.")
    return FileResponse(path)
