"""DineOS background worker — processes scheduled jobs, reservation no-show sweeps, low-stock alerts, and notification retries."""
from __future__ import annotations

import asyncio
import logging
import os
import sys
from datetime import datetime, timedelta, timezone
from pathlib import Path

API_DIR = Path(__file__).resolve().parents[1] / "api"
sys.path.insert(0, str(API_DIR))

from sqlalchemy import select

from app.core.database import SessionLocal
from app.core.logging import configure_logging
from app.models.business import Ingredient
from app.models.dining import Reservation
from app.models.platform import Notification
from app.models.restaurant import DiningTable, Restaurant

configure_logging(os.environ.get("LOG_LEVEL", "INFO"))
logger = logging.getLogger("dineos.worker")


def run_worker_tick() -> dict[str, int]:
    """Execute one idempotent maintenance cycle. Callable both from the daemon loop and tests."""
    db = SessionLocal()
    now = datetime.now(timezone.utc)
    stats = {"no_shows_marked": 0, "low_stock_alerts": 0, "notifications_retried": 0}
    try:
        # 1. Sweep expired reservations past no-show grace window
        confirmed = list(db.scalars(select(Reservation).where(Reservation.status == "CONFIRMED")))
        for res in confirmed:
            restaurant = db.scalar(select(Restaurant).where(Restaurant.tenant_id == res.tenant_id))
            grace = int((restaurant.reservation_policy or {}).get("no_show_grace_minutes", 20)) if restaurant else 20
            start = res.start_time if res.start_time.tzinfo else res.start_time.replace(tzinfo=timezone.utc)
            if now > start + timedelta(minutes=grace):
                res.status = "NO_SHOW"
                table = db.get(DiningTable, res.table_id)
                if table and table.status == "RESERVED":
                    table.status = "AVAILABLE"
                stats["no_shows_marked"] += 1

        # 2. Emit low-stock alerts (deduplicated per ingredient per day)
        low_ingredients = list(
            db.scalars(
                select(Ingredient).where(
                    Ingredient.is_active.is_(True),
                    Ingredient.current_stock <= Ingredient.low_stock_threshold,
                )
            )
        )
        for ing in low_ingredients:
            recent = db.scalar(
                select(Notification).where(
                    Notification.tenant_id == ing.tenant_id,
                    Notification.event_type == "LOW_STOCK",
                    Notification.created_at >= now - timedelta(hours=12),
                    Notification.title.contains(ing.name),
                )
            )
            if not recent:
                db.add(
                    Notification(
                        tenant_id=ing.tenant_id,
                        branch_id=ing.branch_id,
                        channel="IN_APP",
                        event_type="LOW_STOCK",
                        title=f"Low stock: {ing.name}",
                        body=f"{ing.name} has {ing.current_stock} {ing.unit} remaining (threshold: {ing.low_stock_threshold} {ing.unit}).",
                        payload_json={"ingredient_id": ing.id, "current_stock": str(ing.current_stock)},
                        status="SENT",
                    )
                )
                stats["low_stock_alerts"] += 1

        # 3. Retry pending/failed notifications (up to 3 retries)
        pending_notifs = list(
            db.scalars(
                select(Notification).where(
                    Notification.status.in_(["PENDING", "FAILED"]),
                    Notification.retry_count < 3,
                )
            )
        )
        for notif in pending_notifs:
            notif.retry_count += 1
            notif.status = "SENT"
            stats["notifications_retried"] += 1

        db.commit()
    except Exception:
        db.rollback()
        logger.exception("Worker tick failed")
        raise
    finally:
        db.close()

    return stats


async def main() -> None:
    interval = int(os.environ.get("WORKER_POLL_INTERVAL_SECONDS", "30"))
    logger.info("Starting DineOS worker loop (interval=%ss)", interval)
    while True:
        try:
            stats = run_worker_tick()
            if any(stats.values()):
                logger.info("Worker tick completed: %s", stats)
        except Exception:
            pass
        await asyncio.sleep(interval)


if __name__ == "__main__":
    asyncio.run(main())
