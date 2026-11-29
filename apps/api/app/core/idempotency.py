from __future__ import annotations

import hashlib
import json
from typing import Any, Optional

from fastapi import HTTPException, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models.platform import IdempotencyKey


def hash_request_payload(payload: Any) -> str:
    serialized = json.dumps(payload, sort_keys=True, default=str).encode("utf-8")
    return hashlib.sha256(serialized).hexdigest()


def check_idempotency(
    db: Session,
    *,
    key: Optional[str],
    scope: str,
    payload: Any,
) -> Optional[dict[str, Any]]:
    if not key:
        return None
    scoped_key = f"{scope}:{key}"
    existing = db.scalar(select(IdempotencyKey).where(IdempotencyKey.key == scoped_key))
    if not existing:
        return None
    req_hash = hash_request_payload(payload)
    if existing.request_hash != req_hash:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Idempotency-Key was already used with a different request payload.",
        )
    return existing.response_body


def save_idempotency(
    db: Session,
    *,
    key: Optional[str],
    scope: str,
    tenant_id: Optional[str],
    payload: Any,
    response_status: int,
    response_body: dict[str, Any],
) -> None:
    if not key:
        return
    scoped_key = f"{scope}:{key}"
    entry = IdempotencyKey(
        key=scoped_key,
        tenant_id=tenant_id,
        scope=scope,
        request_hash=hash_request_payload(payload),
        response_status=response_status,
        response_body=response_body,
    )
    db.add(entry)
