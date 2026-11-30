from functools import lru_cache

from pydantic import Field
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    """Runtime configuration. Every value can be overridden with an OPUS_* environment variable."""

    model_config = SettingsConfigDict(env_prefix="OPUS_", env_file=".env", extra="ignore")

    env: str = "development"
    # Runtime DB connection — uses the non-owner role so PostgreSQL row-level security applies.
    database_url: str = "postgresql+psycopg://opus_app:opus@localhost:5433/opus"
    # Owner connection, used only for migrations and seeding.
    migration_database_url: str = "postgresql+psycopg://opus_owner:opus@localhost:5433/opus"

    jwt_secret: str = Field(default="dev-only-change-me-please-32-bytes-min", min_length=32)
    jwt_issuer: str = "opus"
    access_token_minutes: int = 60

    login_max_failures: int = 5
    login_lock_minutes: int = 15

    storage_dir: str = "./var/storage"
    max_upload_bytes: int = 10 * 1024 * 1024

    cors_origins: list[str] = ["http://localhost:3000", "http://localhost:4173"]  # OPUS_CORS_ORIGINS='["https://…"]'
    log_format: str = "text"  # "json" for structured logs in production
    metrics_token: str = ""  # if set, /metrics requires "Authorization: Bearer <token>"

    # Extraction for PDFs: "heuristic" (no AI, always available), "ollama" (local LLM), "ensemble" (both, compared)
    extractor: str = "heuristic"
    ollama_url: str = "http://localhost:11434"
    ollama_model: str = "qwen2.5:7b-instruct"
    llm_timeout_seconds: float = 60.0

    # Optional official XRechnung validation (KoSIT validator in daemon mode); empty = disabled
    kosit_url: str = ""

    # Integrations
    secret_key: str = Field(default="dev-only-secret-key-change-me-0123456789", min_length=32)  # encrypts connector secrets
    webhook_timeout_seconds: float = 10.0
    export_max_attempts: int = 3

    # Agent / RAG answer generation: "none" (deterministic templates) or "ollama"
    llm_provider: str = "none"

    def is_production(self) -> bool:
        return self.env == "production"


@lru_cache
def get_settings() -> Settings:
    s = Settings()
    if s.is_production() and (s.jwt_secret.startswith("dev-only") or s.secret_key.startswith("dev-only")):
        raise RuntimeError("OPUS_JWT_SECRET and OPUS_SECRET_KEY must be set in production")
    return s
