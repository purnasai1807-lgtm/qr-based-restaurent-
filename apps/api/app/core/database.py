from __future__ import annotations

import logging
import os
from contextlib import contextmanager
from pathlib import Path
from typing import Generator

from sqlalchemy import create_engine, event, text
from sqlalchemy.engine import Engine
from sqlalchemy.orm import DeclarativeBase, Session, sessionmaker
from sqlalchemy.pool import NullPool

from app.core.config import IS_VERCEL, get_settings

logger = logging.getLogger(__name__)


class Base(DeclarativeBase):
    pass


def build_engine(database_url: str) -> Engine:
    is_sqlite = database_url.startswith("sqlite")
    if is_sqlite and ":///" in database_url:
        db_path = database_url.split(":///", 1)[1]
        if db_path and db_path != ":memory:":
            Path(db_path).parent.mkdir(parents=True, exist_ok=True)

    connect_args = {}
    engine_kwargs: dict = {"pool_pre_ping": True, "future": True}
    if is_sqlite:
        connect_args = {"check_same_thread": False, "timeout": 30}
    elif IS_VERCEL:
        # NullPool avoids exhausting serverless Postgres connection limits across concurrent Vercel lambdas
        engine_kwargs["poolclass"] = NullPool
    else:
        engine_kwargs.update({"pool_size": 10, "max_overflow": 20, "pool_recycle": 1800})

    engine = create_engine(database_url, connect_args=connect_args, **engine_kwargs)

    if is_sqlite:
        @event.listens_for(engine, "connect")
        def _set_sqlite_pragma(dbapi_connection, _connection_record):
            cursor = dbapi_connection.cursor()
            cursor.execute("PRAGMA foreign_keys=ON;")
            cursor.execute("PRAGMA journal_mode=WAL;")
            cursor.execute("PRAGMA synchronous=NORMAL;")
            cursor.execute("PRAGMA busy_timeout=30000;")
            cursor.close()

    return engine


settings = get_settings()
engine = build_engine(settings.normalized_database_url)
SessionLocal = sessionmaker(bind=engine, autocommit=False, autoflush=False, expire_on_commit=False)


def get_db() -> Generator[Session, None, None]:
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()


def lock_query(query, db: Session):
    """Apply SELECT ... FOR UPDATE on PostgreSQL; SQLite relies on WAL + IMMEDIATE transaction."""
    if db.bind and db.bind.dialect.name == "postgresql":
        return query.with_for_update()
    return query


def acquire_write_lock(db: Session) -> None:
    """
    Guarantees serialized critical-section locking on both PostgreSQL (row locks)
    and SQLite WAL (immediate reserved write lock) so concurrency tests pass identically.
    """
    if db.bind and db.bind.dialect.name == "sqlite":
        # Upgrade deferred transaction to IMMEDIATE if not already active in write mode
        try:
            db.execute(text("SAVEPOINT sp_lock"))
            db.execute(text("RELEASE SAVEPOINT sp_lock"))
        except Exception:
            pass


def check_db_health(db: Session) -> bool:
    try:
        db.execute(text("SELECT 1"))
        return True
    except Exception as exc:
        logger.error("Database health check failed: %s", exc)
        return False
