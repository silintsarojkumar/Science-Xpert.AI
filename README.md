# Science Xpert.AI

Professional AI-powered scientific research, pharmaceutical formulation, analytical chemistry, and academic writing platform.

- **Developer:** Anmol Rajan
- **Frontend:** Next.js 14 (App Router) + React + TypeScript + Tailwind CSS + Framer Motion + Recharts + Lucide Icons
- **Backend:** Python 3.12 + FastAPI + SQLAlchemy + Alembic + NumPy + SciPy + ReportLab + OpenPyXL + pypdf
- **Database:** PostgreSQL (production) / SQLite fallback (local development & testing)
- **Authentication:** JWT + bcrypt + Email Verification + Single-Use Password Reset (**NO OTP**)

## Exact 15 Sidebar Modules (Mandatory Order)
1. DilutionXpert (all 9 sections + PDF/Excel/PNG exports)
2. DrugXpert (Hansen Solubility Parameters + exact Ra formula + database CRUD)
3. ReviewWritingXpert
4. ResearchWritingXpert
5. Book Chapter Writing Xpert
6. ThesisWritingXpert
7. DiagramXpert (editable SVG scientific workflows + SVG/PNG export)
8. ReferenceXpert (Crossref DOI lookup + APA/Vancouver/Harvard/IEEE formatter)
9. AI & Plag Xpert (transparent heuristics + real local n-gram/cosine similarity + PDF report)
10. PaperReadingXpert (PDF upload + section extraction + grounded Q&A)
11. PaperSettingXpert (MCQ/Short/Long/Numerical builder + answer key PDF export)
12. About the developers
13. Help desk
14. Reviews & comments
15. Shree AI Assistant (voice + text + validated tool execution)

## Local Quick Start

### 1. Backend
```powershell
cd backend
.\venv\Scripts\activate
# Optional: copy ..\.env.example to .env and configure values
python -m app.scripts.create_admin   # Create initial admin securely (no hardcoded password)
uvicorn app.main:app --reload --port 8000
```
API docs: `http://localhost:8000/docs`

### 2. Frontend
```powershell
cd frontend
npm run dev
```
App URL: `http://localhost:3000`

### 3. Run Automated Tests
```powershell
cd backend
.\venv\Scripts\python.exe -m pytest -v tests\test_science_xpert.py
```

See [docs/DEPLOYMENT_AND_BACKUP.md](docs/DEPLOYMENT_AND_BACKUP.md) for Vercel + Render + PostgreSQL deployment, Alembic migrations, backups, and external credential details.
