from typing import Any, Dict, List, Optional

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy import func
from sqlalchemy.orm import Session

from app.ai.shree_service import generate_shree_response, resolve_ai_config
from app.api.public import DEFAULT_VOICE
from app.config.settings import settings
from app.core.database import get_db
from app.models.models import AIConversation, AIMessage, AIUsageRecord, AppConfig, User
from app.security.auth import as_utc
from app.security.deps import require_subscription

router = APIRouter(prefix="/shree", tags=["Shree AI Assistant"])


class ShreeChatRequest(BaseModel):
    message: str = Field(..., min_length=1, max_length=4000)
    conversation_id: Optional[int] = None
    feature_context: Optional[str] = None
    context_data: Optional[Dict[str, Any]] = None


@router.get("/status")
def shree_status(db: Session = Depends(get_db)):
    cfg = resolve_ai_config(db)
    vrow = db.query(AppConfig).filter(AppConfig.key == "voice_settings").first()
    voice = dict(DEFAULT_VOICE)
    if vrow and isinstance(vrow.value_json, dict):
        voice.update(vrow.value_json)
    return {
        "ai_provider": cfg["provider"],
        "ai_model": cfg["model"],
        "config_source": cfg["source"],
        "llm_connected": cfg["connected"],
        "mode": "external_llm" if cfg["connected"] else "local_deterministic",
        "voice_enabled": bool(voice.get("voice_enabled", True)),
        "wake_word_enabled": bool(voice.get("voice_enabled", True) and voice.get("wake_word_enabled", True)),
        "capabilities": [
            "Scientific workflow guidance across all 15 features",
            "Live DilutionXpert C1V1=C2V2 calculations",
            "Live DrugXpert HSP Ra calculations",
            "Safe validated navigation commands",
            "Browser Web Speech voice conversation (admin controlled)",
        ],
        "wake_word": (
            "Hey Shree (active when microphone listening is enabled in browser)"
            if voice.get("voice_enabled") and voice.get("wake_word_enabled")
            else "Disabled by Administrator"
        ),
    }


@router.get("/conversations")
def list_conversations(user: User = Depends(require_subscription), db: Session = Depends(get_db)):
    rows = (
        db.query(AIConversation)
        .filter(AIConversation.user_id == user.id)
        .order_by(AIConversation.updated_at.desc())
        .limit(40)
        .all()
    )
    return [
        {
            "id": c.id,
            "title": c.title,
            "active_feature": c.active_feature,
            "message_count": db.query(func.count(AIMessage.id)).filter(AIMessage.conversation_id == c.id).scalar() or 0,
            "updated_at": as_utc(c.updated_at).isoformat(),
        }
        for c in rows
    ]


@router.delete("/conversations/{conv_id}")
def delete_conversation(conv_id: int, user: User = Depends(require_subscription), db: Session = Depends(get_db)):
    conv = db.query(AIConversation).filter(AIConversation.id == conv_id, AIConversation.user_id == user.id).first()
    if not conv:
        raise HTTPException(status_code=404, detail="Conversation not found.")
    db.delete(conv)
    db.commit()
    return {"message": "Conversation deleted."}


@router.delete("/conversations")
def clear_all_conversations(user: User = Depends(require_subscription), db: Session = Depends(get_db)):
    rows = db.query(AIConversation).filter(AIConversation.user_id == user.id).all()
    count = len(rows)
    for r in rows:
        db.delete(r)
    db.commit()
    return {"message": f"Deleted {count} conversation(s).", "deleted_count": count}


@router.get("/conversations/{conv_id}/messages")
def get_conversation_messages(conv_id: int, user: User = Depends(require_subscription), db: Session = Depends(get_db)):
    conv = db.query(AIConversation).filter(AIConversation.id == conv_id, AIConversation.user_id == user.id).first()
    if not conv:
        raise HTTPException(status_code=404, detail="Conversation not found.")
    msgs = db.query(AIMessage).filter(AIMessage.conversation_id == conv.id).order_by(AIMessage.id.asc()).all()
    return [
        {
            "id": m.id,
            "role": m.role,
            "content": m.content,
            "feature_context": m.feature_context,
            "tool_calls": m.tool_calls_json or [],
            "provider": m.provider,
            "created_at": as_utc(m.created_at).isoformat(),
        }
        for m in msgs
    ]


@router.post("/chat")
async def shree_chat(
    data: ShreeChatRequest,
    user: User = Depends(require_subscription),
    db: Session = Depends(get_db),
):
    conv = None
    if data.conversation_id:
        conv = db.query(AIConversation).filter(AIConversation.id == data.conversation_id, AIConversation.user_id == user.id).first()
    if not conv:
        conv = AIConversation(
            user_id=user.id,
            title=data.message.strip()[:80],
            active_feature=data.feature_context,
        )
        db.add(conv)
        db.flush()

    prev = (
        db.query(AIMessage)
        .filter(AIMessage.conversation_id == conv.id)
        .order_by(AIMessage.id.asc())
        .all()
    )
    history = [{"role": m.role, "content": m.content} for m in prev if m.role in {"user", "assistant"}]

    db.add(AIMessage(conversation_id=conv.id, role="user", content=data.message.strip(), feature_context=data.feature_context))
    db.flush()

    result = await generate_shree_response(
        message=data.message.strip(),
        db=db,
        history=history,
        feature_context=data.feature_context,
        context_data=data.context_data,
    )

    ai_msg = AIMessage(
        conversation_id=conv.id,
        role="assistant",
        content=result["reply"],
        feature_context=data.feature_context,
        tool_calls_json=result.get("tool_calls", []),
        provider=result.get("provider"),
    )
    db.add(ai_msg)
    db.add(
        AIUsageRecord(
            user_id=user.id,
            provider=result.get("provider", "unknown"),
            model=result.get("model"),
            feature_context=data.feature_context,
            prompt_chars=len(data.message),
            response_chars=len(result["reply"]),
            status=result.get("status", "ok"),
            error_message=result.get("error"),
        )
    )
    db.commit()

    return {
        "conversation_id": conv.id,
        **result,
    }
