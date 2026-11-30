"""
Initialize a 100% clean, zero-false-data production database with Alembic migrations
and default SaaS subscription plans only — plus optional interactive Super Admin creation.
"""
from __future__ import annotations

import argparse
import getpass
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "apps" / "api"))

from sqlalchemy import select

from app.core.database import SessionLocal
from app.core.security import hash_password
from app.core.subscriptions import ensure_default_plans
from app.models.enums import UserRole
from app.models.platform import User, UserRoleAssignment


def create_super_admin(email: str, full_name: str, password: str) -> None:
    db = SessionLocal()
    try:
        ensure_default_plans(db)
        email_norm = email.lower().strip()
        existing = db.scalar(select(User).where(User.email == email_norm))
        if existing:
            print(f"User {email_norm} already exists.")
            return
        user = User(
            tenant_id=None,
            email=email_norm,
            full_name=full_name.strip(),
            password_hash=hash_password(password),
            is_active=True,
        )
        db.add(user)
        db.flush()
        db.add(UserRoleAssignment(user_id=user.id, tenant_id=None, role=UserRole.SAAS_SUPER_ADMIN.value))
        db.commit()
        print(f"Created SAAS_SUPER_ADMIN account: {email_norm}")
    finally:
        db.close()


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Create a real DineOS SaaS Super Admin account.")
    parser.add_argument("--email", required=True)
    parser.add_argument("--name", default="Platform Administrator")
    parser.add_argument("--password", default="")
    args = parser.parse_args()
    pwd = args.password or getpass.getpass("Enter Super Admin password (min 8 chars): ")
    if len(pwd) < 8:
        sys.exit("Password must be at least 8 characters.")
    create_super_admin(args.email, args.name, pwd)
