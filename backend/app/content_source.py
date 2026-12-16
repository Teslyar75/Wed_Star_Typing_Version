"""Content source adapter for language learning data.

This module provides a protocol for content sources and their implementations:
- LocalStaminaSource: wraps the local stamina package import (current behavior)
- HttpContentSource: HTTP client to a remote content API with ETag caching

The CONTENT_SOURCE environment variable controls which source is used:
- "local" (default): uses LocalStaminaSource
- "db": reads shared content tables from the application database
- "http": uses HttpContentSource with CONTENT_API_URL and CONTENT_API_TOKEN
"""
from __future__ import annotations

import os
import threading
from dataclasses import dataclass
from functools import lru_cache
from typing import Any, Protocol, runtime_checkable

import httpx

from app.config import settings


# --- Protocol ----------------------------------------------------------------


@dataclass
class FreqSet:
    id: str
    size: int
    name_en: str
    name_target: str
    short_code: str


@dataclass
class LanguagePluginMeta:
    code: str
    name_native: str
    name_target: str
    flag_emoji: str
    cefr_levels: list[str]
    freq_sets: list[FreqSet]
    thematic_sets: dict[str, Any]


from typing import Protocol, runtime_checkable

@runtime_checkable
class ContentSource(Protocol):
    """Abstract protocol for language content sources."""

    def manifest(self) -> dict[str, Any]:
        """Return manifest with content_version, schema, languages list, etc."""
        ...

    def languages(self) -> list[LanguagePluginMeta]:
        """Return all available language plugins metadata."""
        ...

    def language(self, code: str) -> LanguagePluginMeta | None:
        """Return single language plugin metadata by code."""
        ...

    def decks(self, code: str, level: str | None = None) -> list[dict[str, Any]]:
        """Return decks/lessons for a language, optionally filtered by level."""
        ...

    def cards(
        self, code: str, deck_id: str, cursor: str | None = None, limit: int = 50
    ) -> dict[str, Any]:
        """Return paginated cards for a deck."""
        ...

    def card(self, code: str, slug: str) -> dict[str, Any] | None:
        """Return full card data for a word slug."""
        ...

    def search(
        self,
        code: str,
        query: str,
        filters: dict[str, Any] | None = None,
        cursor: str | None = None,
        limit: int = 50,
    ) -> dict[str, Any]:
        """Search cards by query with optional filters and pagination."""
        ...

    def sentences(
        self, code: str, slug: str | None = None, cursor: str | None = None, limit: int = 50
    ) -> dict[str, Any]:
        """Return sentences for a word or all sentences with pagination."""
        ...

    def grammar_levels(self, code: str) -> list[dict[str, Any]]:
        """Return grammar levels for a language."""
        ...

    def grammar_lessons(
        self, code: str, level: str | None = None
    ) -> list[dict[str, Any]]:
        """Return grammar lessons for a language, optionally filtered by level."""
        ...

    def grammar_lesson(self, code: str, lesson_id: str) -> dict[str, Any] | None:
        """Return detailed grammar lesson data."""
        ...

    def grammar_tables(self, code: str, level: str | None = None) -> list[dict[str, Any]]:
        """Return grammar tables for a language."""
        ...

    def grammar_check(
        self, code: str, lesson_id: str, drill_id: str, answer: str
    ) -> dict[str, Any]:
        """Check a grammar answer."""
        ...


# --- LocalStaminaSource ------------------------------------------------------


class _LocalStaminaSource(ContentSource):
    """Local content source using the stamina package directly.

    This preserves the current behavior of importing stamina in-process.
    """

    def __init__(self):
        self._lock = threading.RLock()  # _get_engine/_get_vocab вызывают _get_registry под тем же замком
        self._registry = None
        self._vocab_cache: dict[str, Any] = {}
        self._engine_cache: dict[str, Any] = {}

    def _ensure_repo_path(self) -> None:
        import sys

        repo = str(settings.repo_root())
        if repo not in sys.path:
            sys.path.insert(0, repo)

    def _get_registry(self):
        if self._registry is None:
            with self._lock:
                if self._registry is None:
                    self._ensure_repo_path()
                    from stamina.i18n import set_language
                    from stamina.languages.core import get_registry

                    set_language("ru")
                    self._registry = get_registry()
        return self._registry

    def _get_vocab(self, code: str):
        if code not in self._vocab_cache:
            with self._lock:
                if code not in self._vocab_cache:
                    plugin = self._get_registry().get(code)
                    if plugin is None:
                        return None
                    self._vocab_cache[code] = plugin.load_vocab()
        return self._vocab_cache.get(code)

    def _get_engine(self, code: str):
        if code not in self._engine_cache:
            with self._lock:
                if code not in self._engine_cache:
                    plugin = self._get_registry().get(code)
                    if plugin is None:
                        return None
                    try:
                        self._engine_cache[code] = plugin.get_grammar_engine()
                    except Exception:
                        self._engine_cache[code] = None
        return self._engine_cache.get(code)

    def _plugin_meta(self, plugin) -> LanguagePluginMeta:
        return LanguagePluginMeta(
            code=plugin.code,
            name_native=plugin.name_native,
            name_target=plugin.name_target,
            flag_emoji=plugin.flag_emoji,
            cefr_levels=list(plugin.cefr_levels),
            freq_sets=[
                FreqSet(
                    id=f.id,
                    size=f.size,
                    name_en=f.name_en,
                    name_target=f.name_target,
                    short_code=f.short_code,
                )
                for f in plugin.freq_sets
            ],
            thematic_sets={
                k: {"id": v.id, "name": v.name, "description": v.description, "word_slugs": list(v.word_slugs)}
                for k, v in plugin.thematic_sets.items()
            },
        )

    def manifest(self) -> dict[str, Any]:
        return {
            "content_version": "local",
            "schema": 1,
            "languages": [self._plugin_meta(p).__dict__ for p in self._get_registry().all()],
            "build_date": None,
            "licenses": {},
        }

    def languages(self) -> list[LanguagePluginMeta]:
        return [self._plugin_meta(p) for p in self._get_registry().all()]

    def language(self, code: str) -> LanguagePluginMeta | None:
        plugin = self._get_registry().get(code)
        if plugin is None:
            return None
        return self._plugin_meta(plugin)

    def decks(self, code: str, level: str | None = None) -> list[dict[str, Any]]:
        plugin = self._get_registry().get(code)
        if plugin is None:
            return []
        vocab = self._get_vocab(code)
        if vocab is None:
            return []
        result = []
        for freq in plugin.freq_sets:
            slugs = vocab.get_slugs_by_freq_band(freq.id)
            if not slugs:
                continue
            result.append(
                {
                    "id": freq.id,
                    "level": freq.id[0] if freq.id else "",
                    "band": freq.id,
                    "size": len(slugs),
                    "short_code": freq.short_code,
                }
            )
        if level:
            result = [d for d in result if d.get("level", "").upper() == level.upper()]
        return result

    def cards(
        self, code: str, deck_id: str, cursor: str | None = None, limit: int = 50
    ) -> dict[str, Any]:
        vocab = self._get_vocab(code)
        if vocab is None:
            return {"data": [], "meta": {"content_version": "local", "total": 0, "next_cursor": None, "limit": limit}}
        slugs = vocab.get_slugs_by_freq_band(deck_id)
        if not slugs:
            return {"data": [], "meta": {"content_version": "local", "total": 0, "next_cursor": None, "limit": limit}}
        offset = int(cursor) if cursor else 0
        page_slugs = slugs[offset : offset + limit]
        data = []
        for slug in page_slugs:
            entry = vocab.get_word(slug)
            if entry:
                data.append(self._serialize_entry(entry))
        next_cursor = str(offset + limit) if offset + limit < len(slugs) else None
        return {
            "data": data,
            "meta": {
                "content_version": "local",
                "total": len(slugs),
                "next_cursor": next_cursor,
                "limit": limit,
            },
        }

    def card(self, code: str, slug: str) -> dict[str, Any] | None:
        vocab = self._get_vocab(code)
        if vocab is None:
            return None
        entry = vocab.get_word(slug)
        if entry is None:
            return None
        return self._serialize_entry(entry)

    def search(
        self,
        code: str,
        query: str,
        filters: dict[str, Any] | None = None,
        cursor: str | None = None,
        limit: int = 50,
    ) -> dict[str, Any]:
        vocab = self._get_vocab(code)
        if vocab is None:
            return {"data": [], "meta": {"content_version": "local", "total": 0, "next_cursor": None, "limit": limit}}
        results = vocab.search(query, filters)
        offset = int(cursor) if cursor else 0
        page = results[offset : offset + limit]
        data = [self._serialize_entry(e) for e in page]
        next_cursor = str(offset + limit) if offset + limit < len(results) else None
        return {
            "data": data,
            "meta": {"content_version": "local", "total": len(results), "next_cursor": next_cursor, "limit": limit},
        }

    def sentences(
        self, code: str, slug: str | None = None, cursor: str | None = None, limit: int = 50
    ) -> dict[str, Any]:
        vocab = self._get_vocab(code)
        if vocab is None:
            return {"data": [], "meta": {"content_version": "local", "total": 0, "next_cursor": None, "limit": limit}}
        if slug:
            entry = vocab.get_word(slug)
            if entry is None or not entry.examples:
                return {"data": [], "meta": {"content_version": "local", "total": 0, "next_cursor": None, "limit": limit}}
            data = [
                {
                    "id": ex.id,
                    "text": ex.text,
                    "translation": ex.translation,
                    "source": ex.source,
                    "cefr_level": ex.cefr_level,
                    "audio_url": ex.audio_url,
                    "tags": list(ex.tags),
                    "word_slugs": list(ex.word_slugs),
                }
                for ex in entry.examples
            ]
            return {"data": data, "meta": {"content_version": "local", "total": len(data), "next_cursor": None, "limit": limit}}
        # All sentences - not directly supported by local vocab, return empty
        return {"data": [], "meta": {"content_version": "local", "total": 0, "next_cursor": None, "limit": limit}}

    def grammar_levels(self, code: str) -> list[dict[str, Any]]:
        engine = self._get_engine(code)
        if engine is None or not hasattr(engine, "levels"):
            return []
        return engine.levels()

    def grammar_lessons(
        self, code: str, level: str | None = None
    ) -> list[dict[str, Any]]:
        engine = self._get_engine(code)
        if engine is None:
            return []
        if hasattr(engine, "lesson_summaries") and level:
            return engine.lesson_summaries(level.upper())
        lessons = engine.lessons(level.upper() if level else None)
        return [
            {
                "id": l.get("id", ""),
                "order": l.get("order", i),
                "level": l.get("level", level or ""),
                "subtitle": l.get("subtitle", ""),
                "topics": l.get("topics", []),
                "title": l.get("title", ""),
            }
            for i, l in enumerate(lessons, 1)
        ]

    def grammar_lesson(self, code: str, lesson_id: str) -> dict[str, Any] | None:
        engine = self._get_engine(code)
        if engine is None:
            return None
        return engine.lesson(lesson_id)

    def grammar_tables(self, code: str, level: str | None = None) -> list[dict[str, Any]]:
        engine = self._get_engine(code)
        if engine is None or not hasattr(engine, "tables"):
            return []
        return engine.tables(level.upper() if level else None)

    def grammar_check(
        self, code: str, lesson_id: str, drill_id: str, answer: str
    ) -> dict[str, Any]:
        # This is handled by the BFF layer with plugin engine
        # LocalStaminaSource doesn't implement this directly
        raise NotImplementedError("grammar_check handled by BFF")

    def _serialize_entry(self, entry) -> dict[str, Any]:
        return {
            "slug": entry.slug,
            "lemma": entry.lemma,
            "pos": entry.pos,
            "language": entry.language,
            "cefr_level": entry.cefr_level,
            "frequency_rank": entry.frequency_rank,
            "frequency_band": entry.frequency_band,
            "translations": entry.translations,
            "morphology": {
                "gender": entry.morphology.gender,
                "german": entry.morphology.german.__dict__ if entry.morphology.german else None,
                "spanish": entry.morphology.spanish.__dict__ if entry.morphology.spanish else None,
                "french": entry.morphology.french.__dict__ if entry.morphology.french else None,
                "italian": entry.morphology.italian.__dict__ if entry.morphology.italian else None,
                "english": entry.morphology.english.__dict__ if entry.morphology.english else None,
            },
            "examples": [
                {
                    "id": ex.id,
                    "text": ex.text,
                    "translation": ex.translation,
                    "source": ex.source,
                    "cefr_level": ex.cefr_level,
                    "audio_url": ex.audio_url,
                    "tags": list(ex.tags),
                    "word_slugs": list(ex.word_slugs),
                }
                for ex in entry.examples
            ],
            "audio_urls": entry.audio_urls,
            "tags": list(entry.tags),
            "source": entry.source,
            "verified": entry.verified,
            "ipa": entry.ipa,
            "respelling": entry.respelling,
        }


# --- HttpContentSource -------------------------------------------------------


class _HttpContentSource(ContentSource):
    """HTTP content source connecting to a remote stamina-content API."""

    def __init_subclass__(cls, **kwargs):
        super().__init_subclass__(**kwargs)

    def __init__(
        self,
        base_url: str,
        token: str | None = None,
        timeout: float = 10.0,
        max_retries: int = 2,
    ):
        self.base_url = base_url.rstrip("/")
        self.token = token
        self.timeout = timeout
        self.max_retries = max_retries
        self._client: httpx.Client | None = None
        self._etag_cache: dict[str, str] = {}
        self._lock = threading.RLock()  # _get_engine/_get_vocab вызывают _get_registry под тем же замком

    def _get_client(self) -> httpx.Client:
        if self._client is None:
            with self._lock:
                if self._client is None:
                    self._client = httpx.Client(
                        base_url=self.base_url,
                        timeout=self.timeout,
                        headers={"Authorization": f"Bearer {self.token}"} if self.token else {},
                    )
        return self._client

    def _request(
        self, method: str, path: str, params: dict | None = None, json: dict | None = None, etag_key: str | None = None
    ) -> httpx.Response:
        client = self._get_client()
        headers = {}
        if etag_key and etag_key in self._etag_cache:
            headers["If-None-Match"] = self._etag_cache[etag_key]

        for attempt in range(self.max_retries + 1):
            try:
                resp = client.request(method, path, params=params, json=json, headers=headers)
                if resp.status_code == 304 and etag_key:
                    # Return cached response (caller should handle)
                    raise httpx.Response(304, request=resp.request)
                if resp.status_code >= 400:
                    resp.raise_for_status()
                if etag_key and "ETag" in resp.headers:
                    self._etag_cache[etag_key] = resp.headers["ETag"]
                return resp
            except httpx.RequestError:
                if attempt == self.max_retries:
                    raise
        raise RuntimeError("unreachable")

    def manifest(self) -> dict[str, Any]:
        resp = self._request("GET", "/content/v1/manifest", etag_key="manifest")
        return resp.json()

    def languages(self) -> list[LanguagePluginMeta]:
        resp = self._request("GET", "/content/v1/languages", etag_key="languages")
        data = resp.json()
        return [LanguagePluginMeta(**item) for item in data.get("data", [])]

    def language(self, code: str) -> LanguagePluginMeta | None:
        resp = self._request("GET", f"/content/v1/languages/{code}", etag_key=f"language:{code}")
        data = resp.json()
        if "data" in data:
            return LanguagePluginMeta(**data["data"])
        return None

    def decks(self, code: str, level: str | None = None) -> list[dict[str, Any]]:
        params = {"level": level} if level else None
        resp = self._request("GET", f"/content/v1/languages/{code}/decks", params=params, etag_key=f"decks:{code}:{level or 'all'}")
        data = resp.json()
        return data.get("data", [])

    def cards(
        self, code: str, deck_id: str, cursor: str | None = None, limit: int = 50
    ) -> dict[str, Any]:
        params = {"limit": limit}
        if cursor:
            params["cursor"] = cursor
        resp = self._request("GET", f"/content/v1/languages/{code}/decks/{deck_id}/cards", params=params)
        return resp.json()

    def card(self, code: str, slug: str) -> dict[str, Any] | None:
        resp = self._request("GET", f"/content/v1/languages/{code}/cards/{slug}")
        if resp.status_code == 404:
            return None
        data = resp.json()
        return data.get("data")

    def search(
        self,
        code: str,
        query: str,
        filters: dict[str, Any] | None = None,
        cursor: str | None = None,
        limit: int = 50,
    ) -> dict[str, Any]:
        params = {"q": query, "limit": limit}
        if cursor:
            params["cursor"] = cursor
        if filters:
            for k, v in filters.items():
                params[k] = v
        resp = self._request("GET", f"/content/v1/languages/{code}/cards", params=params)
        return resp.json()

    def sentences(
        self, code: str, slug: str | None = None, cursor: str | None = None, limit: int = 50
    ) -> dict[str, Any]:
        if slug:
            params = {"limit": limit}
            if cursor:
                params["cursor"] = cursor
            resp = self._request("GET", f"/content/v1/languages/{code}/cards/{slug}/sentences", params=params)
        else:
            params = {"limit": limit}
            if cursor:
                params["cursor"] = cursor
            resp = self._request("GET", f"/content/v1/languages/{code}/sentences", params=params)
        return resp.json()

    def grammar_levels(self, code: str) -> list[dict[str, Any]]:
        resp = self._request("GET", f"/content/v1/languages/{code}/grammar/levels", etag_key=f"grammar:levels:{code}")
        data = resp.json()
        return data.get("data", [])

    def grammar_lessons(
        self, code: str, level: str | None = None
    ) -> list[dict[str, Any]]:
        params = {"level": level} if level else None
        resp = self._request(
            "GET",
            f"/content/v1/languages/{code}/grammar/lessons",
            params=params,
            etag_key=f"grammar:lessons:{code}:{level or 'all'}",
        )
        data = resp.json()
        return data.get("data", [])

    def grammar_lesson(self, code: str, lesson_id: str) -> dict[str, Any] | None:
        resp = self._request("GET", f"/content/v1/languages/{code}/grammar/lessons/{lesson_id}")
        if resp.status_code == 404:
            return None
        data = resp.json()
        return data.get("data")

    def grammar_tables(self, code: str, level: str | None = None) -> list[dict[str, Any]]:
        params = {"level": level} if level else None
        resp = self._request(
            "GET",
            f"/content/v1/languages/{code}/grammar/tables",
            params=params,
            etag_key=f"grammar:tables:{code}:{level or 'all'}",
        )
        data = resp.json()
        return data.get("data", [])

    def grammar_check(
        self, code: str, lesson_id: str, drill_id: str, answer: str
    ) -> dict[str, Any]:
        resp = self._request(
            "POST",
            f"/content/v1/languages/{code}/grammar/check",
            json={"lesson_id": lesson_id, "drill_id": drill_id, "answer": answer},
        )
        return resp.json()

    def close(self):
        if self._client:
            self._client.close()
            self._client = None


# --- Factory -----------------------------------------------------------------


_CONTENT_SOURCE: ContentSource | None = None
_CONTENT_SOURCE_KEY: tuple[str, str | None, str | None] | None = None
_CONTENT_SOURCE_LOCK = threading.RLock()


def _content_source_key() -> tuple[str, str | None, str | None]:
    source_type = os.environ.get("CONTENT_SOURCE", settings.content_source).lower()
    return (source_type, os.environ.get("CONTENT_API_URL"), os.environ.get("CONTENT_API_TOKEN"))


def get_content_source() -> ContentSource:
    """Factory function to get the configured content source.

    Reads CONTENT_SOURCE from the environment or application settings (default: "local").
    For "http", requires CONTENT_API_URL and CONTENT_API_TOKEN.

    The instance is cached for the process lifetime so expensive vocab loads
    (local stamina JSON/registry) are reused across requests.
    """
    global _CONTENT_SOURCE, _CONTENT_SOURCE_KEY
    key = _content_source_key()
    if _CONTENT_SOURCE is not None and _CONTENT_SOURCE_KEY == key:
        return _CONTENT_SOURCE
    with _CONTENT_SOURCE_LOCK:
        key = _content_source_key()
        if _CONTENT_SOURCE is not None and _CONTENT_SOURCE_KEY == key:
            return _CONTENT_SOURCE

        source_type = key[0]
        if source_type == "db":
            from app.content_db_source import _DbContentSource

            source: ContentSource = _DbContentSource()
        elif source_type == "http":
            base_url = key[1]
            token = key[2]
            if not base_url:
                raise RuntimeError("CONTENT_API_URL must be set when CONTENT_SOURCE=http")
            source = _HttpContentSource(base_url, token)
        else:
            source = _LocalStaminaSource()

        _CONTENT_SOURCE = source
        _CONTENT_SOURCE_KEY = key
        return _CONTENT_SOURCE


def reset_content_source_module() -> None:
    """Reset any module-level state in content_source.

    This is useful for tests that modify environment variables and reload the module.
    """
    global _CONTENT_SOURCE, _CONTENT_SOURCE_KEY
    with _CONTENT_SOURCE_LOCK:
        _CONTENT_SOURCE = None
        _CONTENT_SOURCE_KEY = None


# --- Backward-compatible vocab accessor --------------------------------------


def get_vocab_source(code: str):
    """Get a vocab source compatible with the old _vocab() interface.

    This is a thin wrapper to avoid changing all call sites at once.
    """
    source = get_content_source()
    if isinstance(source, _LocalStaminaSource):
        return source._get_vocab(code)
    # For HTTP source, return a wrapper that mimics the VocabSource interface
    return _HttpVocabWrapper(source, code)


class _HttpVocabWrapper:
    """Wrapper to make HttpContentSource look like a local VocabSource."""

    def __init__(self, source: _HttpContentSource, code: str):
        self._source = source
        self._code = code

    def get_word(self, slug: str):
        data = self._source.card(self._code, slug)
        if data is None:
            return None
        return _dict_to_entry(data)

    def get_all_slugs(self) -> list[str]:
        # Not directly supported by HTTP API, would need to paginate through all
        return []

    def get_slugs_by_freq_band(self, band: str) -> list[str]:
        decks = self._source.decks(self._code)
        deck = next((d for d in decks if d.get("band") == band or d.get("id") == band), None)
        if not deck:
            return []
        # Would need to paginate through cards to get all slugs
        return []

    def get_slugs_by_cefr(self, level: str) -> list[str]:
        # Not directly supported
        return []

    def search(self, query: str, filters: dict | None = None):
        result = self._source.search(self._code, query, filters)
        return [_dict_to_entry(d) for d in result.get("data", [])]

    def get_set(self, set_id: str):
        # Same as get_slugs_by_freq_band but returns WordEntry objects
        slugs = self.get_slugs_by_freq_band(set_id)
        return [self.get_word(s) for s in slugs if self.get_word(s)]


def _dict_to_entry(data: dict) -> Any:
    """Convert dict from HTTP API back to a WordEntry-like object."""
    from types import SimpleNamespace

    morphology = data.get("morphology", {})
    entry = SimpleNamespace(
        slug=data["slug"],
        lemma=data["lemma"],
        pos=data["pos"],
        language=data["language"],
        cefr_level=data["cefr_level"],
        frequency_rank=data["frequency_rank"],
        frequency_band=data["frequency_band"],
        translations=data["translations"],
        morphology=SimpleNamespace(
            gender=morphology.get("gender"),
            german=SimpleNamespace(**morphology["german"]) if morphology.get("german") else None,
            spanish=SimpleNamespace(**morphology["spanish"]) if morphology.get("spanish") else None,
            french=SimpleNamespace(**morphology["french"]) if morphology.get("french") else None,
            italian=SimpleNamespace(**morphology["italian"]) if morphology.get("italian") else None,
            english=SimpleNamespace(**morphology["english"]) if morphology.get("english") else None,
        ),
        examples=[
            SimpleNamespace(
                id=ex["id"],
                text=ex["text"],
                translation=ex["translation"],
                source=ex["source"],
                cefr_level=ex["cefr_level"],
                audio_url=ex.get("audio_url"),
                tags=set(ex.get("tags", [])),
                word_slugs=list(ex.get("word_slugs", [])),
            )
            for ex in data.get("examples", [])
        ],
        audio_urls=data.get("audio_urls", {}),
        tags=set(data.get("tags", [])),
        source=data.get("source", ""),
        verified=data.get("verified", False),
        ipa=data.get("ipa", ""),
        respelling=data.get("respelling", ""),
    )
    return entry
