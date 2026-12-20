"""Shree AI Assistant backend service.

Supports:
- Admin DB-configured LLM providers (encrypted via Fernet) OR .env fallback:
  OpenAI, Anthropic, Gemini, Groq, Ollama.
- Validated, safe software tool execution layer (navigation, DilutionXpert & DrugXpert calc helpers).
- Honest status reporting when no LLM API key is configured (NEVER pretends an LLM responded).
"""
from typing import Any, Dict, List, Optional, Tuple

import httpx
from sqlalchemy.orm import Session

from app.config.settings import settings
from app.core.database import logger
from app.models.models import AppConfig, Feature, Polymer, Solvent
from app.scientific.dilution import analyze_scientific_question
from app.scientific.drugxpert import calculate_ra
from app.security.crypto import decrypt_secret, mask_secret

# Strict allow-list of navigation intents (NO arbitrary commands, SQL, or code exec)
NAVIGATION_TARGETS = {
    "dilutionxpert": ("/features/dilutionxpert", "DilutionXpert"),
    "dilution": ("/features/dilutionxpert", "DilutionXpert"),
    "drugxpert": ("/features/drugxpert", "DrugXpert"),
    "drug": ("/features/drugxpert", "DrugXpert"),
    "review": ("/features/review-writing-xpert", "ReviewWritingXpert"),
    "research": ("/features/research-writing-xpert", "ResearchWritingXpert"),
    "book chapter": ("/features/book-chapter-writing-xpert", "Book Chapter Writing Xpert"),
    "thesis": ("/features/thesis-writing-xpert", "ThesisWritingXpert"),
    "diagram": ("/features/diagram-xpert", "DiagramXpert"),
    "reference": ("/features/reference-xpert", "ReferenceXpert"),
    "plag": ("/features/ai-plag-xpert", "AI & Plag Xpert"),
    "paper reading": ("/features/paper-reading-xpert", "PaperReadingXpert"),
    "paperreading": ("/features/paper-reading-xpert", "PaperReadingXpert"),
    "paper setting": ("/features/paper-setting-xpert", "PaperSettingXpert"),
    "papersetting": ("/features/paper-setting-xpert", "PaperSettingXpert"),
    "developer": ("/features/about-developers", "About the developers"),
    "help desk": ("/help-desk", "Help desk"),
    "reviews": ("/reviews", "Reviews & comments"),
    "dashboard": ("/dashboard", "Dashboard"),
    "profile": ("/profile", "Profile"),
    "subscription": ("/subscription", "Subscription"),
    "shree": ("/features/shree-ai-assistant", "Shree AI Assistant"),
}

DEFAULT_MODELS = {
    "openai": "gpt-4o-mini",
    "anthropic": "claude-3-5-sonnet-20241022",
    "gemini": "gemini-1.5-flash",
    "groq": "openai/gpt-oss-120b",
    "openrouter": "openai/gpt-4o-mini",
    "ollama": "llama3.1",
}


def resolve_ai_config(db: Session) -> Dict[str, Any]:
    """Resolve effective LLM configuration: Admin DB settings override .env settings."""
    cfg_row = db.query(AppConfig).filter(AppConfig.key == "ai_settings").first()
    db_cfg = cfg_row.value_json if (cfg_row and isinstance(cfg_row.value_json, dict)) else {}

    provider = (db_cfg.get("provider") or "none").lower().strip()
    source = "admin_db"
    api_key = decrypt_secret(db_cfg.get("api_key_enc") or "")
    model = (db_cfg.get("model") or "").strip()
    base_url = (db_cfg.get("base_url") or "").strip()
    temperature = float(db_cfg.get("temperature", 0.3))
    max_tokens = int(db_cfg.get("max_tokens", 1024))

    # Fall back to .env only if admin DB provider is not explicitly configured
    if provider == "none" and settings.ai_configured:
        provider = (settings.AI_PROVIDER or "none").lower().strip()
        source = "env"
        if provider == "openai":
            api_key = settings.OPENAI_API_KEY
            model = model or settings.OPENAI_MODEL
        elif provider == "anthropic":
            api_key = settings.ANTHROPIC_API_KEY
            model = model or settings.ANTHROPIC_MODEL
        elif provider == "gemini":
            api_key = settings.GEMINI_API_KEY
            model = model or settings.GEMINI_MODEL
        elif provider == "groq":
            api_key = settings.GROQ_API_KEY
            model = model or settings.GROQ_MODEL
            base_url = base_url or "https://api.groq.com/openai/v1"
        elif provider == "openrouter":
            api_key = settings.OPENROUTER_API_KEY
            model = model or settings.OPENROUTER_MODEL
            base_url = base_url or "https://openrouter.ai/api/v1"
        elif provider == "ollama":
            base_url = base_url or settings.OLLAMA_BASE_URL
            model = model or settings.OLLAMA_MODEL

    if provider in DEFAULT_MODELS and not model:
        model = DEFAULT_MODELS[provider]
    if provider == "groq" and not base_url:
        base_url = "https://api.groq.com/openai/v1"
    if provider == "openrouter" and not base_url:
        base_url = "https://openrouter.ai/api/v1"
    if provider == "ollama" and not base_url:
        base_url = settings.OLLAMA_BASE_URL or "http://localhost:11434"

    connected = False
    if provider in {"openai", "anthropic", "gemini", "groq", "openrouter"}:
        connected = bool(api_key)
    elif provider == "ollama":
        connected = bool(base_url)

    return {
        "provider": provider,
        "model": model,
        "base_url": base_url,
        "api_key": api_key,
        "api_key_masked": mask_secret(api_key),
        "api_key_configured": bool(api_key),
        "temperature": temperature,
        "max_tokens": max_tokens,
        "connected": connected,
        "source": source if connected else "none",
    }


def detect_and_validate_tool_calls(
    message: str,
    db: Session,
    feature_context: Optional[str] = None,
    context_data: Optional[Dict[str, Any]] = None,
) -> Tuple[List[Dict[str, Any]], List[str]]:
    tool_calls: List[Dict[str, Any]] = []
    notes: List[str] = []
    ml = message.lower().strip()

    if any(ml.startswith(prefix) for prefix in ("open ", "go to ", "navigate to ", "launch ", "switch to ")):
        for kw, (route, label) in NAVIGATION_TARGETS.items():
            if kw in ml:
                tool_calls.append({"tool": "navigate", "route": route, "label": label, "validated": True})
                notes.append(f"Opening **{label}** (`{route}`).")
                break

    if ("ra" in ml or "hsp" in ml or "compatib" in ml or "solvent" in ml) and context_data:
        pol = context_data.get("polymer")
        sol = context_data.get("solvent")
        if isinstance(pol, dict) and isinstance(sol, dict) and all(k in pol for k in ("delta_d", "delta_p", "delta_h")) and all(k in sol for k in ("delta_d", "delta_p", "delta_h")):
            calc = calculate_ra(
                float(pol["delta_d"]), float(pol["delta_p"]), float(pol["delta_h"]),
                float(sol["delta_d"]), float(sol["delta_p"]), float(sol["delta_h"]),
                float(pol["ro"]) if pol.get("ro") is not None else None,
            )
            tool_calls.append({"tool": "calculate_hsp_ra", "validated": True, "result": calc})
            notes.append(
                f"HSP Ra Calculation for **{pol.get('name', 'Polymer')}** & **{sol.get('name', 'Solvent')}**:\n"
                f"- Formula: `{calc['formula_used']}`\n"
                f"- ΔδD = {calc['delta_d_diff']}, ΔδP = {calc['delta_p_diff']}, ΔδH = {calc['delta_h_diff']}\n"
                f"- **Ra = {calc['ra']} MPa^0.5** ({calc['compatibility_level']})\n"
                f"- {calc['interpretation']}"
            )

    if any(k in ml for k in ("dilution", "stock", "c1", "c2", "lod", "loq", "calibration", "accuracy", "precision", "robustness")):
        analysis = analyze_scientific_question(message)
        if analysis.get("auto_calculation"):
            ac = analysis["auto_calculation"]
            tool_calls.append({"tool": "calculate_dilution", "validated": True, "result": ac})
            notes.append(
                f"**Dilution Calculation Verified** (`{ac['formula_used']}`):\n"
                f"- C1 = {ac['initial_conc']} {ac['conc_unit']}, V1 = {ac['initial_vol']} {ac['vol_unit']}\n"
                f"- C2 = {ac['final_conc']} {ac['conc_unit']}, V2 = {ac['final_vol']} {ac['vol_unit']}\n"
                f"- Dilution Factor = **{ac['dilution_factor']}×**, Diluent ≈ **{ac['diluent_vol']} {ac['vol_unit']}**\n"
                f"- {ac['stock_preparation_note']}"
            )

    return tool_calls, notes


def _build_local_assistant_reply(
    message: str,
    db: Session,
    feature_context: Optional[str],
    context_data: Optional[Dict[str, Any]],
    tool_notes: List[str],
) -> str:
    if tool_notes:
        return "\n\n".join(tool_notes)

    ml = message.lower()
    if feature_context:
        feat = db.query(Feature).filter(Feature.slug == feature_context).first()
        if feat and feat.briefing and any(k in ml for k in ("guide", "help", "how", "explain this feature", "what does")):
            b = feat.briefing
            return (
                f"**Guide to {feat.name}:**\n"
                f"- **What it does:** {b.what_it_does}\n"
                f"- **Scientific purpose:** {b.scientific_purpose}\n"
                f"- **Inputs:** {b.input_requirements}\n"
                f"- **Outputs:** {b.output_description}\n"
                f"- **Use case:** {b.research_use_case}"
            )

    if any(k in ml for k in ("stock preparation", "c1v1", "dilution")):
        return (
            "**Stock Preparation & Dilution Guide:**\n"
            "Use **C₁V₁ = C₂V₂** (`DF = C₁/C₂ = V₂/V₁`).\n"
            "Example command: *\"Calculate dilution C1=1000 C2=25 V2=50\"*."
        )

    if any(k in ml for k in ("solvent compatibility", "hansen", "hsp", "ra calculation")):
        p_count = db.query(Polymer).count()
        s_count = db.query(Solvent).count()
        return (
            "**Hansen Solubility Parameter (HSP) & Ra Calculation Guide:**\n"
            "`Ra = √[4(δD_polymer − δD_solvent)² + (δP_polymer − δP_solvent)² + (δH_polymer − δH_solvent)²]`\n"
            f"Live database: **{p_count} polymers** and **{s_count} solvents**. "
            "When Ro is published, `RED = Ra / Ro < 1.0` indicates inside the Hansen solubility sphere."
        )

    if "explain this graph" in ml or "calibration" in ml:
        return (
            "**UV Calibration Curve Interpretation:**\n"
            "Beer–Lambert law: `A = m·C + b`. Slope (`m`) = sensitivity; Intercept (`b`) ≈ 0; "
            "`R² ≥ 0.995` generally acceptable (`≥ 0.999` excellent); `LOD = 3.3σ/S`, `LOQ = 10σ/S`."
        )

    if any(k in ml for k in ("lod", "loq")):
        return "**ICH Q2(R2) LOD & LOQ:** `LOD = 3.3 × σ / S`, `LOQ = 10 × σ / S`."

    if any(k in ml for k in ("this research result", "explain result")) and context_data:
        return (
            f"Active context keys from `{feature_context or 'workspace'}`: {', '.join(list(context_data.keys())[:10])}. "
            "Configure an LLM API key inside Admin Control Panel → LLM & API Keys for narrative interpretation."
        )

    return (
        "Shree AI is running in **local deterministic scientific mode** because no LLM API key is configured. "
        "Administrators can configure OpenAI, Anthropic, Gemini, Groq, or Ollama directly from **Admin Console → LLM & API Keys**.\n\n"
        "Working offline commands: *\"Open DilutionXpert\"*, *\"Open DrugXpert\"*, *\"Calculate C1=1000 C2=20 V2=50\"*, *\"Explain LOD and LOQ\"*."
    )


async def _call_llm_provider(cfg: Dict[str, Any], sys_prompt: str, history: List[Dict[str, str]], message: str) -> str:
    provider = cfg["provider"]
    model = cfg["model"]
    api_key = cfg["api_key"]
    temp = cfg["temperature"]
    max_tokens = cfg["max_tokens"]

    if provider in {"openai", "groq", "openrouter"}:
        default_base = (
            "https://openrouter.ai/api/v1"
            if provider == "openrouter"
            else ("https://api.groq.com/openai/v1" if provider == "groq" else "https://api.openai.com/v1")
        )
        base = (cfg["base_url"] or default_base).rstrip("/")
        msgs = [{"role": "system", "content": sys_prompt}] + history[-10:] + [{"role": "user", "content": message}]
        payload: Dict[str, Any] = {
            "model": model,
            "messages": msgs,
            "temperature": temp,
            "max_tokens": max(max_tokens, 2048) if (provider in {"groq", "openrouter"} and ("gpt-oss" in model or "r1" in model.lower())) else max_tokens,
        }
        headers = {"Authorization": f"Bearer {api_key}"}
        if provider == "openrouter":
            headers["HTTP-Referer"] = settings.FRONTEND_URL
            headers["X-Title"] = settings.APP_NAME
        async with httpx.AsyncClient(timeout=35.0) as client:
            r = await client.post(
                f"{base}/chat/completions",
                headers=headers,
                json=payload,
            )
            if r.status_code >= 400:
                logger.error("Provider %s (%s) returned HTTP %s: %s", provider, model, r.status_code, r.text[:400])
            r.raise_for_status()
            choice = r.json()["choices"][0]["message"]
            return (choice.get("content") or "").strip() or (choice.get("reasoning") or "").strip()

    if provider == "anthropic":
        msgs = history[-10:] + [{"role": "user", "content": message}]
        async with httpx.AsyncClient(timeout=30.0) as client:
            r = await client.post(
                "https://api.anthropic.com/v1/messages",
                headers={"x-api-key": api_key, "anthropic-version": "2023-06-01"},
                json={"model": model, "max_tokens": max_tokens, "system": sys_prompt, "messages": msgs},
            )
            r.raise_for_status()
            return r.json()["content"][0]["text"]

    if provider == "gemini":
        url = f"https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent"
        async with httpx.AsyncClient(timeout=30.0) as client:
            r = await client.post(
                url,
                params={"key": api_key},
                json={
                    "system_instruction": {"parts": [{"text": sys_prompt}]},
                    "contents": [{"parts": [{"text": message}]}],
                },
            )
            r.raise_for_status()
            return r.json()["candidates"][0]["content"]["parts"][0]["text"]

    if provider == "ollama":
        base = (cfg["base_url"] or "http://localhost:11434").rstrip("/")
        msgs = [{"role": "system", "content": sys_prompt}] + history[-10:] + [{"role": "user", "content": message}]
        async with httpx.AsyncClient(timeout=45.0) as client:
            r = await client.post(
                f"{base}/api/chat",
                json={"model": model, "messages": msgs, "stream": False},
            )
            r.raise_for_status()
            return r.json()["message"]["content"]

    raise ValueError(f"Unsupported AI provider: {provider}")


async def test_ai_connection(db: Session) -> Dict[str, Any]:
    cfg = resolve_ai_config(db)
    if not cfg["connected"]:
        return {
            "ok": False,
            "provider": cfg["provider"],
            "model": cfg["model"],
            "message": "No LLM provider/API key is currently configured.",
        }
    try:
        reply = await _call_llm_provider(cfg, "Respond with exactly: OK", [], "Ping")
        return {
            "ok": True,
            "provider": cfg["provider"],
            "model": cfg["model"],
            "message": f"Connected successfully to {cfg['provider']} ({cfg['model']}). Sample reply: {reply[:80]}",
        }
    except Exception as exc:
        logger.error("LLM test probe failed (%s): %s", cfg["provider"], type(exc).__name__)
        return {
            "ok": False,
            "provider": cfg["provider"],
            "model": cfg["model"],
            "message": f"Connection failed ({type(exc).__name__}). Verify API key, model name, and outbound network access.",
        }


async def generate_shree_response(
    message: str,
    db: Session,
    history: List[Dict[str, str]],
    feature_context: Optional[str] = None,
    context_data: Optional[Dict[str, Any]] = None,
) -> Dict[str, Any]:
    tool_calls, tool_notes = detect_and_validate_tool_calls(message, db, feature_context, context_data)
    cfg = resolve_ai_config(db)

    if not cfg["connected"]:
        reply = _build_local_assistant_reply(message, db, feature_context, context_data, tool_notes)
        return {
            "reply": reply,
            "provider": "local_deterministic",
            "model": "science-xpert-local-tools",
            "llm_connected": False,
            "tool_calls": tool_calls,
            "status": "ok",
            "note": "External LLM provider is not configured. Using local verified scientific tools.",
        }

    sys_prompt = (
        "You are Shree AI Assistant, the scientific research companion inside Science Xpert.AI. "
        "Be accurate, concise, and scientifically rigorous. NEVER fabricate citations, DOIs, or experimental results. "
        "Use exact formulas: C1*V1=C2*V2, Ra = sqrt[4*(dD_p-dD_s)^2+(dP_p-dP_s)^2+(dH_p-dH_s)^2], LOD=3.3*sigma/S, LOQ=10*sigma/S. "
    )
    if feature_context:
        sys_prompt += f"\nActive module: {feature_context}."
    if context_data:
        sys_prompt += f"\nControlled module data: {str(context_data)[:1500]}"
    if tool_notes:
        sys_prompt += "\nValidated backend tool outputs (trust these exact numbers):\n" + "\n".join(tool_notes)

    try:
        text = await _call_llm_provider(cfg, sys_prompt, history, message)
        return {
            "reply": text,
            "provider": cfg["provider"],
            "model": cfg["model"],
            "llm_connected": True,
            "tool_calls": tool_calls,
            "status": "ok",
        }
    except Exception as exc:
        logger.error("Shree AI provider (%s) error: %s", cfg["provider"], str(exc))
        fallback = _build_local_assistant_reply(message, db, feature_context, context_data, tool_notes)
        return {
            "reply": (
                f"⚠️ Configured AI provider (`{cfg['provider']}`) failed to respond ({type(exc).__name__}). "
                "I did NOT fabricate an LLM answer.\n\n" + fallback
            ),
            "provider": cfg["provider"],
            "model": cfg["model"],
            "llm_connected": False,
            "tool_calls": tool_calls,
            "status": "provider_error",
            "error": type(exc).__name__,
        }
