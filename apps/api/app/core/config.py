from __future__ import annotations

import os
from functools import lru_cache
from pathlib import Path
from typing import List

from pydantic_settings import BaseSettings, SettingsConfigDict


ROOT_DIR = Path(__file__).resolve().parents[4]


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=str(ROOT_DIR / ".env"),
        env_file_encoding="utf-8",
        extra="ignore",
    )

    APP_ENV: str = "development"
    APP_NAME: str = "DineOS"
    API_V1_PREFIX: str = "/api/v1"
    LOG_LEVEL: str = "INFO"

    DATABASE_URL: str = f"sqlite:///{(ROOT_DIR / '.local' / 'dineos.db').as_posix()}"
    TEST_DATABASE_URL: str = f"sqlite:///{(ROOT_DIR / '.local' / 'dineos_test.db').as_posix()}"

    REDIS_URL: str = ""

    JWT_SECRET_KEY: str = "dineos-dev-only-secret-key-change-in-production-32bytes"
    JWT_ALGORITHM: str = "HS256"
    ACCESS_TOKEN_EXPIRE_MINUTES: int = 120
    REFRESH_TOKEN_EXPIRE_DAYS: int = 14

    CORS_ORIGINS: str = "http://localhost:3000,http://127.0.0.1:3000"
    PUBLIC_APP_URL: str = "http://localhost:3000"

    RAZORPAY_MODE: str = "test"
    RAZORPAY_KEY_ID: str = "rzp_test_dineos_local"
    RAZORPAY_KEY_SECRET: str = "rzp_test_secret_dineos_local_verify"
    RAZORPAY_WEBHOOK_SECRET: str = "rzp_webhook_test_secret_dineos_local"

    STORAGE_BACKEND: str = "local"
    LOCAL_UPLOAD_DIR: str = str(ROOT_DIR / "uploads")
    S3_ENDPOINT_URL: str = ""
    S3_BUCKET: str = "dineos-assets"
    S3_ACCESS_KEY_ID: str = ""
    S3_SECRET_ACCESS_KEY: str = ""

    RATE_LIMIT_DEFAULT_PER_MINUTE: int = 600
    RATE_LIMIT_AUTH_PER_MINUTE: int = 120

    @property
    def cors_origin_list(self) -> List[str]:
        return [o.strip() for o in self.CORS_ORIGINS.split(",") if o.strip()]

    @property
    def is_postgres(self) -> bool:
        return self.DATABASE_URL.startswith("postgresql")


@lru_cache
def get_settings() -> Settings:
    return Settings()
