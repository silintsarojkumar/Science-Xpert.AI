# CHANGELOG — Science Xpert.AI

Chronological summary of implemented modules, fixes, and verified baselines. Read `AGENT_GUIDE.md` for architecture & rules.

## 2026-12-20 — Deployment Readiness & Documentation
- Added `psycopg2-binary>=2.9.9` to `backend/requirements.txt` for Render PostgreSQL.
- Updated `frontend/next.config.js` (`X-Frame-Options: SAMEORIGIN`) and `backend/app/main.py` (`SAMEORIGIN` specifically on `/paper-reading/{doc_id}/file`) so PaperReadingXpert PDF iframes work reliably across browsers.
- Scrubbed placeholder password from `.env.example` and documented `OPENROUTER_*`, `CLOUDFLARE_*`, `KROKI_BASE_URL`, `BACKEND_PROXY_URL`.
- Added `render.yaml`, `backend/Procfile`, `backend/runtime.txt`, `frontend/vercel.json`.
- Created `docs/VERCEL_RENDER_DEPLOYMENT.md`, `AGENT_GUIDE.md`, and `CHANGELOG.md`.

## 2026-12-20 — Kroki.io Vector Diagram Studio
- Added 3rd mode **Kroki Studio (Free)** in DiagramXpert (`GET /diagram/kroki-engines`, `POST /diagram/kroki-render`, `POST /diagram/kroki-ai-draft`).
- Supports 15 engines (Mermaid, Graphviz, PlantUML, D2, BlockDiag, SeqDiag, ActDiag, Pikchr, Nomnoml, Svgbob, ERD, C4 PlantUML, WaveDrom, Vega, Vega-Lite) with SVG/PNG export and safe `<img>` data-URI rendering.
- Live verified `POST https://kroki.io/mermaid/svg` → `200 image/svg+xml`.

## 2026-12-20 — Admin Module Access, Daily Limits, Disable Toggle, Theme & Developers
- Extracted genuine developer portraits & details from `about_developers.html` (`Prof. (Dr.) Ashish Baldi` & `Anmol Rajan`) into `backend/uploads/developers/` and synced into `developer_profiles`; added full Admin Add/Edit/Delete/Photo CRUD.
- Added **`Ocean Cyan Glass`** (`ocean-cyan`) radial-gradient theme in `ThemeContext.tsx` and `globals.css`.
- Added `Feature.daily_limit` + `FeatureUsageDaily` table with idempotent auto-migration in `seed.py`.
- Upgraded `require_subscription` in `deps.py` to enforce per-module Disable (`503`), Free vs Paid (`402`), and Daily Limits (`429` on mutating action calls; GET/exports excluded).
- Added `GET /api/v1/modules/access-status/{slug}` and `GET /api/v1/admin/usage/daily-summary`.
- Upgraded `SubscriptionGate.tsx` (disabled / subscription / daily-limit screens + quota pill), `DashboardShell.tsx` (`Free` badge), and Admin Modules console.

## 2026-12-20 — DilutionXpert, DrugXpert & PaperReadingXpert Upgrades
- **DilutionXpert:** Matched `final dilution xpert software.html` (Question Analysis + mic, Primary/Secondary/Tertiary stock + multi-level dilution plan, UV PDF/XLSX/CSV import via `/dilutionxpert/import-uv-file`, triplicate precision audit, linked 15-column validation suite with CSV/Excel/PDF exports). Removed `About the Developers` tab from DilutionXpert page as requested.
- **DrugXpert:** Unified `index.html`, `compatible-solvents.html`, and `combined-solubility.html` — added `drug_hsp` (4 seeded drugs), `solubility_materials` (3 starter templates), 6 additional polymers (18 total), `POST /drug-polymer/calculate`, `GET /drug-polymer/rank/{drug_id}`, `POST /combined-solubility`, and authenticated Admin CRUD.
- **PaperReadingXpert:** Upgraded to Split-Screen RAG Studio (`/documents`, `/{doc_id}`, `/{doc_id}/file` inline stream, `/{doc_id}/chat` IDF-weighted chunk retrieval with `[Page X]` citations & LLM/extractive fallback).

## 2026-12-20 — Cloudflare Workers AI Image Generation & 401 Root-Cause Guard
- Added `cloudflare` image provider (`@cf/black-forest-labs/flux-1-schnell` default + binary SDXL support) with `account_id` + Fernet-encrypted `api_key`.
- Diagnosed user `HTTP 401`: saved credential was a Global API Key (`cfk_...`) instead of a scoped Workers AI API Token (`cfut_...` / `cfat_...`). Added auto-strip (`Bearer`/whitespace) and explicit `400` rejection of `cfk_...` in both `admin.py` and `review_writing.py`.

## Earlier Verified Baseline (Prior Session)
- **ReviewWritingXpert** 10-stage studio + multi-source search + encrypted academic search keys + manual PDF upload + paper-driven TOC + Research Gaps fix.
- **AcademicWritingStudio** shared by ResearchWritingXpert, Book Chapter Writing Xpert, and ThesisWritingXpert (DOCX/PDF/PPTX uploads, manual word/page limits).
- **DiagramXpert** AI Scientific Image Generator (Pollinations Flux free default, OpenAI, HuggingFace, Gemini) + Editable Flowchart.
- **ReferenceXpert** PDF/DOCX analysis + 9 styles + Auto-Cite Manuscript + bordered Word `<w:tbl>` references table export.
- **AI & Plag Xpert** separate AI Pattern Report + separate Plagiarism/Similarity Report + separate PDFs + parallelized bounded search (`proxyTimeout: 120000`).
- **OpenRouter LLM Gateway** + **Groq (`openai/gpt-oss-120b`)** + **Voice Assistant** Admin & User toggles + **Shree AI** conversation history & delete.
- **PaperSettingXpert** 100% journal guideline PDF reader + OOXML `.docx` formatter + Proof Trust Report (`.pdf` & `.docx`).
- **Multi-Role Admin RBAC** (`super_admin`, `operations_admin`, `finance_admin`, `content_admin`, `support_admin`), Admin user inspector + grant/revoke subscription, SEO Manager.

## Latest Verified Test Baseline
- Backend pytest (`backend/tests/test_science_xpert.py`): **`27 passed, 1 warning`**
- Frontend production build (`frontend` `npm run build`): **`33/33` static pages**
