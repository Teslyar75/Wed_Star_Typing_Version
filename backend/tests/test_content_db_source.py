"""Чтение контента из общей базы: формы совпадают с локальным источником."""

from __future__ import annotations

import json

import pytest
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

import app.content_db_source as db_source
from app.content_models import (
    ContentLanguage,
    ContentLesson,
    ContentReference,
    ContentVersion,
    ContentWord,
)
from app.db import Base


@pytest.fixture()
def source(tmp_path, monkeypatch):
    engine = create_engine(f"sqlite:///{(tmp_path / 'c.db').as_posix()}")
    Base.metadata.create_all(bind=engine)
    Session = sessionmaker(bind=engine)
    monkeypatch.setattr(db_source, "SessionLocal", Session)

    with Session() as db:
        db.add(ContentVersion(version="2026.12.6", active=1, source="desktop"))
        db.add(
            ContentLanguage(
                content_version="2026.12.6",
                code="de",
                name_target="Немецкий",
                name_native="Deutsch",
                flag_emoji="🇩🇪",
                cefr_levels_json=json.dumps(["A1", "A2"]),
                freq_sets_json=json.dumps(
                    [{"id": "goethe-a1", "size": 600, "name_en": "Goethe A1",
                      "name_target": "ГЁТЕ A1", "short_code": "G-A1"}]
                ),
                order_no=1,
            )
        )
        for i, slug in enumerate(("ich-pron", "du-pron"), start=1):
            db.add(
                ContentWord(
                    content_version="2026.12.6", lang="de", slug=slug, lemma=slug.split("-")[0],
                    pos="pron", cefr="A1", rank=i * 10, band="goethe-a1",
                    translations_json=json.dumps({"ru": ["я"]}),
                    morphology_json=json.dumps({"gender": None}),
                )
            )
        db.add(
            ContentLesson(
                content_version="2026.12.6", trainer="vim", lesson_id="motion_basic",
                order_no=1, title_key="Урок 1: Базовые движения", keys="h j k l",
                body_json=json.dumps({"grid": ["...@"], "expect": {"kind": "visit", "targets": [[1, 0]]}}),
            )
        )
        db.add(
            ContentReference(
                content_version="2026.12.6", trainer="vim", topic_id="modes", order_no=1,
                title_key="Режимы", theory_json=json.dumps(["a", "b", "c"]),
                entries_json=json.dumps([{"cmd": "Esc"}]),
            )
        )
        db.commit()
    src = db_source._DbContentSource()
    src.reset()
    return src


def test_manifest_and_languages_come_from_db(source):
    manifest = source.manifest()
    assert manifest["content_version"] == "2026.12.6"
    assert [m.code for m in source.languages()] == ["de"]
    assert source.language("de").flag_emoji == "🇩🇪"
    assert source.language("xx") is None


def test_decks_and_cards_match_local_shape(source):
    decks = source.decks("de")
    assert decks == [
        {"id": "goethe-a1", "level": "g", "band": "goethe-a1", "size": 2, "short_code": "G-A1"}
    ]
    page = source.cards("de", "goethe-a1", limit=1)
    assert page["meta"] == {
        "content_version": "2026.12.6", "total": 2, "next_cursor": "1", "limit": 1,
    }
    assert list(page["data"][0].keys()) == [
        "slug", "lemma", "pos", "language", "cefr_level", "frequency_rank", "frequency_band",
        "translations", "morphology", "examples", "audio_urls", "tags", "source", "verified",
        "ipa", "respelling",
    ], "ключи ответа должны совпадать с _LocalStaminaSource._serialize_entry"


def test_search_filters_and_pagination(source):
    found = source.search("de", "ic")
    assert found["meta"]["total"] == 1
    assert found["data"][0]["slug"] == "ich-pron"
    assert source.search("de", "zzz")["data"] == []


def test_trainer_lessons_and_references(source):
    lessons = source.trainer_lessons("vim")
    assert [item["id"] for item in lessons] == ["motion_basic"]
    assert lessons[0]["grid"] == ["...@"]
    assert source.trainer_lesson("vim", "course_hml") is None
    refs = source.trainer_references("vim")
    assert refs[0]["theory"] == ["a", "b", "c"]
    assert refs[0]["commands"] == [{"cmd": "Esc"}]


def test_factory_returns_db_source(tmp_path, monkeypatch):
    from app import content_source

    monkeypatch.setenv("CONTENT_SOURCE", "db")
    chosen = content_source.get_content_source()
    assert type(chosen).__name__ == "_DbContentSource"
