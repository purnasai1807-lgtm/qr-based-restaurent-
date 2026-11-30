from __future__ import annotations

import logging
import time
import uuid
from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import Depends, FastAPI, Request, Response
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles
from sqlalchemy.orm import Session

from app.core.config import IS_VERCEL, get_settings
from app.core.database import Base, SessionLocal, check_db_health, engine, get_db
from app.core.logging import configure_logging
from app.core.redis_store import store
from app.core.subscriptions import ensure_default_plans
from app.modules.analytics.router import router as analytics_router
from app.modules.auth.router import router as auth_router
from app.modules.billing.router import router as billing_router
from app.modules.customers.router import router as customers_router
from app.modules.employees.router import router as employees_router
from app.modules.hierarchy.router import router as hierarchy_router
from app.modules.inventory.router import router as inventory_router
from app.modules.kitchen.router import router as kitchen_router
from app.modules.menu.router import router as menu_router
from app.modules.orders.router import router as orders_router
from app.modules.payments.router import router as payments_router
from app.modules.qr.router import router as qr_router
from app.modules.realtime.router import router as realtime_router
from app.modules.reservations.router import router as reservations_router
from app.modules.restaurant.router import router as restaurant_router
from app.modules.saas.router import router as saas_router
from app.modules.sessions.router import router as sessions_router
from app.modules.waiter.router import router as waiter_router

logger = logging.getLogger("dineos.api")


@asynccontextmanager
async def lifespan(_app: FastAPI):
    settings = get_settings()
    configure_logging(settings.LOG_LEVEL)
    try:
        Path(settings.LOCAL_UPLOAD_DIR).mkdir(parents=True, exist_ok=True)
    except OSError:
        logger.warning("Upload directory %s is not writable; configure S3/Blob storage.", settings.LOCAL_UPLOAD_DIR)
    # Auto-initialize schema on Vercel when starting against a fresh PostgreSQL or fallback SQLite database.
    # create_all is idempotent (CREATE TABLE IF NOT EXISTS) and ensures zero first-request UndefinedTable crashes.
    if IS_VERCEL:
        try:
            import app.models  # noqa: F401

            Base.metadata.create_all(bind=engine)
            if not settings.is_postgres:
                logger.warning(
                    "Running on ephemeral /tmp SQLite fallback on Vercel. Attach PostgreSQL (DATABASE_URL / POSTGRES_URL) for persistent multi-user data."
                )
        except Exception as exc:
            logger.error("Automatic schema initialization failed: %s", exc)
    db = SessionLocal()
    try:
        ensure_default_plans(db)
        db.commit()
    except Exception:
        db.rollback()
    finally:
        db.close()
    logger.info("DineOS API started (env=%s, coordination=%s)", settings.APP_ENV, store.mode)
    yield


def create_app() -> FastAPI:
    settings = get_settings()
    app = FastAPI(
        title="DineOS — Multi-Tenant QR Restaurant SaaS API",
        version="1.0.0",
        docs_url="/docs",
        redoc_url="/redoc",
        lifespan=lifespan,
    )

    cors_kwargs: dict = {
        "allow_origins": settings.cors_origin_list,
        "allow_credentials": True,
        "allow_methods": ["*"],
        "allow_headers": ["*"],
    }
    if settings.APP_ENV == "development":
        cors_kwargs["allow_origin_regex"] = (
            r"^https?://(localhost|127\.0\.0\.1|192\.168\.\d+\.\d+|10\.\d+\.\d+\.\d+|172\.(1[6-9]|2\d|3[01])\.\d+\.\d+)(:\d+)?$"
        )
    app.add_middleware(CORSMiddleware, **cors_kwargs)

    @app.middleware("http")
    async def security_and_logging_middleware(request: Request, call_next):
        req_id = request.headers.get("X-Request-ID") or str(uuid.uuid4())
        start = time.perf_counter()
        response: Response = await call_next(request)
        elapsed_ms = round((time.perf_counter() - start) * 1000, 2)
        response.headers["X-Request-ID"] = req_id
        response.headers["X-Content-Type-Options"] = "nosniff"
        response.headers["X-Frame-Options"] = "DENY"
        response.headers["Referrer-Policy"] = "strict-origin-when-cross-origin"
        logger.info("%s %s -> %s (%.2fms)", request.method, request.url.path, response.status_code, elapsed_ms)
        return response

    @app.get("/health", tags=["Health"])
    def health():
        return {"status": "ok", "service": settings.APP_NAME}

    @app.get("/health/ready", tags=["Health"])
    def readiness(db: Session = Depends(get_db)):
        db_ok = check_db_health(db)
        coord = store.health_check()
        db_mode = (
            "postgresql"
            if settings.is_postgres
            else ("ephemeral_sqlite_vercel" if IS_VERCEL else "local_sqlite")
        )
        return {
            "status": "ready" if db_ok else "unhealthy",
            "database": "ok" if db_ok else "error",
            "database_mode": db_mode,
            "persistent_database": settings.is_postgres or not IS_VERCEL,
            "coordination": coord,
        }

    upload_dir = Path(settings.LOCAL_UPLOAD_DIR)
    try:
        upload_dir.mkdir(parents=True, exist_ok=True)
        app.mount("/uploads", StaticFiles(directory=str(upload_dir)), name="uploads")
    except OSError:
        logger.warning("Skipping local /uploads static mount because %s is not writable.", upload_dir)

    prefix = settings.API_V1_PREFIX
    for router in (
        auth_router,
        restaurant_router,
        hierarchy_router,
        qr_router,
        reservations_router,
        sessions_router,
        menu_router,
        orders_router,
        kitchen_router,
        waiter_router,
        billing_router,
        payments_router,
        inventory_router,
        employees_router,
        customers_router,
        analytics_router,
        saas_router,
    ):
        app.include_router(router, prefix=prefix)

    app.include_router(realtime_router)
    return app


app = create_app()
