"""Ограничение частоты: перебор паролей и кодов, массовая регистрация.

Счётчики в памяти одного процесса — сервер запускается одним рабочим (backend/Dockerfile).
"""
from __future__ import annotations

import threading
import time
from collections import deque

from fastapi import HTTPException

_HITS: dict[str, deque[float]] = {}
_LOCK = threading.Lock()
MAX_KEYS = 20_000


def hit(key: str, limit: int, seconds: float) -> None:
    """Учесть попытку; лишняя получает 429 и сколько секунд ждать."""
    now = time.monotonic()
    with _LOCK:
        if len(_HITS) > MAX_KEYS:
            for k in [k for k, q in _HITS.items() if not q or now - q[-1] > 3600]:
                del _HITS[k]
        row = _HITS.setdefault(key, deque())
        while row and now - row[0] > seconds:
            row.popleft()
        if len(row) >= limit:
            wait = int(seconds - (now - row[0])) + 1
            raise HTTPException(429, {"code": "too_many", "retry_after": wait}, headers={"Retry-After": str(wait)})
        row.append(now)


def clear(key: str = "") -> None:
    """Успешный вход обнуляет счётчик; без ключа — всё (для тестов)."""
    with _LOCK:
        if key:
            _HITS.pop(key, None)
        else:
            _HITS.clear()
