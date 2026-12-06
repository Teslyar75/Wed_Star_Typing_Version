"""Общие списки языков и словарь интерфейса из основного сервиса.

Мобильный клиент не хранит свою копию языков и переводов: реестр плагинов и
таблицы stamina/i18n — единственный источник. Поверх таблицы лежит небольшой
слой фраз мобильного интерфейса (app/data/mobile_i18n), чтобы подписи экранов,
которых нет на десктопе, тоже переводились централизованно.
"""
import json
import sys
from functools import lru_cache
from pathlib import Path

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from app.auth_deps import get_optional_pilot
from app.config import settings
from app.db import get_db
from app.pilots import Pilot

router = APIRouter(prefix="/api", tags=["languages"])

MOBILE_I18N = Path(__file__).resolve().parent / "data" / "mobile_i18n"

#: Флаги для языков интерфейса (у плагинов обучения флаг есть в name_native/flag_emoji).
UI_FLAGS = {
    "ru": "🇷🇺", "uk": "🇺🇦", "en": "🇬🇧", "de": "🇩🇪",
    "es": "🇪🇸", "fr": "🇫🇷", "it": "🇮🇹",
}


def _desktop_repo() -> Path:
    return settings.repo_root()


def _ensure_repo_path() -> None:
    repo = str(_desktop_repo())
    if repo not in sys.path:
        sys.path.insert(0, repo)


@lru_cache(maxsize=1)
def learnable_codes() -> tuple[str, ...]:
    """Коды языков обучения из LanguageRegistry плагинов основного приложения."""
    _ensure_repo_path()
    try:
        from stamina.i18n import set_language
        from stamina.languages.core import get_registry

        # Имена плагинов создаются при импорте через t() — фиксируем русский источник.
        set_language("ru")
        return tuple(p.code for p in get_registry().all())
    except Exception:
        return ()


@lru_cache(maxsize=1)
def interface_codes() -> tuple[str, ...]:
    """Коды языков интерфейса из stamina.i18n (не из мобильного клиента)."""
    _ensure_repo_path()
    try:
        from stamina.i18n import LANGS
        return tuple(LANGS)
    except Exception:
        return ()


@lru_cache(maxsize=8)
def _table(code: str) -> dict[str, str]:
    """Таблица основного сервиса + мобильный слой поверх неё."""
    data: dict[str, str] = {}
    path = _desktop_repo() / "stamina" / "i18n" / f"{code}.json"
    try:
        raw = json.loads(path.read_text(encoding="utf-8"))
        data = {k: v for k, v in raw.items() if isinstance(v, str) and v}
    except (OSError, ValueError):
        pass

    overlay = MOBILE_I18N / f"{code}.json"
    try:
        raw = json.loads(overlay.read_text(encoding="utf-8"))
        data.update({k: v for k, v in raw.items() if isinstance(v, str) and v})
    except (OSError, ValueError):
        pass
    return data


@router.get("/languages")
def languages(
    db: Session = Depends(get_db),
    pilot: Pilot | None = Depends(get_optional_pilot),
) -> dict:
    """Все языки, которые можно учить в основном приложении.

    Плашка показывает уровень и заполнение — как в десктопном отсеке:
    уровень считается по XP пилота в этом языке.
    """
    _ensure_repo_path()
    try:
        from stamina.languages.core import get_registry

        plugins = get_registry().all()
    except Exception:
        return {"languages": []}
    rows = []
    from app.api_language_learning import _sections
    from app.language_badge import badge_for
    from app.language_progress import load_progress

    pid = pilot.id if pilot else 0
    for plugin in plugins:
        # Разделы считаются по фактически доступному контенту плагина,
        # а не по списку заявленных возможностей.
        sections = _sections(plugin)
        xp_total = 0
        cards_known = cards_total = 0
        if pid:
            progress = load_progress(db, pid, plugin.code)
            xp_total = int(progress.data.get("xp", {}).get("total", 0) or 0)
            cards = progress.data.get("cards") or {}
            cards_total = len(cards)
            cards_known = sum(
                1 for card in cards.values()
                if isinstance(card, dict) and (card.get("known") or card.get("learned"))
            )
        badge = badge_for(xp_total, cards_total, cards_known)
        rows.append(
            {
                "code": plugin.code,
                "name": plugin.name_target,
                "native_name": plugin.name_native,
                "flag": plugin.flag_emoji,
                "available_sections": sections,
                "xp": xp_total,
                **badge,
            }
        )
    return {"languages": rows}


@router.get("/ui-languages")
def ui_languages() -> dict:
    """Языки, на которых сервис умеет показывать интерфейс."""
    _ensure_repo_path()
    try:
        from stamina.i18n import DRAFT, LANGS
        rows = [
            {
                "code": code,
                "name": name,
                "native_name": name,
                "flag": UI_FLAGS.get(code, ""),
                "draft": code in DRAFT,
            }
            for code, name in LANGS.items()
        ]
    except Exception:
        rows = []
    return {"languages": rows}


@router.get("/i18n/{code}")
def ui_dictionary(code: str) -> dict:
    """Словарь интерфейса для выбранного языка (русские фразы — ключи)."""
    if code not in interface_codes():
        raise HTTPException(404, "unknown interface language")
    return {"code": code, "strings": _table(code)}
