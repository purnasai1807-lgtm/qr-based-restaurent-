from __future__ import annotations

import logging
import threading
import time
from collections import defaultdict, deque
from contextlib import contextmanager
from typing import Iterator, Optional

from app.core.config import get_settings

logger = logging.getLogger(__name__)


class CoordinationStore:
    """
    Redis-backed coordination, caching, and sliding-window rate limiting,
    with an automatic thread-safe in-process fallback when REDIS_URL is unset or unreachable.
    """

    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._resource_locks: dict[str, threading.Lock] = defaultdict(threading.Lock)
        self._rate_windows: dict[str, deque[float]] = defaultdict(deque)
        self._cache: dict[str, tuple[float, str]] = {}
        self._redis = None
        settings = get_settings()
        if settings.REDIS_URL:
            try:
                import redis

                client = redis.Redis.from_url(settings.REDIS_URL, decode_responses=True, socket_connect_timeout=1)
                client.ping()
                self._redis = client
                logger.info("Connected to Redis coordination store.")
            except Exception as exc:
                logger.warning("Redis unavailable (%s); using in-process fallback.", exc)
                self._redis = None

    @property
    def mode(self) -> str:
        return "redis" if self._redis is not None else "in_memory_fallback"

    def health_check(self) -> dict[str, str]:
        if self._redis is not None:
            try:
                self._redis.ping()
                return {"status": "ok", "mode": "redis"}
            except Exception:
                return {"status": "degraded", "mode": "redis_error"}
        return {"status": "ok", "mode": "in_memory_fallback"}

    def allow_request(self, key: str, limit: int, window_seconds: int = 60) -> bool:
        now = time.time()
        if self._redis is not None:
            try:
                pipe = self._redis.pipeline()
                redis_key = f"rl:{key}"
                pipe.zremrangebyscore(redis_key, 0, now - window_seconds)
                pipe.zcard(redis_key)
                pipe.zadd(redis_key, {f"{now}:{threading.get_ident()}": now})
                pipe.expire(redis_key, window_seconds + 5)
                _, current_count, _, _ = pipe.execute()
                return int(current_count) < limit
            except Exception:
                pass

        with self._lock:
            dq = self._rate_windows[key]
            cutoff = now - window_seconds
            while dq and dq[0] < cutoff:
                dq.popleft()
            if len(dq) >= limit:
                return False
            dq.append(now)
            return True

    def cache_get(self, key: str) -> Optional[str]:
        if self._redis is not None:
            try:
                return self._redis.get(f"cache:{key}")
            except Exception:
                pass
        with self._lock:
            item = self._cache.get(key)
            if not item:
                return None
            expires_at, val = item
            if time.time() > expires_at:
                del self._cache[key]
                return None
            return val

    def cache_set(self, key: str, value: str, ttl_seconds: int = 30) -> None:
        if self._redis is not None:
            try:
                self._redis.setex(f"cache:{key}", ttl_seconds, value)
                return
            except Exception:
                pass
        with self._lock:
            self._cache[key] = (time.time() + ttl_seconds, value)

    def reset_rate_limits(self) -> None:
        with self._lock:
            self._rate_windows.clear()

    @contextmanager
    def distributed_lock(self, resource_key: str, timeout_seconds: float = 10.0) -> Iterator[None]:
        """
        Cross-thread + Redis-compatible distributed critical-section lock.
        Paired with PostgreSQL SELECT ... FOR UPDATE for defense-in-depth concurrency safety.
        """
        with self._lock:
            local_lock = self._resource_locks[resource_key]
        acquired_local = local_lock.acquire(timeout=timeout_seconds)
        if not acquired_local:
            raise TimeoutError(f"Could not acquire lock for {resource_key}")

        redis_lock = None
        try:
            if self._redis is not None:
                try:
                    redis_lock = self._redis.lock(f"dlock:{resource_key}", timeout=int(timeout_seconds), blocking_timeout=timeout_seconds)
                    redis_lock.acquire(blocking=True)
                except Exception:
                    redis_lock = None
            yield
        finally:
            if redis_lock is not None:
                try:
                    redis_lock.release()
                except Exception:
                    pass
            local_lock.release()


store = CoordinationStore()
