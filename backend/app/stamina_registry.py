"""Языки движка stamina — загруженные до конца.

Реестр десктопа помечает себя загруженным до того, как прочитал языки. Десктопу это не мешает, а на сервере
два первых запроса приходят вместе, и второй получал пустой список: «язык не загрузился».
"""
from __future__ import annotations

import sys
import threading

from app.config import settings

_lock = threading.Lock()


def registry():
    with _lock:
        repo = str(settings.repo_root())
        if repo not in sys.path:
            sys.path.insert(0, repo)
        from stamina.i18n import set_language
        from stamina.languages.core import get_registry

        # Имена плагинов создаются при импорте через t() — фиксируем русский источник.
        set_language("ru")
        found = get_registry()
        found.all()
        return found
