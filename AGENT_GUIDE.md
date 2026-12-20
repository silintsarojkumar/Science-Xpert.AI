# AGENT_GUIDE.md — Science Xpert.AI Developer & AI Agent Handbook

Read this file **first** before modifying, extending, debugging, or deploying **Science Xpert.AI** (`S:\Pharmaaaa`). It contains the exact architecture, database schema, security rules, commands, and hard-won gotchas.

---

## 1. Architecture Overview

| Layer | Stack | Local URL | Production Target |
| --- | --- | --- | --- |
| **Frontend** | Next.js `14.2.35` (App Router, TypeScript, Tailwind CSS, Recharts) | `http://127.0.0.1:3000` | **Vercel** (`Root Directory: frontend`) |
| **Backend** | FastAPI + SQLAlchemy 2.0 + Pydantic v2 + Uvicorn (Python 3.12) | `http://127.0.0.1:8000` | **Render Web Service** (`Root Directory: backend`) |
| **Database** | SQLite locally (`backend/science_xpert.db`), PostgreSQL in production (`psycopg2-binary`) | SQLite file | **Render PostgreSQL** (`DATABASE_URL`) |
| **Uploads** | Local disk (`UPLOAD_DIR=./uploads`: `qr/`, `developers/`, `papers/`, `exports/`, `plag/`) | `backend/uploads/` | Render Persistent Disk (`/var/data/uploads`) |

- **Next.js API Proxy:** `frontend/next.config.js` rewrites `/api/v1/:path*` to `BACKEND_PROXY_URL` (default `http://127.0.0.1:8000`) with `experimental.proxyTimeout = 120000`. On Vercel, setting `NEXT_PUBLIC_API_URL=https://<render-app>.onrender.com/api/v1` directly avoids serverless proxy timeouts for large PDF/AI requests.

---

## 2. Repository Map

```text
S:\Pharmaaaa\
├── AGENT_GUIDE.md                   # This file — read first
├── CHANGELOG.md                     # Feature & fix history
├── render.yaml                      # Render Blueprint (FastAPI + PostgreSQL)
├── .env.example                     # Safe env template (no real secrets)
├── docs/
│   ├── VERCEL_RENDER_DEPLOYMENT.md  # Step-by-step Render + Vercel guide
│   ├── DEPLOYMENT_AND_BACKUP.md     # General backup & Docker notes
│   └── PRODUCTION_CHECKLIST.md      # Pre-launch security checklist
├── backend/
│   ├── requirements.txt             # Python deps (includes psycopg2-binary)
│   ├── Procfile / runtime.txt       # Render startup & Python 3.12 pin
│   ├── app/
│   │   ├── main.py                  # FastAPI app, CORS, security headers, lifespan seed
│   │   ├── config/settings.py       # Pydantic Settings env loader
│   │   ├── core/database.py         # SQLAlchemy engine (postgres:// auto-rewrite + SQLite pragma)
│   │   ├── core/seed.py             # Idempotent schema create, column migrations & seeds
│   │   ├── models/models.py         # All SQLAlchemy ORM models
│   │   ├── security/
│   │   │   ├── auth.py              # JWT, bcrypt, rate_limiter, utcnow/as_utc
│   │   │   ├── crypto.py            # Fernet secret encryption (encrypt_secret/decrypt_secret/mask_secret)
│   │   │   └── deps.py              # Auth, RBAC, and unified require_subscription (disable + free/paid + daily limit)
│   │   ├── scientific/
│   │   │   ├── dilution.py          # C1V1=C2V2, UV linear regression, ICH Q2(R2) stats
│   │   │   ├── drugxpert.py         # Hansen Ra/RED, Drug-Polymer ranking, Combined Solubility
│   │   │   └── text_tools.py        # Citations, heuristic AI/Plag engine, PDF parsing
│   │   ├── services/
│   │   │   ├── shree_service.py     # Multi-provider LLM router (OpenAI, Anthropic, Gemini, Groq, OpenRouter, Ollama)
│   │   │   ├── export_service.py    # ReportLab PDF & OpenPyXL Excel builders
│   │   │   └── email_service.py     # Optional SMTP helper
│   │   └── api/
│   │       ├── auth.py              # User/Admin register, login, verify email, password reset
│   │       ├── public.py            # Public SEO, voice, features, developers, photos, QR
│   │       ├── subscriptions.py     # Plans, status, manual UPI payment submission
│   │       ├── support.py           # Help desk & Reviews submission
│   │       ├── admin.py             # Users, RBAC team, LLM/Search/Image/Voice keys, SEO, features, daily limits, devs, DB CRUD
│   │       ├── dilution.py          # DilutionXpert + UV PDF/XLSX/CSV import + exports
│   │       ├── drugxpert.py         # Drugs, Polymers, Solvents, Drug-Polymer Ra, Combined Solubility + Admin CRUD
│   │       ├── review_writing.py    # 10-stage Review Studio + shared Writing/TOC/Trust + DiagramXpert (AI Images + Cloudflare + Kroki.io)
│   │       ├── modules.py           # ReferenceXpert, Auto-Cite DOCX, AI & Plag dual reports, PaperReadingXpert RAG, access-status
│   │       ├── paper_setting.py     # Journal guidelines 100% PDF reader + OOXML .docx formatter + Trust Report
│   │       └── shree.py             # Shree AI Assistant + conversation history CRUD
│   └── tests/
│       └── test_science_xpert.py    # 27 end-to-end tests (isolated temp SQLite DB)
└── frontend/
    ├── vercel.json                  # Vercel Next.js config
    ├── next.config.js               # API rewrite proxy, proxyTimeout, X-Frame-Options: SAMEORIGIN
    ├── types/index.ts               # Shared TypeScript interfaces
    ├── lib/api.ts                   # apiFetch, downloadBlob, getToken("user"|"admin"), exportSvgElementToPng
    ├── contexts/
    │   ├── AuthContext.tsx          # User & Admin sessions, features list, refreshFeatures()
    │   ├── ShreeContext.tsx         # Voice config, userVoiceEnabled, effectiveVoiceEnabled, contextData
    │   └── ThemeContext.tsx         # 5 themes: ocean-cyan, navy-3d, midnight-slate, emerald-lab, clinical-light
    ├── components/
    │   ├── DashboardShell.tsx       # Sidebar (Free badge / Lock icon), topbar theme & voice toggles
    │   ├── SubscriptionGate.tsx     # Automatic disabled / subscription / daily_limit gate via /modules/access-status/{slug}
    │   └── AcademicWritingStudio.tsx # Shared 6-stage studio for Research, Book Chapter, Thesis
    └── app/
        ├── admin/page.tsx           # Full Admin Console (Users, RBAC, Keys, SEO, Voice, Modules/Limits, Devs, DB)
        └── features/                # All 15 module routes
```

---

## 3. Exact 15 Sidebar Modules & Access Rules

1. `dilutionxpert` (`/features/dilutionxpert`) — 4 tabs: Question Analysis (voice mic), Stock Prep (Primary/Secondary/Tertiary + Dilution Plan), UV Calibration (PDF/XLSX/CSV import + triplicate audit), Method Validation (15-column final table). *No About Developers tab here (removed per user request).*
2. `drugxpert` (`/features/drugxpert`) — 5 tabs: Drug–Polymer HSP, Compatible Solvents for Polymer, Combined Solubility Predictor (2/3 materials), Admin DB Control, About & Methodology.
3. `review-writing-xpert` (`/features/review-writing-xpert`) — 10-stage studio + manual PDF upload + paper-driven TOC + multi-source academic search.
4. `research-writing-xpert` (`/features/research-writing-xpert`) — uses `AcademicWritingStudio.tsx`.
5. `book-chapter-writing-xpert` (`/features/book-chapter-writing-xpert`) — uses `AcademicWritingStudio.tsx`.
6. `thesis-writing-xpert` (`/features/thesis-writing-xpert`) — uses `AcademicWritingStudio.tsx`.
7. `diagram-xpert` (`/features/diagram-xpert`) — 3 modes: **AI Image Generator** (Pollinations Flux free / **Cloudflare Workers AI** / OpenAI / HuggingFace / Gemini), **Kroki Studio (Free vector SVG/PNG)**, and **Editable Flowchart**.
8. `reference-xpert` (`/features/reference-xpert`) — PDF/DOCX analysis, 9 citation styles, **Auto-Cite Manuscript** + Word `.docx` with bordered cited-references `<w:tbl>`.
9. `ai-plag-xpert` (`/features/ai-plag-xpert`) — Separate AI Pattern Report + Separate Plagiarism/Similarity Report + separate PDFs (honest non-Turnitin disclaimers).
10. `paper-reading-xpert` (`/features/paper-reading-xpert`) — Split-screen RAG Studio: left original PDF iframe (authenticated blob URL) / paginated DOCX reader; right grounded RAG chat with clickable `[Page X]` citations.
11. `paper-setting-xpert` (`/features/paper-setting-xpert`) — 100% journal guideline PDF reader + OOXML `.docx` formatter + Proof Trust Report (`.pdf` & `.docx`).
12. `about-developers` (`/features/about-developers`) — Editable in Admin (`Prof. (Dr.) Ashish Baldi` + `Anmol Rajan` seeded with portraits).
13. `help-desk` (`/help-desk`)
14. `reviews-comments` (`/reviews`)
15. `shree-ai-assistant` (`/features/shree-ai-assistant`) — History list + delete + voice controls.

---

## 4. Database Key Tables & Idempotent Migrations

All tables auto-create via `Base.metadata.create_all(bind=engine)` inside `init_db_and_seed(db)` on backend startup:
- **Auth/Users:** `users`, `user_profiles`, `user_sessions`, `email_verification_tokens`, `password_reset_tokens`, `admin_accounts` (`admin_role`), `admin_login_records`, `audit_logs`.
- **Module Controls & Metering:** `features` (`is_enabled`, `is_protected`, `daily_limit`), `feature_briefings`, `feature_usage_daily` (`unique(user_id, feature_slug, usage_date)`).
- **Config (Fernet-encrypted secrets in `value_json`):** `app_config` keys: `subscription_settings`, `theme_settings`, `seo_settings`, `ai_settings`, `voice_settings`, `academic_search_settings`, `image_settings`.
- **DrugXpert:** `polymers`, `solvents`, `drug_hsp`, `solubility_materials`.
- **Content/Work:** `research_documents`, `scientific_analysis_records`, `reference_items`, `ai_conversations`, `ai_messages`, `ai_usage_records`, `developer_profiles`, `software_messages`, `help_desk_queries`, `reviews_comments`.
- **Billing:** `subscription_plans`, `subscriptions`, `payment_methods`, `payment_records`.

**Rule for schema changes:** Never rely on manual SQL alone. Add new columns idempotently using `inspect(engine).get_columns(...)` + `ALTER TABLE ...` in `backend/app/core/seed.py` (just like `admin_accounts.admin_role` and `features.daily_limit`).

---

## 5. Unified Access Control (`require_subscription`)

Every protected module endpoint uses `Depends(require_subscription)` in `backend/app/security/deps.py`:
1. Maps `request.url.path` → `feature_slug`.
2. **`is_enabled == False`** → **`503 Service Unavailable`**.
3. **`is_protected == False`** → **Free module!** Skips global subscription check even when subscription enforcement is ON. Otherwise **`402`** if unsubscribed/expired.
4. **`daily_limit > 0`** → Increments `FeatureUsageDaily` on mutating `POST/PUT/PATCH` action calls (excludes GETs and `/export*` downloads). Returns **`429 Too Many Requests`** when reached.

Frontend `SubscriptionGate.tsx` reads `GET /api/v1/modules/access-status/{slug}` automatically by matching `usePathname()` against `features`.

---

## 6. Security Invariants (DO NOT BREAK)

- **Never** hardcode passwords, API keys, or tokens in code, `.env.example`, or docs.
- **Never** return plaintext API keys from any admin GET/PUT endpoint — always store with `encrypt_secret()` and return with `mask_secret()`.
- **Cloudflare Workers AI** requires a **scoped API Token (`cfut_...` / `cfat_...`)**, **NEVER** a Global API Key (`cfk_...`). Both `admin.py` and `review_writing.py` reject `cfk_...` with HTTP `400`.
- Always verify `user_id == user.id` on document, file-stream, and RAG chat routes (404 on mismatch).
- Never render external SVGs (like Kroki output) with `dangerouslySetInnerHTML` — always use `<img src="data:image/svg+xml;base64,..." />`.
- Never fabricate scientific papers, DOIs, lab data, Turnitin claims, or LLM responses.
- Legacy binary `.doc` / `.ppt` files must stay explicitly rejected with `400` asking users to save as `.docx` / `.pptx` / `.pdf`.

---

## 7. Known Gotchas & Lessons Learned

1. **PowerShell 5.1 syntax (Windows):** Never use `&&`, `||`, `head`, `tail`, `grep`. Use `;` and PowerShell cmdlets (`Select-String`, `Get-Content`).
2. **Inline Python quotes in PowerShell:** Avoid complex regexes inside `python -c "..."`; write a scratch `.py` file instead.
3. **Pytest rate limiter:** Tests share one in-memory `rate_limiter`. Call `rate_limiter.reset()` at the start of new auth-heavy tests to prevent spurious `429`.
4. **Windows `next build` & running server:** Kill the running `next start` process before running `npm run build` so `.next` isn't locked.
5. **Imports inside `modules.py`:** `modules.py` is large (`2100+` lines); always check top-level imports (`get_current_user`, `utcnow`, `FileResponse`) when adding routes.
6. **No duplicate FastAPI routes:** FastAPI matches the **first** declared route (caused an earlier `/toc` shadowing bug in `review_writing.py`).
7. **Kroki / PDF iframe header:** `X-Frame-Options` must stay `SAMEORIGIN` on `next.config.js` and `/paper-reading/{doc_id}/file` so authenticated blob PDF previews display cleanly.
8. **AI & Plag timeout:** Always bound outbound scholarly searches with `asyncio.gather` + `asyncio.wait_for(..., timeout=8.0)`.
9. **Render PostgreSQL:** Requires `psycopg2-binary>=2.9.9` in `backend/requirements.txt` (now added).
10. **Render Free Tier uploads:** Ephemeral filesystem resets on deploy/sleep — re-upload developer photos (`dev_guide_baldi.jpg`, `dev_anmol_rajan.jpg`) or attach a Paid Persistent Disk (`UPLOAD_DIR=/var/data/uploads`).

---

## 8. Commands Cheat Sheet

```powershell
# Backend tests (must all pass before deploying)
Set-Location S:\Pharmaaaa\backend
.\venv\Scripts\python.exe -m pytest -v tests\test_science_xpert.py

# Frontend production build (stop running frontend server first on Windows)
Set-Location S:\Pharmaaaa\frontend
npm run build

# Start Backend (local)
Set-Location S:\Pharmaaaa\backend
.\venv\Scripts\uvicorn.exe app.main:app --host 127.0.0.1 --port 8000

# Start Frontend (local)
Set-Location S:\Pharmaaaa\frontend
npm run start -- -H 127.0.0.1 -p 3000

# Optional: create/reset initial admin from env vars
Set-Location S:\Pharmaaaa\backend
.\venv\Scripts\python.exe -m app.scripts.create_admin
```

*(Note: When updating any feature, append a concise entry to `CHANGELOG.md` and update `AGENT_GUIDE.md` if routes, tables, or env vars change.)*
