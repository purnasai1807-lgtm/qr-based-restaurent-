from __future__ import annotations

import os
import sys
from pathlib import Path

import pytest
from alembic import command
from alembic.config import Config
from fastapi.testclient import TestClient

ROOT = Path(__file__).resolve().parents[2]
API_DIR = ROOT / "apps" / "api"
sys.path.insert(0, str(API_DIR))
sys.path.insert(0, str(ROOT))

TEST_DB_PATH = ROOT / ".local" / "pytest_dineos.db"
TEST_DB_URL = f"sqlite:///{TEST_DB_PATH.as_posix()}"

os.environ["DATABASE_URL"] = TEST_DB_URL
os.environ["REDIS_URL"] = ""
os.environ["RAZORPAY_MODE"] = "test"
os.environ["RAZORPAY_KEY_ID"] = "rzp_test_pytest"
os.environ["RAZORPAY_KEY_SECRET"] = "pytest_razorpay_secret_key"
os.environ["RAZORPAY_WEBHOOK_SECRET"] = "pytest_razorpay_webhook_secret"
os.environ["RATE_LIMIT_DEFAULT_PER_MINUTE"] = "5000"
os.environ["RATE_LIMIT_AUTH_PER_MINUTE"] = "5000"

from app.core.config import get_settings

get_settings.cache_clear()

import app.core.database as db_mod
from app.core.redis_store import store
from app.main import create_app


@pytest.fixture(scope="session", autouse=True)
def migrate_test_db():
    TEST_DB_PATH.parent.mkdir(parents=True, exist_ok=True)
    for suffix in ("", "-wal", "-shm"):
        p = Path(str(TEST_DB_PATH) + suffix)
        if p.exists():
            p.unlink()

    cfg = Config(str(API_DIR / "alembic.ini"))
    cfg.set_main_option("script_location", str(API_DIR / "alembic"))
    cfg.set_main_option("sqlalchemy.url", TEST_DB_URL)
    command.upgrade(cfg, "head")
    yield


@pytest.fixture()
def client():
    store.reset_rate_limits()
    app = create_app()
    with TestClient(app) as c:
        yield c


def auth_headers(token: str) -> dict[str, str]:
    return {"Authorization": f"Bearer {token}"}


def register_restaurant(client: TestClient, *, email: str, restaurant_name: str, full_name: str = "Owner") -> dict:
    resp = client.post(
        "/api/v1/auth/register-owner",
        json={
            "full_name": full_name,
            "email": email,
            "phone": "+919876543210",
            "password": "StrongPassword#2026",
            "restaurant_name": restaurant_name,
            "currency": "INR",
            "timezone": "Asia/Kolkata",
        },
    )
    assert resp.status_code == 201, resp.text
    return resp.json()
