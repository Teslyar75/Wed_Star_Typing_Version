"""Первые запросы после старта приходят вместе: каждый должен увидеть все языки."""
from __future__ import annotations

import threading
import time

import pytest

from app import stamina_registry
from app.config import settings


@pytest.mark.skipif(not settings.stamina_available(), reason="нет движка stamina")
def test_first_requests_together(monkeypatch):
    stamina_registry.registry()                       # чтобы stamina была в sys.path
    from stamina.languages import core
    from stamina.languages.core.registry import LanguageRegistry

    class Slow(LanguageRegistry):
        def _load_plugin(self, lang_dir):
            time.sleep(0.02)
            super()._load_plugin(lang_dir)

    fresh = Slow()
    monkeypatch.setattr(core, "get_registry", lambda: fresh)
    seen: list[int] = []
    threads = [threading.Thread(target=lambda: seen.append(len(stamina_registry.registry().all()))) for _ in range(4)]
    for t in threads:
        t.start()
    for t in threads:
        t.join()
    assert len(seen) == 4 and len(set(seen)) == 1 and seen[0] >= 4
