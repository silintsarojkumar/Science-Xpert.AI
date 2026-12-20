from functools import lru_cache
from typing import List
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore",
        case_sensitive=False,
    )

    APP_NAME: str = "Science Xpert.AI"
    APP_ENV: str = "development"
    DEBUG: bool = False
    API_V1_PREFIX: str = "/api/v1"

    SECRET_KEY: str = "dev-only-insecure-secret-change-in-production-32chars"
    JWT_ALGORITHM: str = "HS256"
    ACCESS_TOKEN_EXPIRE_MINUTES: int = 60
    REFRESH_TOKEN_EXPIRE_DAYS: int = 7

    DATABASE_URL: str = "sqlite:///./science_xpert.db"
    FRONTEND_URL: str = "http://localhost:3000"
    CORS_ORIGINS: str = "http://localhost:3000,http://127.0.0.1:3000"

    UPLOAD_DIR: str = "./uploads"
    MAX_UPLOAD_MB: int = 15

    # Email / SMTP
    SMTP_HOST: str = ""
    SMTP_PORT: int = 587
    SMTP_USER: str = ""
    SMTP_PASSWORD: str = ""
    SMTP_FROM_EMAIL: str = "noreply@sciencexpert.ai"
    SMTP_FROM_NAME: str = "Science Xpert.AI"
    SMTP_USE_TLS: bool = True
    ADMIN_NOTIFICATION_EMAIL: str = "anmolthakur85011@gmail.com"

    # Initial admin (only used by setup script, never hardcoded password)
    INITIAL_ADMIN_NAME: str = "System Administrator"
    INITIAL_ADMIN_EMAIL: str = ""
    INITIAL_ADMIN_PASSWORD: str = ""

    # Token expiry
    EMAIL_VERIFICATION_EXPIRE_HOURS: int = 24
    PASSWORD_RESET_EXPIRE_MINUTES: int = 30

    # Rate limits (per minute)
    RATE_LIMIT_AUTH_PER_MIN: int = 20

    # AI Provider
    AI_PROVIDER: str = "none"
    OPENAI_API_KEY: str = ""
    OPENAI_MODEL: str = "gpt-4o-mini"
    ANTHROPIC_API_KEY: str = ""
    ANTHROPIC_MODEL: str = "claude-3-5-sonnet-20241022"
    GEMINI_API_KEY: str = ""
    GEMINI_MODEL: str = "gemini-1.5-flash"
    GROQ_API_KEY: str = ""
    GROQ_MODEL: str = "openai/gpt-oss-120b"
    OPENROUTER_API_KEY: str = ""
    OPENROUTER_MODEL: str = "openai/gpt-4o-mini"
    OLLAMA_BASE_URL: str = "http://localhost:11434"
    OLLAMA_MODEL: str = "llama3.1"

    # Payment
    PAYMENT_GATEWAY_PROVIDER: str = "manual"
    RAZORPAY_KEY_ID: str = ""
    RAZORPAY_KEY_SECRET: str = ""
    DEFAULT_UPI_ID: str = "anmolthakur85011@oksbi"
    DEFAULT_UPI_HOLDER: str = "Anmol Thakur"

    @property
    def cors_origins_list(self) -> List[str]:
        return [o.strip() for o in self.CORS_ORIGINS.split(",") if o.strip()]

    @property
    def smtp_configured(self) -> bool:
        return bool(self.SMTP_HOST and self.SMTP_FROM_EMAIL)

    @property
    def ai_configured(self) -> bool:
        p = (self.AI_PROVIDER or "none").lower()
        if p == "openai":
            return bool(self.OPENAI_API_KEY)
        if p == "anthropic":
            return bool(self.ANTHROPIC_API_KEY)
        if p == "gemini":
            return bool(self.GEMINI_API_KEY)
        if p == "groq":
            return bool(self.GROQ_API_KEY)
        if p == "openrouter":
            return bool(self.OPENROUTER_API_KEY)
        if p == "ollama":
            return bool(self.OLLAMA_BASE_URL)
        return False


@lru_cache
def get_settings() -> Settings:
    return Settings()


settings = get_settings()
