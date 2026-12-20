from contextlib import asynccontextmanager

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from sqlalchemy import text

from app.api import admin, auth, dilution, drugxpert, modules, paper_setting, public, review_writing, shree, subscriptions, support
from app.config.settings import settings
from app.core.database import SessionLocal, ensure_upload_dir, logger
from app.core.seed import init_db_and_seed


@asynccontextmanager
async def lifespan(app: FastAPI):
    ensure_upload_dir()
    if settings.APP_ENV == "production":
        if "dev-only-insecure" in settings.SECRET_KEY or len(settings.SECRET_KEY) < 32:
            logger.warning("PRODUCTION WARNING: Replace SECRET_KEY with a strong random 32+ char value!")
        if settings.DATABASE_URL.startswith("sqlite"):
            logger.warning("PRODUCTION WARNING: SQLite is active. Set DATABASE_URL to PostgreSQL for production.")
    db = SessionLocal()
    try:
        init_db_and_seed(db)
        logger.info("%s backend initialized successfully (env=%s).", settings.APP_NAME, settings.APP_ENV)
    finally:
        db.close()
    yield


app = FastAPI(
    title=f"{settings.APP_NAME} API",
    description="Production-oriented scientific research, pharmaceutical formulation, analytical chemistry, academic writing, and Shree AI Assistant backend.",
    version="1.0.0",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origins_list,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.middleware("http")
async def security_headers_middleware(request: Request, call_next):
    response = await call_next(request)
    response.headers["X-Content-Type-Options"] = "nosniff"
    # Allow same-origin framing on document preview stream; DENY elsewhere
    if request.url.path.endswith("/file") and "/paper-reading/" in request.url.path:
        response.headers["X-Frame-Options"] = "SAMEORIGIN"
    else:
        response.headers["X-Frame-Options"] = "DENY"
    response.headers["Referrer-Policy"] = "strict-origin-when-cross-origin"
    return response


@app.exception_handler(Exception)
async def global_exception_handler(request: Request, exc: Exception):
    logger.exception("Unhandled error on %s %s: %s", request.method, request.url.path, type(exc).__name__)
    return JSONResponse(
        status_code=500,
        content={"detail": "An internal server error occurred. Please try again later."},
    )


prefix = settings.API_V1_PREFIX
app.include_router(auth.router, prefix=prefix)
app.include_router(public.router, prefix=prefix)
app.include_router(subscriptions.router, prefix=prefix)
app.include_router(support.router, prefix=prefix)
app.include_router(admin.router, prefix=prefix)
app.include_router(dilution.router, prefix=prefix)
app.include_router(drugxpert.router, prefix=prefix)
app.include_router(modules.router, prefix=prefix)
app.include_router(paper_setting.router, prefix=prefix)
app.include_router(review_writing.router, prefix=prefix)
app.include_router(shree.router, prefix=prefix)


@app.get("/", tags=["Health"])
def root():
    return {
        "application": settings.APP_NAME,
        "status": "running",
        "docs_url": "/docs",
        "api_prefix": prefix,
    }


@app.get("/health", tags=["Health"])
def health():
    return {"status": "healthy", "service": settings.APP_NAME, "env": settings.APP_ENV}


@app.get("/ready", tags=["Health"])
def readiness():
    db = SessionLocal()
    try:
        db.execute(text("SELECT 1"))
        return {"status": "ready", "database": "connected"}
    except Exception as exc:
        logger.error("Readiness DB check failed: %s", type(exc).__name__)
        return JSONResponse(status_code=503, content={"status": "unavailable", "database": "error"})
    finally:
        db.close()
