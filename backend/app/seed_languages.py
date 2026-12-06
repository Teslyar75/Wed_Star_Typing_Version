"""Сид описателей языков: названия, флаг, уровни, наборы.

Берутся из плагинов десктопа при выпуске; в базе остаются, чтобы веб не
импортировал `stamina` ради списка языков.
"""

from __future__ import annotations

import json
import sys

from sqlalchemy import delete

from app.content_models import ContentLanguage
from app.db import SessionLocal, init_db


def _ensure_desktop_path() -> None:
    from app.config import settings

    root = str(settings.repo_root())
    if root not in sys.path:
        sys.path.insert(0, root)


def collect_languages() -> list[dict]:
    _ensure_desktop_path()
    from stamina.i18n import set_language
    from stamina.languages.core import get_registry

    set_language("ru")  # имена плагинов строятся через t() при импорте
    rows = []
    for order_no, plugin in enumerate(get_registry().all(), start=1):
        rows.append(
            {
                "code": plugin.code,
                "name_target": plugin.name_target,
                "name_native": plugin.name_native,
                "flag_emoji": plugin.flag_emoji,
                "cefr_levels": list(plugin.cefr_levels),
                "freq_sets": [
                    {
                        "id": item.id,
                        "size": item.size,
                        "name_en": item.name_en,
                        "name_target": item.name_target,
                        "short_code": item.short_code,
                    }
                    for item in plugin.freq_sets
                ],
                "thematic_sets": {
                    key: {
                        "id": value.id,
                        "name": value.name,
                        "description": value.description,
                        "word_slugs": list(value.word_slugs),
                    }
                    for key, value in plugin.thematic_sets.items()
                },
                "order_no": order_no,
            }
        )
    return rows


def seed_languages(version: str) -> dict:
    rows = collect_languages()
    init_db()
    with SessionLocal() as db:
        db.execute(delete(ContentLanguage))
        for item in rows:
            db.add(
                ContentLanguage(
                    content_version=version,
                    code=item["code"],
                    name_target=item["name_target"],
                    name_native=item["name_native"],
                    flag_emoji=item["flag_emoji"],
                    cefr_levels_json=json.dumps(item["cefr_levels"], ensure_ascii=False),
                    freq_sets_json=json.dumps(item["freq_sets"], ensure_ascii=False),
                    thematic_sets_json=json.dumps(item["thematic_sets"], ensure_ascii=False),
                    order_no=item["order_no"],
                )
            )
        db.commit()
    return {"version": version, "languages": [item["code"] for item in rows]}
