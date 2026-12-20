# Science Xpert.AI — Deployment, Migration & Database Backup Guide

## 1. Production Deployment

### Backend (Render / FastAPI)
1. Push repository to GitHub/GitLab.
2. Deploy via `render.yaml` Blueprint (or create a Python Web Service with root `backend/`).
3. Install `psycopg2-binary` (included in `render.yaml` / `Dockerfile`).
4. Configure environment variables from `.env.example` (never hardcode secrets):
   - `APP_ENV=production`
   - `SECRET_KEY` (32+ random characters)
   - `DATABASE_URL` (PostgreSQL connection string)
   - `FRONTEND_URL` (exact Vercel domain, e.g. `https://science-xpert-ai.vercel.app`)
   - `CORS_ORIGINS` (exact allowed origins, comma-separated)
   - `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASSWORD`, `SMTP_FROM_EMAIL` (for email verification, password reset, Help Desk, Reviews alerts to `anmolthakur85011@gmail.com`)
   - `AI_PROVIDER` (`openai` | `anthropic` | `gemini` | `ollama` | `none`) + corresponding API key
5. Create the initial Admin account via Render Shell:
   ```bash
   python -m app.scripts.create_admin
   ```

### Frontend (Vercel / Next.js)
1. Import repository in Vercel with Root Directory set to `frontend/`.
2. Set Environment Variable:
   - `NEXT_PUBLIC_API_URL=https://<your-render-backend>.onrender.com/api/v1`
3. Deploy.

## 2. Database Migrations (Alembic)
Run from `backend/`:
```bash
alembic revision --autogenerate -m "describe change"
alembic upgrade head
```

## 3. PostgreSQL Backup & Recovery
Automated backups are NOT enabled by default unless configured on your hosting provider.

### Manual Backup (`pg_dump`)
```bash
pg_dump "$DATABASE_URL" --format=custom --file="backup_$(date +%Y%m%d_%H%M).dump"
```

### Restore (`pg_restore`)
```bash
pg_restore --clean --if-exists --dbname="$DATABASE_URL" backup_YYYYMMDD_HHMM.dump
```

### Recovery Steps
1. Verify `DATABASE_URL` connectivity.
2. Restore the latest clean dump into a fresh or target database.
3. Run `alembic upgrade head` to ensure schema alignment.
4. Restart the FastAPI backend and verify `/health` and `/api/v1/public/dashboard-summary`.

## 4. Known External Dependencies & Honest Limitations
- **Email delivery**: Verification links, password resets, Help Desk alerts, and Review alerts require SMTP credentials (`SMTP_*`). When unconfigured, the app reports `SMTP not configured` and never pretends an email was sent. In `APP_ENV=development`, verification/reset URLs are returned in the API response for local testing only.
- **Shree AI LLM**: Free-form generative AI requires `AI_PROVIDER` + API key. When unconfigured, Shree runs local deterministic scientific calculation/navigation/guidance tools and clearly labels its mode.
- **Voice & Wake Word**: Uses browser Web Speech API (`SpeechRecognition` / `SpeechSynthesis`), primarily supported in Chrome/Edge. Continuous background wake-word listening outside an active browser tab with microphone permission is not supported by browsers.
- **Payment Verification**: UPI payments (default `anmolthakur85011@oksbi`, Account Holder `Anmol Thakur`) use manual admin approval. Subscriptions are NEVER auto-activated from a user button click.
- **AI & Plag Xpert**: Reports transparent heuristic stylistic uniformity metrics (NOT conclusive AI detection) and exact local n-gram / cosine similarity strictly against user-supplied reference texts (no external web/journal index).
- **ReferenceXpert DOI Lookup**: Uses live Crossref API when outbound network access is available; marks references as `unverified` if lookup fails.
