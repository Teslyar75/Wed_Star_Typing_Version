"""Чтение контента из общей базы: реализация `ContentSource` без десктопа.

Третья реализация рядом с `_LocalStaminaSource` (диск) и `_HttpContentSource`
(чужой сервис). Включается `CONTENT_SOURCE=db`.

Формы ответов совпадают с локальным источником: фронтенд не должен заметить
разницы. Данные лежат в `content_*` (см. `content_models.py`), наполняются
сидом из релиза десктопа.
"""

from __future__ import annotations

import json
from typing import Any

from sqlalchemy import func, select

from app.content_models import (
    ContentExample,
    ContentGrammarLesson,
    ContentGrammarTable,
    ContentLanguage,
    ContentLesson,
    ContentReference,
    ContentVersion,
    ContentWord,
)
from app.content_source import FreqSet, LanguagePluginMeta
from app.db import SessionLocal


def _loads(raw: str | None, default: Any) -> Any:
    if not raw:
        return default
    try:
        return json.loads(raw)
    except (TypeError, ValueError):
        return default


class _DbContentSource:
    """Контент поверх `content_*`. Только чтение, без импорта stamina."""

    def __init__(self) -> None:
        self._version: str | None = None

    # -- служебное ---------------------------------------------------------
    def _session(self):
        return SessionLocal()

    def content_version(self) -> str:
        """Активная версия контента; кэшируется до сброса."""
        if self._version is not None:
            return self._version
        with self._session() as db:
            row = db.execute(
                select(ContentVersion).where(ContentVersion.active == 1)
            ).scalars().first()
            if row is None:
                row = db.execute(
                    select(ContentVersion).order_by(ContentVersion.version.desc())
                ).scalars().first()
            self._version = row.version if row else "none"
        return self._version

    def reset(self) -> None:
        self._version = None

    def _meta(self, total: int, limit: int, next_cursor: str | None) -> dict[str, Any]:
        return {
            "content_version": self.content_version(),
            "total": total,
            "next_cursor": next_cursor,
            "limit": limit,
        }

    # -- языки -------------------------------------------------------------
    def manifest(self) -> dict[str, Any]:
        with self._session() as db:
            row = db.execute(
                select(ContentVersion).where(ContentVersion.active == 1)
            ).scalars().first()
            licenses = _loads(row.licenses if row else "", {})
            built = row.built_at.isoformat() if row and row.built_at else None
        return {
            "content_version": self.content_version(),
            "schema": 1,
            "languages": [meta.__dict__ for meta in self.languages()],
            "build_date": built,
            "licenses": licenses,
        }

    def _to_meta(self, row: ContentLanguage) -> LanguagePluginMeta:
        sets = []
        for item in _loads(row.freq_sets_json, []):
            sets.append(
                FreqSet(
                    id=str(item.get("id", "")),
                    size=int(item.get("size") or 0),
                    name_en=str(item.get("name_en", "")),
                    name_target=str(item.get("name_target", "")),
                    short_code=str(item.get("short_code", "")),
                )
            )
        return LanguagePluginMeta(
            code=row.code,
            name_native=row.name_native,
            name_target=row.name_target,
            flag_emoji=row.flag_emoji,
            cefr_levels=list(_loads(row.cefr_levels_json, [])),
            freq_sets=sets,
            thematic_sets=_loads(row.thematic_sets_json, {}),
        )

    def languages(self) -> list[LanguagePluginMeta]:
        with self._session() as db:
            rows = db.execute(
                select(ContentLanguage).order_by(ContentLanguage.order_no, ContentLanguage.code)
            ).scalars().all()
        return [self._to_meta(row) for row in rows]

    def language(self, code: str) -> LanguagePluginMeta | None:
        with self._session() as db:
            row = db.execute(
                select(ContentLanguage).where(ContentLanguage.code == code)
            ).scalars().first()
        return self._to_meta(row) if row else None

    # -- слова -------------------------------------------------------------
    def _entry(self, row: ContentWord) -> dict[str, Any]:
        morphology = _loads(row.morphology_json, {})
        return {
            "slug": row.slug,
            "lemma": row.lemma,
            "pos": row.pos,
            "language": row.lang,
            "cefr_level": row.cefr,
            "frequency_rank": row.rank,
            "frequency_band": row.band,
            "translations": _loads(row.translations_json, {}),
            "morphology": {
                "gender": morphology.get("gender") or row.gender or None,
                "german": morphology.get("german"),
                "spanish": morphology.get("spanish"),
                "french": morphology.get("french"),
                "italian": morphology.get("italian"),
                "english": morphology.get("english"),
            },
            "examples": self._examples_for(row.lang, row.slug),
            "audio_urls": _loads(morphology.get("audio_urls"), {}),
            "tags": [tag for tag in (row.tags or "").split(",") if tag],
            "source": row.source,
            "verified": bool(morphology.get("verified")),
            "ipa": str(morphology.get("ipa") or ""),
            "respelling": str(morphology.get("respelling") or ""),
        }

    def _examples_for(self, code: str, slug: str) -> list[dict[str, Any]]:
        with self._session() as db:
            rows = db.execute(
                select(ContentExample)
                .where(ContentExample.lang == code)
                .where(ContentExample.word_slugs_json.like(f'%"{slug}"%'))
                .order_by(ContentExample.id)
            ).scalars().all()
        return [self._example(row) for row in rows]

    @staticmethod
    def _example(row: ContentExample) -> dict[str, Any]:
        return {
            "id": row.external_id,
            "text": row.text,
            "translation": row.translation,
            "source": row.source,
            "cefr_level": row.cefr,
            "audio_url": None,
            "tags": [],
            "word_slugs": _loads(row.word_slugs_json, []),
        }

    def decks(self, code: str, level: str | None = None) -> list[dict[str, Any]]:
        meta = self.language(code)
        if meta is None:
            return []
        with self._session() as db:
            counts = dict(
                db.execute(
                    select(ContentWord.band, func.count())
                    .where(ContentWord.lang == code)
                    .group_by(ContentWord.band)
                ).all()
            )
        result = []
        for freq in meta.freq_sets:
            size = int(counts.get(freq.id) or 0)
            if not size:
                continue
            result.append(
                {
                    "id": freq.id,
                    "level": freq.id[0] if freq.id else "",
                    "band": freq.id,
                    "size": size,
                    "short_code": freq.short_code,
                }
            )
        if level:
            result = [d for d in result if d.get("level", "").upper() == level.upper()]
        return result

    def cards(
        self, code: str, deck_id: str, cursor: str | None = None, limit: int = 50
    ) -> dict[str, Any]:
        offset = int(cursor) if cursor else 0
        limit = max(1, min(int(limit or 50), 100))
        with self._session() as db:
            base = select(ContentWord).where(ContentWord.lang == code, ContentWord.band == deck_id)
            total = db.execute(
                select(func.count()).select_from(base.subquery())
            ).scalar() or 0
            rows = db.execute(
                base.order_by(ContentWord.rank, ContentWord.slug).offset(offset).limit(limit)
            ).scalars().all()
        next_cursor = str(offset + limit) if offset + limit < total else None
        return {"data": [self._entry(row) for row in rows], "meta": self._meta(total, limit, next_cursor)}

    def card(self, code: str, slug: str) -> dict[str, Any] | None:
        with self._session() as db:
            row = db.execute(
                select(ContentWord).where(ContentWord.lang == code, ContentWord.slug == slug)
            ).scalars().first()
        return self._entry(row) if row else None

    def search(
        self,
        code: str,
        query: str,
        filters: dict[str, Any] | None = None,
        cursor: str | None = None,
        limit: int = 50,
    ) -> dict[str, Any]:
        offset = int(cursor) if cursor else 0
        limit = max(1, min(int(limit or 50), 100))
        needle = (query or "").strip().casefold()
        filters = filters or {}
        with self._session() as db:
            stmt = select(ContentWord).where(ContentWord.lang == code)
            if needle:
                stmt = stmt.where(func.lower(ContentWord.lemma).like(f"%{needle}%"))
            if filters.get("level"):
                stmt = stmt.where(ContentWord.cefr == str(filters["level"]).upper())
            if filters.get("band"):
                stmt = stmt.where(ContentWord.band == filters["band"])
            if filters.get("pos"):
                stmt = stmt.where(ContentWord.pos == filters["pos"])
            total = db.execute(select(func.count()).select_from(stmt.subquery())).scalar() or 0
            rows = db.execute(
                stmt.order_by(ContentWord.rank, ContentWord.slug).offset(offset).limit(limit)
            ).scalars().all()
        next_cursor = str(offset + limit) if offset + limit < total else None
        return {"data": [self._entry(row) for row in rows], "meta": self._meta(total, limit, next_cursor)}

    def sentences(
        self, code: str, slug: str | None = None, cursor: str | None = None, limit: int = 50
    ) -> dict[str, Any]:
        if slug:
            data = self._examples_for(code, slug)
            return {"data": data, "meta": self._meta(len(data), limit, None)}
        offset = int(cursor) if cursor else 0
        limit = max(1, min(int(limit or 50), 100))
        with self._session() as db:
            total = db.execute(
                select(func.count()).select_from(
                    select(ContentExample).where(ContentExample.lang == code).subquery()
                )
            ).scalar() or 0
            rows = db.execute(
                select(ContentExample)
                .where(ContentExample.lang == code)
                .order_by(ContentExample.id)
                .offset(offset)
                .limit(limit)
            ).scalars().all()
        next_cursor = str(offset + limit) if offset + limit < total else None
        return {"data": [self._example(row) for row in rows], "meta": self._meta(total, limit, next_cursor)}

    # -- грамматика --------------------------------------------------------
    def grammar_levels(self, code: str) -> list[dict[str, Any]]:
        with self._session() as db:
            rows = db.execute(
                select(ContentGrammarLesson.level, func.count())
                .where(ContentGrammarLesson.lang == code)
                .group_by(ContentGrammarLesson.level)
                .order_by(ContentGrammarLesson.level)
            ).all()
        return [{"code": level or "", "lessons": count} for level, count in rows]

    def grammar_lessons(
        self, code: str, level: str | None = None
    ) -> list[dict[str, Any]]:
        with self._session() as db:
            stmt = select(ContentGrammarLesson).where(ContentGrammarLesson.lang == code)
            if level:
                stmt = stmt.where(ContentGrammarLesson.level == level.upper())
            rows = db.execute(
                stmt.order_by(ContentGrammarLesson.order_no, ContentGrammarLesson.lesson_id)
            ).scalars().all()
        return [
            {
                "id": row.lesson_id,
                "order": row.order_no,
                "level": row.level,
                "title": row.title_key,
                "subtitle": row.subtitle_key,
                "topics": _loads(row.body_json, {}).get("topics", []),
            }
            for row in rows
        ]

    def grammar_lesson(self, code: str, lesson_id: str) -> dict[str, Any] | None:
        with self._session() as db:
            row = db.execute(
                select(ContentGrammarLesson).where(
                    ContentGrammarLesson.lang == code,
                    ContentGrammarLesson.lesson_id == lesson_id,
                )
            ).scalars().first()
        if row is None:
            return None
        body = _loads(row.body_json, {})
        body.setdefault("id", row.lesson_id)
        body.setdefault("title", row.title_key)
        body.setdefault("subtitle", row.subtitle_key)
        body.setdefault("level", row.level)
        return body

    def grammar_tables(self, code: str, level: str | None = None) -> list[dict[str, Any]]:
        with self._session() as db:
            rows = db.execute(
                select(ContentGrammarTable)
                .where(ContentGrammarTable.lang == code)
                .order_by(ContentGrammarTable.table_id)
            ).scalars().all()
        out = []
        for row in rows:
            body = _loads(row.body_json, {})
            body.setdefault("id", row.table_id)
            body.setdefault("title", row.title_key)
            if level and str(body.get("level", "")).upper() != level.upper():
                continue
            out.append(body)
        return out

    def grammar_check(
        self, code: str, lesson_id: str, drill_id: str, answer: str
    ) -> dict[str, Any]:
        raise NotImplementedError("grammar_check handled by BFF")

    # -- тренажёры ---------------------------------------------------------
    def trainer_lessons(self, trainer: str) -> list[dict[str, Any]]:
        with self._session() as db:
            rows = db.execute(
                select(ContentLesson)
                .where(ContentLesson.trainer == trainer)
                .order_by(ContentLesson.order_no, ContentLesson.lesson_id)
            ).scalars().all()
        out = []
        for row in rows:
            body = _loads(row.body_json, {})
            body.setdefault("id", row.lesson_id)
            body.setdefault("title", row.title_key)
            body.setdefault("keys", row.keys)
            out.append(body)
        return out

    def trainer_lesson(self, trainer: str, lesson_id: str) -> dict[str, Any] | None:
        with self._session() as db:
            row = db.execute(
                select(ContentLesson).where(
                    ContentLesson.trainer == trainer, ContentLesson.lesson_id == lesson_id
                )
            ).scalars().first()
        if row is None:
            return None
        body = _loads(row.body_json, {})
        body.setdefault("id", row.lesson_id)
        body.setdefault("title", row.title_key)
        body.setdefault("keys", row.keys)
        return body

    def trainer_references(self, trainer: str) -> list[dict[str, Any]]:
        with self._session() as db:
            rows = db.execute(
                select(ContentReference)
                .where(ContentReference.trainer == trainer)
                .order_by(ContentReference.order_no, ContentReference.topic_id)
            ).scalars().all()
        return [
            {
                "id": row.topic_id,
                "title": row.title_key,
                "blurb": row.blurb_key,
                "theory": _loads(row.theory_json, []),
                "commands": _loads(row.entries_json, []),
            }
            for row in rows
        ]
