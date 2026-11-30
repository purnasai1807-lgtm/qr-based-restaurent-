from __future__ import annotations

import os
from functools import lru_cache
from pathlib import Path
from typing import List
from urllib.parse import parse_qsl, urlencode, urlsplit, urlunsplit

from pydantic import Field
from pydantic_settings import BaseSettings, SettingsConfigDict

_FILE_PARENTS = Path(__file__).resolve().parents
SERVICE_DIR = _FILE_PARENTS[2]  # apps/api locally, or /var/task on Vercel Services
ROOT_DIR = _FILE_PARENTS[4] if len(_FILE_PARENTS) > 4 else SERVICE_DIR
IS_VERCEL = bool(os.environ.get("VERCEL"))

_UNSUPPORTED_PSYCOPG_PARAMS = {"pgbouncer", "supa", "connection_limit", "pool_timeout"}


def _default_database_url() -> str:
    # 1. Support standard & Marketplace Postgres env vars automatically (pooled preferred for serverless)
    priority_keys = (
        "DATABASE_URL_POOLED",
        "DATABASE_URL",
        "POSTGRES_URL",
        "POSTGRES_PRISMA_URL",
        "DATABASE_URL_UNPOOLED",
        "POSTGRES_URL_NON_POOLING",
    )
    for env_name in priority_keys:
        val = os.environ.get(env_name, "").strip()
        if val:
            return normalize_database_url(val)

    # 2. Support custom-prefixed Vercel Storage integrations (e.g. NEON_DATABASE_URL, STORAGE_POSTGRES_URL)
    for env_name, raw_val in os.environ.items():
        if env_name == "TEST_DATABASE_URL":
            continue
        if (env_name.endswith("_DATABASE_URL") or env_name.endswith("_POSTGRES_URL")) and raw_val.strip():
            candidate = raw_val.strip()
            if candidate.startswith(("postgres://", "postgresql://", "postgresql+psycopg://")):
                return normalize_database_url(candidate)

    if IS_VERCEL:
        return "sqlite:////tmp/dineos.db"
    return f"sqlite:///{(ROOT_DIR / '.local' / 'dineos.db').as_posix()}"


def normalize_database_url(url: str) -> str:
    """Ensure PostgreSQL URLs from cloud providers use SQLAlchemy's psycopg v3 driver and strip non-psycopg params."""
    normalized = url.strip()
    if normalized.startswith("postgres://"):
        normalized = "postgresql+psycopg://" + normalized[len("postgres://") :]
    elif normalized.startswith("postgresql://"):
        normalized = "postgresql+psycopg://" + normalized[len("postgresql://") :]

    if normalized.startswith("postgresql+psycopg://") and "?" in normalized:
        parts = urlsplit(normalized)
        clean_params = [
            (k, v) for k, v in parse_qsl(parts.query, keep_blank_values=True) if k.lower() not in _UNSUPPORTED_PSYCOPG_PARAMS
        ]
        normalized = urlunsplit((parts.scheme, parts.netloc, parts.path, urlencode(clean_params), parts.fragment))

    return normalized


def _default_public_app_url() -> str:
    explicit = os.environ.get("PUBLIC_APP_URL", "").strip()
    if explicit:
        return explicit.rstrip("/")
    prod_host = os.environ.get("VERCEL_PROJECT_PRODUCTION_URL", "").strip()
    if prod_host:
        return f"https://{prod_host.removeprefix('https://').removeprefix('http://').rstrip('/')}"
    preview_host = os.environ.get("VERCEL_URL", "").strip()
    if preview_host:
        return f"https://{preview_host.removeprefix('https://').removeprefix('http://').rstrip('/')}"
    return "http://localhost:3000"


def _default_upload_dir() -> str:
    if IS_VERCEL:
        return "/tmp/dineos-uploads"
    return str(ROOT_DIR / "uploads")


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=str(ROOT_DIR / ".env"),
        env_file_encoding="utf-8",
        extra="ignore",
    )

    APP_ENV: str = "production" if IS_VERCEL else "development"
    APP_NAME: str = "DineOS"
    API_V1_PREFIX: str = "/api/v1"
    LOG_LEVEL: str = "INFO"

    DATABASE_URL: str = Field(default_factory=_default_database_url)
    TEST_DATABASE_URL: str = f"sqlite:///{(ROOT_DIR / '.local' / 'dineos_test.db').as_posix()}"

    REDIS_URL: str = ""

    JWT_SECRET_KEY: str = "dineos-dev-only-secret-key-change-in-production-32bytes"
    JWT_ALGORITHM: str = "HS256"
    ACCESS_TOKEN_EXPIRE_MINUTES: int = 120
    REFRESH_TOKEN_EXPIRE_DAYS: int = 14

    CORS_ORIGINS: str = "http://localhost:3000,http://127.0.0.1:3000"
    PUBLIC_APP_URL: str = Field(default_factory=_default_public_app_url)

    RAZORPAY_MODE: str = "test"
    RAZORPAY_KEY_ID: str = "rzp_test_dineos_local"
    RAZORPAY_KEY_SECRET: str = "rzp_test_secret_dineos_local_verify"
    RAZORPAY_WEBHOOK_SECRET: str = "rzp_webhook_test_secret_dineos_local"

    STORAGE_BACKEND: str = "local"
    LOCAL_UPLOAD_DIR: str = Field(default_factory=_default_upload_dir)
    S3_ENDPOINT_URL: str = ""
    S3_BUCKET: str = "dineos-assets"
    S3_ACCESS_KEY_ID: str = ""
    S3_SECRET_ACCESS_KEY: str = ""

    RATE_LIMIT_DEFAULT_PER_MINUTE: int = 600
    RATE_LIMIT_AUTH_PER_MINUTE: int = 120

    @property
    def normalized_database_url(self) -> str:
        return normalize_database_url(self.DATABASE_URL)

    @property
    def cors_origin_list(self) -> List[str]:
        origins = [o.strip() for o in self.CORS_ORIGINS.split(",") if o.strip()]
        for vercel_host in (
            os.environ.get("VERCEL_URL", "").strip(),
            os.environ.get("VERCEL_PROJECT_PRODUCTION_URL", "").strip(),
        ):
            if vercel_host:
                host = vercel_host.removeprefix("https://").removeprefix("http://").rstrip("/")
                origin = f"https://{host}"
                if origin not in origins:
                    origins.append(origin)
        return origins

    @property
    def is_postgres(self) -> bool:
        return self.normalized_database_url.startswith("postgresql")


@lru_cache
def get_settings() -> Settings:
    return Settings()
