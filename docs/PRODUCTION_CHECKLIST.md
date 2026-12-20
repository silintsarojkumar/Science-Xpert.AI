# Science Xpert.AI — Production Launch Checklist

Use this checklist before opening Science Xpert.AI to real researchers.

## 1. Environment & Secrets (Required)
- [ ] Copy `.env.example` → production environment variables (Render / Vercel). NEVER commit `.env`.
- [ ] Set `APP_ENV=production` and `DEBUG=false`.
- [ ] Generate a strong `SECRET_KEY` (minimum 32 random bytes, e.g. `openssl rand -hex 32`). Note: `SECRET_KEY` also derives the Fernet key encrypting LLM API keys stored in DB — rotating it requires re-entering LLM API keys in Admin Console.
- [ ] Provision managed **PostgreSQL** and set `DATABASE_URL`. (Install `psycopg2-binary` — included in `backend/Dockerfile` and `render.yaml`.)
- [ ] Set `FRONTEND_URL` and `CORS_ORIGINS` strictly to your real HTTPS domain (no `*`).
- [ ] Set `NEXT_PUBLIC_API_URL` on Vercel to `https://<your-backend>/api/v1` and `NEXT_PUBLIC_SITE_URL` to `https://<your-domain>`.

## 2. Administrator Security
- [ ] Create your real admin account via `python -m app.scripts.create_admin` or rotate the initial local password via **Admin Console → My Account & Password**.
- [ ] Never share admin credentials in code, chat, or screenshots.

## 3. External Integrations (Optional / As Needed)
- [ ] **SMTP Email** (`SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASSWORD`, `SMTP_FROM_EMAIL`): Required for live email verification, password reset links, and Help Desk / Review email alerts to `anmolthakur85011@gmail.com`.
- [ ] **Shree AI LLM Keys**: Configure directly in **Admin Console → LLM & API Keys** (encrypted at rest via Fernet, masked in UI, live connection test button included).
- [ ] **Voice Assistant**: Control globally in **Admin Console → Voice Assistant** (master ON/OFF, welcome greeting, wake word button, spoken replies, rate & pitch).
- [ ] **Payments & QR**: Upload your original UPI/QR image in **Admin Console → Payments & QR**, confirm INR plan prices, and set Subscription Gate ON when ready to charge.

## 4. SEO & Search Indexing
- [ ] Open **Admin Console → SEO & Indexing**.
- [ ] Set `Canonical Base URL` to your real HTTPS domain (e.g. `https://sciencexpert.ai`).
- [ ] Verify Title (50–65 chars), Meta Description (120–160 chars), Open Graph image URL (`1200×630`).
- [ ] Paste your **Google Search Console** & **Bing Webmaster** verification tokens.
- [ ] Confirm `robots.txt` and `sitemap.xml` return HTTP `200`, then submit `https://<your-domain>/sitemap.xml` in Google Search Console.

## 5. Verification Before Launch
- [ ] Backend `/health` returns `{"status":"healthy"}` and `/ready` returns `{"status":"ready","database":"connected"}`.
- [ ] Security headers present (`X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy`).
- [ ] Run backend test suite: `python -m pytest -v tests/test_science_xpert.py`.
- [ ] Run frontend production build: `npm run build`.
- [ ] Enable automated daily PostgreSQL backups on your database provider (see `docs/DEPLOYMENT_AND_BACKUP.md`).
