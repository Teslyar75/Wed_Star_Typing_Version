"""Сид словаря из десктопной базы: числа совпадают с десктопом один в один."""

from __future__ import annotations

import json
import os
from pathlib import Path

import pytest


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


@needs_desktop
def test_level_merge_matches_desktop_counts():
    """В файле A1 лежит 541 слово, но 235 имеют slug из других уровней.

    Десктоп сливает уровни по slug (`words.update`), поэтому A1 = 306.
    Сид обязан давать те же числа, иначе CEFR-наборы разойдутся с десктопом.
    """
    from app.seed_vocab import read_words

    words, examples = read_words(DESKTOP, "de")
    assert len(words) == 18222, "всего слов как на десктопе"
    a1 = [w for w in words if (w.get("cefr_level") or "").upper() == "A1"]
    assert len(a1) == 306

    cefr = {}
    for raw in words:
        level = (raw.get("cefr_level") or "").upper()
        cefr[level] = cefr.get(level, 0) + 1
    assert cefr == {"A1": 306, "A2": 602, "B1": 1265, "B2": 2386, "C1": 4670, "C2": 8993}

    assert len(examples) > 40_000
    assert all(item["word_slugs"] for item in examples), "у предложения есть привязки"


@needs_desktop
def test_one_example_is_stored_once():
    """Предложение приходит у нескольких слов — в базе оно должно быть одно."""
    from app.seed_vocab import read_words

    _, examples = read_words(DESKTOP, "de")
    ids = [item["id"] for item in examples]
    assert len(ids) == len(set(ids)), "external_id уникален"
