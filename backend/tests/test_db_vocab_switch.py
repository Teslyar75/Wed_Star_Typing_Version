"""Словарь языка читается из общей базы, с откатом на пустую таблицу."""

from __future__ import annotations

import json
import os
from pathlib import Path

import pytest
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker


def _find_desktop() -> Path | None:
    here = Path(__file__).resolve()
    web_root = here.parents[2]
    candidates = [
        Path(os.environ.get("STAMINA_REPO_ROOT", "")),
        web_root.parent,
        web_root.parent / "Star_Typing",
        web_root,
    ]
    for candidate in candidates:
        if candidate and (candidate / "stamina" / "languages" / "plugins" / "de").is_dir():
            return candidate
    return None


DESKTOP = _find_desktop()
needs_desktop = pytest.mark.skipif(DESKTOP is None, reason="desktop catalog not available")


@pytest.fixture()
def seeded_db(tmp_path, monkeypatch):
    """База с одним немецким словом — минимальный сид."""
    import app.db_vocab as db_vocab
    from app.content_models import ContentWord
    from app.db import Base

    engine = create_engine(f"sqlite:///{(tmp_path / 'v.db').as_posix()}")
    Base.metadata.create_all(bind=engine)
    Session = sessionmaker(bind=engine)
    with Session() as db:
        db.add(
            ContentWord(
                content_version="test", lang="de", slug="test-wort", lemma="Testwort",
                pos="noun", cefr="A1", rank=1, band="goethe-a1",
                translations_json=json.dumps({"ru": ["тестовое слово"]}),
                morphology_json="{}",
            )
        )
        db.commit()
    monkeypatch.setattr(db_vocab, "SessionLocal", Session)
    return Session


def test_db_vocab_source_reads_words(seeded_db):
    from app.db_vocab import DbVocabSource

    src = DbVocabSource("de")
    assert src.count_all() == 1
    assert src.get_slugs_by_cefr("A1") == ["test-wort"]
    assert src.get_slugs_by_freq_band("goethe-a1") == ["test-wort"]
    word = src.get_word("test-wort")
    assert word is not None and word.lemma == "Testwort"


def test_vocab_uses_db_when_table_filled(seeded_db, monkeypatch):
    import app.api_language_learning as lang

    monkeypatch.setattr(lang, "CONTENT_VOCAB_FROM_DB", True)
    source = lang._vocab("de")
    assert type(source).__name__ == "DbVocabSource", "при заполненной таблице читаем базу"


def test_vocab_falls_back_on_empty_table(monkeypatch):
    """Пустая таблица — прежний источник: языковая зона не пропадает."""
    import app.api_language_learning as lang

    monkeypatch.setattr(lang, "CONTENT_VOCAB_FROM_DB", True)
    monkeypatch.setattr(lang, "_db_vocab_ready", lambda code: False)
    monkeypatch.setattr(lang, "get_vocab_source", lambda code: f"local:{code}")
    assert lang._vocab("de") == "local:de"


def test_flag_off_keeps_previous_source(monkeypatch):
    import app.api_language_learning as lang

    monkeypatch.setattr(lang, "CONTENT_VOCAB_FROM_DB", False)
    monkeypatch.setattr(lang, "get_vocab_source", lambda code: f"local:{code}")
    assert lang._vocab("fr") == "local:fr"
