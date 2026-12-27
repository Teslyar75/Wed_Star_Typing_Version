"""Сид контента VIM в общую базу: уроки и справка F2.

Источник — пакет `stamina` из релиза десктопа (десктоп является референсом,
см. docs/web/SHARED_DATABASE.md). Читаются только данные уроков и справки,
интерфейс не импортируется.

Запуск:
    python -m app.seed_content --trainer vim
    python -m app.seed_content --trainer vim --version 2026.12.1
"""

from __future__ import annotations

import argparse
import importlib
import json
import sys
from datetime import datetime, timezone
from pathlib import Path

from sqlalchemy import delete

from app.content_models import (
    ContentLesson,
    ContentReference,
    ContentVersion,
)
from app.db import SessionLocal, init_db

TRAINER_BUILDERS = {}


def default_version() -> str:
    now = datetime.now(timezone.utc)
    return f"{now.year}.{now.month:02d}.{now.day}"


def _ensure_desktop_path() -> None:
    from app.config import settings

    root = str(settings.repo_root())
    if root not in sys.path:
        sys.path.insert(0, root)


def _dump(obj: object) -> str:
    return json.dumps(obj, ensure_ascii=False, sort_keys=False)


def build_vim_lessons() -> list[dict]:
    """Все уроки VIM: базовые 24 + курс 25–55, в порядке прохождения."""
    _ensure_desktop_path()
    from stamina.lounge.vim_course_base import BASE_LESSONS
    from stamina.lounge.vim_course import COURSE_LESSONS

    lessons = []
    for order_no, lesson in enumerate(BASE_LESSONS + COURSE_LESSONS, start=1):
        lessons.append(
            {
                "lesson_id": str(lesson.get("id") or f"lesson-{order_no}"),
                "order_no": order_no,
                "module_id": str(lesson.get("module") or ""),
                "title_key": str(lesson.get("title") or ""),
                "keys": str(lesson.get("keys") or ""),
                "exam": bool(lesson.get("exam")),
                "body": lesson,
            }
        )
    return lessons


def build_vim_references() -> list[dict]:
    """Темы справки F2: теория темы и карточки клавиш."""
    _ensure_desktop_path()
    from stamina.lounge import vim_reference

    topics = getattr(vim_reference, "TOPICS", None)
    if topics is None:
        topics = getattr(vim_reference, "VIM_TOPICS", [])
    rows = []
    for order_no, topic in enumerate(topics, start=1):
        entries = topic.get("commands") or []
        rows.append(
            {
                "topic_id": str(topic.get("id") or f"topic-{order_no}"),
                "order_no": order_no,
                "title_key": str(topic.get("title") or ""),
                "blurb_key": str(topic.get("blurb") or ""),
                "theory": list(topic.get("theory") or []),
                "entries": entries,
            }
        )
    return rows


TRAINER_BUILDERS["vim"] = (build_vim_lessons, build_vim_references)

TERMINAL_TRAINERS = ("docker", "linux", "powershell")


def build_terminal_lessons(trainer: str) -> list[dict]:
    """Тексты миссий из десктопа; функции проверки остаются в коде сервера."""
    if trainer not in TERMINAL_TRAINERS:
        raise ValueError(f"unsupported terminal trainer: {trainer}")
    _ensure_desktop_path()
    from stamina.i18n import set_language

    set_language("ru")
    module = importlib.import_module("stamina.lounge.terminal_missions")
    lessons = []
    for order_no, mission in enumerate(module.MISSIONS_BY_KIND[trainer], start=1):
        body = {k: v for k, v in mission.items() if k != "check"}
        lessons.append(
            {
                "lesson_id": str(body["id"]),
                "order_no": order_no,
                "module_id": "",
                "title_key": str(body["title"]),
                "keys": "",
                "exam": False,
                "body": body,
            }
        )
    return lessons


def build_terminal_references(trainer: str) -> list[dict]:
    """Read terminal reference topics directly from the desktop data modules."""
    if trainer not in TERMINAL_TRAINERS:
        raise ValueError(f"unsupported terminal trainer: {trainer}")
    _ensure_desktop_path()
    from stamina.i18n import set_language

    set_language("ru")
    reference = importlib.import_module(f"stamina.lounge.{trainer}_reference")
    topics = reference.topics()
    rows = []
    for order_no, topic in enumerate(topics, start=1):
        rows.append(
            {
                "topic_id": str(topic.get("id") or f"topic-{order_no}"),
                "order_no": order_no,
                "title_key": str(topic.get("title") or ""),
                "blurb_key": str(topic.get("blurb") or ""),
                "theory": list(topic.get("theory") or []),
                "entries": list(topic.get("commands") or []),
            }
        )
    return rows


for _terminal_trainer in TERMINAL_TRAINERS:
    TRAINER_BUILDERS[_terminal_trainer] = (
        lambda trainer=_terminal_trainer: build_terminal_lessons(trainer),
        lambda trainer=_terminal_trainer: build_terminal_references(trainer),
    )


def seed_trainer(trainer: str, version: str) -> dict:
    build_lessons, build_refs = TRAINER_BUILDERS[trainer]
    lessons = build_lessons()
    refs = build_refs()

    init_db()
    with SessionLocal() as db:
        row = db.get(ContentVersion, version)
        if row is None:
            row = ContentVersion(version=version, built_at=datetime.now(timezone.utc), source="desktop")
            db.add(row)
        db.execute(delete(ContentLesson).where(ContentLesson.trainer == trainer))
        db.execute(delete(ContentReference).where(ContentReference.trainer == trainer))
        for item in lessons:
            db.add(
                ContentLesson(
                    content_version=version,
                    trainer=trainer,
                    lesson_id=item["lesson_id"],
                    order_no=item["order_no"],
                    module_id=item["module_id"],
                    title_key=item["title_key"],
                    keys=item["keys"],
                    body_json=_dump({**item["body"], "exam": item["exam"]}),

                )
            )
        for item in refs:
            db.add(
                ContentReference(
                    content_version=version,
                    trainer=trainer,
                    topic_id=item["topic_id"],
                    order_no=item["order_no"],
                    title_key=item["title_key"],
                    blurb_key=item["blurb_key"],
                    theory_json=_dump(item["theory"]),
                    entries_json=_dump(item["entries"]),
                )
            )
        db.execute(ContentVersion.__table__.update().values(active=0))
        db.execute(
            ContentVersion.__table__.update()
            .where(ContentVersion.version == version)
            .values(active=1)
        )
        db.commit()

    return {"trainer": trainer, "version": version, "lessons": len(lessons), "references": len(refs)}


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Сид контента в общую базу")
    parser.add_argument("--trainer", required=True, choices=sorted(TRAINER_BUILDERS))
    parser.add_argument("--version", default=default_version())
    args = parser.parse_args(argv)
    result = seed_trainer(args.trainer, args.version)
    print(json.dumps(result, ensure_ascii=False))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
