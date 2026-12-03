import os

from pydantic import Field, field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        case_sensitive=False,
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore",
    )

    service_name: str = "MYITARU Python API"
    service_version: str = "0.3.0"
    app_env: str = Field(
        default_factory=lambda: os.getenv(
            "APP_ENV",
            os.getenv("NODE_ENV", "development"),
        )
    )
    registry_python_pilot: bool = False
    database_url: str | None = None
    staff_session_secret: str = ""
    staff_state_import_required: bool = True
    firebase_project_id: str = "collective-district-db34d"
    firestore_database_id: str = "ai-studio-myitaru-13376d89-b09a-4198-9b0d-d306a2d512e0"
    cors_origins: list[str] = Field(default_factory=list)
    log_level: str = "INFO"
    gemini_api_key: str = ""
    gemini_models: str = ""
    gemini_timeout_ms: int = 15_000
    gemini_total_budget_ms: int = 30_000

    @field_validator("app_env", mode="before")
    @classmethod
    def normalize_app_env(cls, value: object) -> str:
        normalized = str(value).lower()
        if normalized not in {"development", "test", "production"}:
            raise ValueError("APP_ENV must be development, test, or production")
        return normalized

    @field_validator("log_level", mode="before")
    @classmethod
    def normalize_log_level(cls, value: object) -> str:
        normalized = str(value).upper()
        if normalized not in {"CRITICAL", "ERROR", "WARNING", "INFO", "DEBUG"}:
            raise ValueError("LOG_LEVEL must be a standard Python logging level")
        return normalized

    @field_validator("gemini_timeout_ms", "gemini_total_budget_ms")
    @classmethod
    def require_positive_timeout(cls, value: int) -> int:
        if value < 1_000:
            raise ValueError("Gemini timeouts must be at least 1000 milliseconds")
        return value
