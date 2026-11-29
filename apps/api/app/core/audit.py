from __future__ import annotations

from typing import Any, Optional

from sqlalchemy.orm import Session

from app.core.rbac import AuthContext
from app.models.platform import AuditLog


def record_audit(
    db: Session,
    *,
    action: str,
    entity_type: str,
    entity_id: Optional[str] = None,
    tenant_id: Optional[str] = None,
    ctx: Optional[AuthContext] = None,
    before: Optional[dict[str, Any]] = None,
    after: Optional[dict[str, Any]] = None,
) -> AuditLog:
    log = AuditLog(
        tenant_id=tenant_id if tenant_id is not None else (ctx.tenant_id if ctx else None),
        actor_user_id=ctx.user.id if ctx else None,
        actor_role=ctx.primary_role if ctx else "SYSTEM",
        action=action,
        entity_type=entity_type,
        entity_id=entity_id,
        before_json=before,
        after_json=after,
        ip_address=ctx.ip_address if ctx else None,
        user_agent=ctx.user_agent if ctx else None,
    )
    db.add(log)
    return log
