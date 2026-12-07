"""Словарь языка поверх общей базы: заменяет импорт `stamina` в рантайме.

Отдаёт те же методы, что `VocabSource` десктопа (`get_word`, `get_slugs_by_cefr`,
`get_slugs_by_freq_band`, `search`, `get_set`), поэтому вызывающий код не меняется.
Данные кладёт `seed_vocab.py` из десктопной базы — дублей нет, источник один.
"""

from __future__ import annotations

import json
from typing import Any

from sqlalchemy import func, select

from app.content_models import ContentExample, ContentWord
from app.db import SessionLocal


def _loads(raw: str | None, default: Any) -> Any:
    if not raw:
        return default
    try:
        return json.loads(raw)
    except (TypeError, ValueError):
        return default


class DbVocabSource:
    """Словарь одного языка из `content_words` + `content_examples`."""

    def __init__(self, code: str) -> None:
        self.code = code

    # -- слова -------------------------------------------------------------
    def get_word(self, slug: str):
        """Слово по slug. Читаем своей сессией: source может жить дольше одной."""
        from sqlalchemy import select

        from app.content_models import ContentWord

        with SessionLocal() as db:
            row = db.execute(
                select(ContentWord).where(ContentWord.lang == self.code, ContentWord.slug == slug)
            ).scalars().first()
        if row is None:
            return None
        data = {
            "slug": row.slug,
            "lemma": row.lemma,
            "pos": row.pos,
            "language": row.lang,
            "cefr_level": row.cefr,
            "frequency_rank": row.rank,
            "frequency_band": row.band,
            "translations": _loads(row.translations_json, {}),
            "morphology": _loads(row.morphology_json, {}),
            "examples": self._examples(slug),
            "tags": [tag for tag in (row.tags or "").split(",") if tag],
            "source": row.source,
        }
        return _dict_to_entry(data)

    def _examples(self, slug: str) -> list[dict]:
        from sqlalchemy import select

        with SessionLocal() as db:
            rows = db.execute(
                select(ContentExample)
                .where(ContentExample.lang == self.code)
                .where(ContentExample.word_slugs_json.like(f'%"{slug}"%'))
                .order_by(ContentExample.id)
            ).scalars().all()
        return [
            {
                "id": row.external_id,
                "text": row.text,
                "translation": row.translation,
                "source": row.source,
                "cefr_level": row.cefr,
                "audio_url": None,
                "tags": [],
                "word_slugs": _loads(row.word_slugs_json, []),
            }
            for row in rows
        ]

    def get_all_slugs(self) -> list[str]:
        with SessionLocal() as db:
            rows = db.execute(
                select(ContentWord.slug).where(ContentWord.lang == self.code).order_by(ContentWord.slug)
            ).all()
        return [row[0] for row in rows]

    def get_slugs_by_freq_band(self, band: str) -> list[str]:
        with SessionLocal() as db:
            rows = db.execute(
                select(ContentWord.slug)
                .where(ContentWord.lang == self.code, ContentWord.band == band)
                .order_by(ContentWord.rank, ContentWord.slug)
            ).all()
        return [row[0] for row in rows]

    def get_slugs_by_cefr(self, level: str) -> list[str]:
        with SessionLocal() as db:
            rows = db.execute(
                select(ContentWord.slug)
                .where(ContentWord.lang == self.code, ContentWord.cefr == level.upper())
                .order_by(ContentWord.rank, ContentWord.slug)
            ).all()
        return [row[0] for row in rows]

    def search(self, query: str, filters: dict | None = None):
        from app.content_db_source import _DbContentSource

        page = _DbContentSource().search(self.code, query, filters, limit=40)
        return [_dict_to_entry(item) for item in page.get("data", [])]

    def get_set(self, set_id: str) -> list[Any]:
        slugs = self.get_slugs_by_freq_band(set_id)[:500]
        if not slugs:
            slugs = self.get_slugs_by_cefr(set_id.upper())[:500]
        out = []
        for slug in slugs:
            entry = self.get_word(slug)
            if entry is not None:
                out.append(entry)
        return out

    # -- счётчики для экранов ---------------------------------------------
    def count_all(self) -> int:
        with SessionLocal() as db:
            return int(
                db.execute(
                    select(func.count()).select_from(ContentWord).where(ContentWord.lang == self.code)
                ).scalar()
                or 0
            )

    def count_band(self, band: str) -> int:
        with SessionLocal() as db:
            return int(
                db.execute(
                    select(func.count())
                    .select_from(ContentWord)
                    .where(ContentWord.lang == self.code, ContentWord.band == band)
                ).scalar()
                or 0
            )


def _dict_to_entry(data: dict | None):
    """Словарь из `_DbContentSource` → объект, который ждёт код десктопа."""
    if not data:
        return None
    from types import SimpleNamespace

    from app.content_source import _dict_to_entry as convert

    return convert(data)
