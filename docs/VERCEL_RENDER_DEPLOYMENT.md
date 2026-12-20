# Vercel (Frontend) + Render (Backend + PostgreSQL) Deployment Guide

**Science Xpert.AI** ko **GitHub → Render (Backend + PostgreSQL) → Vercel (Frontend)** par live karne ke liye exact step-by-step guide.

> **Important Security Rule:** GitHub par kabhi bhi `.env`, `.db`, `uploads/`, ya API keys push mat karna. Repo ki [`.gitignore`](../.gitignore) inhe already block karti hai.

---

## Step 1: Code ko GitHub par Push Karein

PowerShell me `S:\Pharmaaaa` se:

```powershell
Set-Location S:\Pharmaaaa
git init
git status
```

Confirm karein ki **`backend/.env`**, **`backend/science_xpert.db`**, **`backend/uploads/`**, aur **`frontend/node_modules/`** git status me **nahi** aa rahe! Phir:

```powershell
git add .
git commit -m "Production-ready Science Xpert.AI for Render and Vercel"
git branch -M main
git remote add origin https://github.com/<YOUR_USERNAME>/<YOUR_REPO>.git
git push -u origin main
```

---

## Step 2: Backend + PostgreSQL Deploy Karein (**Render**)

### Option A: One-Click Blueprint (`render.yaml` already included!)
1. [https://dashboard.render.com](https://dashboard.render.com) open karein → **New + → Blueprint**.
2. Apna GitHub repo connect karein — Render root [`render.yaml`](../render.yaml) auto-detect karega aur dono cheezein banayega:
   - **`science-xpert-db`** (PostgreSQL database)
   - **`science-xpert-backend`** (FastAPI Python 3.12 Web Service, `rootDir: backend`, `startCommand: uvicorn app.main:app --host 0.0.0.0 --port $PORT`, `healthCheckPath: /health`)
3. Blueprint prompts me ye values enter karein:
   - `INITIAL_ADMIN_EMAIL` → e.g. `admin@yourdomain.com`
   - `INITIAL_ADMIN_PASSWORD` → strong unique password (12+ chars)
4. **Apply** click karein aur deploy finish hone dein.
5. Backend live hone ke baad apna URL note karein:
   - e.g. **`https://science-xpert-backend.onrender.com`**
   - Verify browser me:
     - `https://science-xpert-backend.onrender.com/health` → `{"status":"healthy", ...}`
     - `https://science-xpert-backend.onrender.com/ready` → `{"status":"ready","database":"connected"}`

### Option B: Manual Web Service (agar Blueprint use na karna ho)
1. **New + → PostgreSQL** banayein → uska **Internal Database URL** copy karein.
2. **New + → Web Service** → repo connect karein:
   - **Root Directory:** `backend`
   - **Runtime:** `Python 3`
   - **Build Command:** `pip install -r requirements.txt`
   - **Start Command:** `uvicorn app.main:app --host 0.0.0.0 --port $PORT`
   - **Health Check Path:** `/health`
3. Environment Variables add karein:

| Key | Value |
| --- | --- |
| `APP_ENV` | `production` |
| `DEBUG` | `false` |
| `PYTHON_VERSION` | `3.12.0` |
| `SECRET_KEY` | Random 32+ char string (Render "Generate" button use karein) |
| `DATABASE_URL` | Render PostgreSQL Internal Database URL |
| `FRONTEND_URL` | `https://your-app.vercel.app` (Step 3 ke baad update karein) |
| `CORS_ORIGINS` | `https://your-app.vercel.app,http://localhost:3000` |
| `INITIAL_ADMIN_NAME` | `System Administrator` |
| `INITIAL_ADMIN_EMAIL` | Your admin email |
| `INITIAL_ADMIN_PASSWORD` | Strong unique admin password |
| `UPLOAD_DIR` | `./uploads` *(Paid Persistent Disk ho to `/var/data/uploads`)* |
| `MAX_UPLOAD_MB` | `25` |
| `KROKI_BASE_URL` | `https://kroki.io` |

> **Render Free Tier Note:**
> - Free web service 15 min inactivity par sleep hoti hai (pehli request ~30–50s lag sakti hai).
> - Free tier par local disk ephemeral hoti hai — redeploy/restart par uploaded files (`qr/`, `developers/`, `papers/`) reset ho jaati hain. Permanent storage ke liye **Starter plan + 1 GB Persistent Disk** mount karein (`/var/data/uploads`, set `UPLOAD_DIR=/var/data/uploads`).
> - Free PostgreSQL database Render par 30 din baad expire ho sakta hai — production launch ke liye paid Postgres ya **Neon / Supabase PostgreSQL** URL `DATABASE_URL` me paste kar sakte hain!

---

## Step 3: Frontend Deploy Karein (**Vercel**)

1. [https://vercel.com/new](https://vercel.com/new) open karein → apna GitHub repo **Import** karein.
2. Project Settings set karein:
   - **Framework Preset:** `Next.js` (auto-detected via `frontend/vercel.json`)
   - **Root Directory:** **`frontend`** *(bahut zaroori!)*
   - **Build Command:** `npm run build`
3. **Environment Variables** add karein:

| Key | Value |
| --- | --- |
| `NEXT_PUBLIC_API_URL` | **`https://science-xpert-backend.onrender.com/api/v1`** *(recommended: direct call, avoids Vercel rewrite timeout on large PDF/AI jobs)* |
| `BACKEND_PROXY_URL` | `https://science-xpert-backend.onrender.com` *(fallback for `/api/v1` rewrites)* |
| `NEXT_PUBLIC_APP_NAME` | `Science Xpert.AI` |

4. **Deploy** click karein!
5. Vercel URL note karein (e.g. `https://science-xpert-ai.vercel.app`).

---

## Step 4: CORS & Canonical URL Wire Karein (Important!)

1. **Render Dashboard → `science-xpert-backend` → Environment:**
   - `FRONTEND_URL` = **`https://science-xpert-ai.vercel.app`** (exact Vercel URL, bina trailing slash ke!)
   - `CORS_ORIGINS` = **`https://science-xpert-ai.vercel.app`** (multiple domains ho to comma-separated, e.g. custom domain bhi add karein)
   - Save karein → Render auto-redeploy karega!

---

## Step 5: Post-Deploy Admin Setup Checklist

Live site open karein: `https://science-xpert-ai.vercel.app/admin/login`
(Apne `INITIAL_ADMIN_EMAIL` / `INITIAL_ADMIN_PASSWORD` se sign in karein.)

1. **Developers tab:** `Prof. (Dr.) Ashish Baldi` aur `Anmol Rajan` ke portraits re-upload karein (`backend/uploads/developers/dev_guide_baldi.jpg` & `dev_anmol_rajan.jpg`).
2. **AI & API keys tab:**
   - LLM provider set karein (Groq `openai/gpt-oss-120b`, OpenRouter, OpenAI, Gemini, ya Anthropic) — Fernet-encrypted save hoga.
   - Optional Academic Search keys (Scopus/ScienceDirect, WoS, SerpAPI Google Scholar, OpenAlex).
   - **Image generation provider (DiagramXpert):** Free `Pollinations (Flux)` default hai; **Cloudflare Workers AI** use karna ho to **Account ID** + scoped **`cfut_...` / `cfat_...` API Token** paste karein *(Global API Key `cfk_...` NOT supported)*.
3. **Modules, access & daily limits tab:**
   - Decide karein kaunse modules **Free** hain aur kaunse **Paid (Subscription)**, optional **daily usage limit** set karein, aur kisi bhi service ko **Disable/Enable** test karein.
4. **Payments tab:** Apna active UPI ID / QR image upload karein (agar subscription mode ON karna ho).
5. **SEO tab:** `canonical_base_url` ko apna live Vercel/custom domain set karein.
6. **Live Smoke Test:**
   - Register/verify ek test user account (SMTP configure na ho to admin email verification / SMTP set karein).
   - Test: **DilutionXpert**, **DrugXpert**, **PaperReadingXpert** (PDF upload + iframe preview + RAG chat), **DiagramXpert** (**Kroki Studio** SVG/PNG + AI Image), **ReferenceXpert**, **AI & Plag Xpert**, **PaperSettingXpert**.

---

## Quick Troubleshooting

- **CORS error browser console me:** Render `CORS_ORIGINS` me exact `https://...vercel.app` (no trailing `/`) add karein aur redeploy karein.
- **`ModuleNotFoundError: No module named 'psycopg2'`:** Confirm karein latest `backend/requirements.txt` (jisme `psycopg2-binary>=2.9.9` hai) GitHub par pushed hai.
- **PDF preview blank in PaperReadingXpert:** Confirm karein latest `frontend/next.config.js` aur `backend/app/main.py` (`X-Frame-Options: SAMEORIGIN`) deployed hain.
- **Cloudflare Workers AI `401`:** `cfk_...` Global API Key ki jagah scoped `cfut_...` / `cfat_...` Workers AI API Token use karein.
- **Uploads / QR / dev photos disappeared after Render redeploy:** Free tier disk ephemeral hai — Render Paid Persistent Disk mount karein (`UPLOAD_DIR=/var/data/uploads`).
- **Large PDF/AI request timeout on Vercel:** Confirm karein Vercel me `NEXT_PUBLIC_API_URL` direct Render URL par point kar raha hai (`https://<service>.onrender.com/api/v1`), sirf `/api/v1` rewrite par nahi.
