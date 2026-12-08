"""Сид словарей языков из десктопной базы в общую таблицу контента.

Читает `stamina/languages/plugins/<lang>/vocab_*.json` (десктоп — референс) и
кладёт слова и предложения в `content_words` / `content_examples`.
Веб читает их через `_DbVocabSource`, не импортируя stamina в рантайме.

Запуск:
    python -m app.seed_vocab --lang de
    python -m app.seed_vocab --all
"""

from __future__ import annotations

import argparse
import json
import sys
from datetime import datetime, timezone
from pathlib import Path

from sqlalchemy import delete

from app.content_models import (
    ContentExample,
    ContentLanguage,
    ContentVersion,
    ContentWord,
)
from app.db import SessionLocal, init_db

LANGS = ("de", "en", "es", "fr", "it")
LEVELS = ("a1", "a2", "b1", "b2", "c1", "c2")


def desktop_root() -> Path:
    from app.config import settings

    root = Path(settings.repo_root())
    if str(root) not in sys.path:
        sys.path.insert(0, str(root))
    return root


def _dump(obj) -> str:
    return json.dumps(obj, ensure_ascii=False)


def vocab_files(root: Path, code: str) -> list[Path]:
    """Файлы словаря языка по уровням. Английский лежит иначе — у него data/vocab.json."""
    base = root / "stamina" / "languages" / "plugins" / code
    files = [base / f"vocab_{level}.json" for level in LEVELS]
    return [path for path in files if path.is_file()]


def read_words(root: Path, code: str) -> tuple[list[dict], list[dict]]:
    """Слова и предложения из всех файлов уровня.

    Слово ключуется по slug. Предложение — по своему id: одно и то же предложение
    приходит у нескольких слов, поэтому привязки объединяются в один список.
    """
    words: dict[str, dict] = {}
    examples: dict[str, dict] = {}
    # Порядок уровней и перезапись по slug — как в десктопном load_vocab
    # (words.update(...)): одно слово живёт в одном уровне, последний выигрывает.
    order = {level: index for index, level in enumerate(LEVELS)}
    files = sorted(vocab_files(root, code), key=lambda path: order.get(path.stem.split("_")[-1], 99))
    for path in files:
        try:
            data = json.loads(path.read_text(encoding="utf-8"))
        except (OSError, ValueError):
            continue
        for raw in data.get("words") or []:
            slug = str(raw.get("slug") or "").strip()
            if not slug:
                continue
            words[slug] = raw
            for ex in raw.get("examples") or []:
                ex_id = str(ex.get("id") or "").strip()
                if not ex_id:
                    continue
                row = examples.setdefault(
                    ex_id,
                    {
                        "id": ex_id,
                        "text": ex.get("text") or "",
                        "translation": ex.get("translation") or "",
                        "source": ex.get("source") or "",
                        "cefr_level": ex.get("cefr_level") or "",
                        "word_slugs": [],
                    },
                )
                linked = row["word_slugs"]
                for linked_slug in [slug, *(ex.get("word_slugs") or [])]:
                    if linked_slug and linked_slug not in linked:
                        linked.append(linked_slug)
    return list(words.values()), list(examples.values())


def seed_vocab(code: str, version: str) -> dict:
    root = desktop_root()
    words, examples = read_words(root, code)
    if not words:
        return {"lang": code, "words": 0, "examples": 0, "note": "нет файлов набора"}

    init_db()
    with SessionLocal() as db:
        row = db.get(ContentVersion, version)
        if row is None:
            row = ContentVersion(
                version=version, built_at=datetime.now(timezone.utc), source="desktop", active=1
            )
            db.add(row)
        db.execute(delete(ContentWord).where(ContentWord.lang == code))
        db.execute(delete(ContentExample).where(ContentExample.lang == code))

        for raw in words:
            morphology = {
                "gender": raw.get("gender"),
                "german": raw.get("german"),
                "spanish": raw.get("spanish"),
                "french": raw.get("french"),
                "italian": raw.get("italian"),
                "english": raw.get("english"),
                "ipa": raw.get("ipa"),
                "respelling": raw.get("respelling"),
                "verified": raw.get("verified"),
            }
            db.add(
                ContentWord(
                    content_version=version,
                    lang=code,
                    slug=str(raw.get("slug")),
                    lemma=str(raw.get("lemma") or ""),
                    pos=str(raw.get("pos") or ""),
                    cefr=str(raw.get("cefr_level") or ""),
                    rank=int(raw.get("frequency_rank") or 0),
                    band=str(raw.get("frequency_band") or ""),
                    gender=str(raw.get("gender") or ""),
                    morphology_json=_dump(morphology),
                    translations_json=_dump(raw.get("translations") or {}),
                    tags=",".join(raw.get("tags") or []),
                    source=str(raw.get("source") or ""),
                )
            )
        for ex in examples:
            db.add(
                ContentExample(
                    content_version=version,
                    lang=code,
                    external_id=str(ex.get("id") or ""),
                    text=str(ex.get("text") or ""),
                    translation=str(ex.get("translation") or ""),
                    source=str(ex.get("source") or ""),
                    cefr=str(ex.get("cefr_level") or ""),
                    word_slugs_json=_dump(list(ex.get("word_slugs") or [])),
                )
            )
        db.commit()
    return {"lang": code, "words": len(words), "examples": len(examples), "version": version}


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Сид словарей языков в общую базу")
    parser.add_argument("--lang", choices=LANGS)
    parser.add_argument("--all", action="store_true")
    parser.add_argument("--version", default=datetime.now(timezone.utc).strftime("%Y.%m.%d"))
    args = parser.parse_args(argv)

    codes = LANGS if args.all else ((args.lang,) if args.lang else ())
    if not codes:
        parser.error("укажите --lang или --all")
    for code in codes:
        print(json.dumps(seed_vocab(code, args.version), ensure_ascii=False))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
