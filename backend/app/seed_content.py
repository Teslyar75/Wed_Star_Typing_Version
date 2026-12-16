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
import ast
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

TERMINAL_MISSION_SOURCES = {
    "docker": ("docker_trainer.py", "MISSIONS"),
    "linux": ("linux_trainer.py", "LINUX_MISSIONS"),
    "powershell": ("powershell_trainer.py", "POWERSHELL_MISSIONS"),
}


def _literal_ast(node: ast.AST) -> object:
    """Read mission data literals without importing desktop UI modules."""
    if isinstance(node, ast.Constant):
        return node.value
    if isinstance(node, (ast.List, ast.Tuple)):
        values = [_literal_ast(item) for item in node.elts]
        return values if isinstance(node, ast.List) else tuple(values)
    if isinstance(node, ast.Dict):
        if any(key is None for key in node.keys):
            raise ValueError("mission data cannot contain dictionary unpacking")
        return {
            _literal_ast(key): _literal_ast(value)
            for key, value in zip(node.keys, node.values)
        }
    if (
        isinstance(node, ast.Call)
        and isinstance(node.func, ast.Name)
        and node.func.id == "_t"
        and len(node.args) == 1
        and not node.keywords
    ):
        return _literal_ast(node.args[0])
    raise ValueError(f"unsupported mission data expression: {ast.dump(node, include_attributes=False)}")


def build_terminal_lessons(trainer: str) -> list[dict]:
    """Read mission text from desktop sources, omitting executable check callbacks."""
    from app.config import settings

    try:
        filename, assignment_name = TERMINAL_MISSION_SOURCES[trainer]
    except KeyError as exc:
        raise ValueError(f"unsupported terminal trainer: {trainer}") from exc

    source_path = settings.repo_root() / "stamina" / "lounge" / filename
    tree = ast.parse(source_path.read_text(encoding="utf-8"), filename=str(source_path))
    mission_nodes = None
    for statement in tree.body:
        targets = (
            statement.targets
            if isinstance(statement, ast.Assign)
            else [statement.target]
            if isinstance(statement, ast.AnnAssign)
            else []
        )
        if any(
            isinstance(target, ast.Name) and target.id == assignment_name
            for target in targets
        ):
            mission_nodes = statement.value
            break
    if not isinstance(mission_nodes, ast.List):
        raise ValueError(f"{assignment_name} list not found in {source_path}")

    lessons = []
    for order_no, mission_node in enumerate(mission_nodes.elts, start=1):
        if not isinstance(mission_node, ast.Dict):
            raise ValueError(f"mission {order_no} is not a dictionary in {source_path}")
        mission = {}
        for key_node, value_node in zip(mission_node.keys, mission_node.values):
            if key_node is None:
                raise ValueError(f"mission {order_no} uses dictionary unpacking in {source_path}")
            key = _literal_ast(key_node)
            if key != "check":
                mission[key] = _literal_ast(value_node)
        lesson_id = str(mission.get("id") or "")
        if not lesson_id:
            raise ValueError(f"mission {order_no} has no id in {source_path}")
        lessons.append(
            {
                "lesson_id": lesson_id,
                "order_no": order_no,
                "module_id": str(mission.get("module") or ""),
                "title_key": str(mission.get("title") or ""),
                "keys": str(mission.get("keys") or ""),
                "exam": bool(mission.get("exam")),
                "body": mission,
            }
        )
    return lessons


def build_terminal_references(trainer: str) -> list[dict]:
    """Read terminal reference topics directly from the desktop data modules."""
    if trainer not in TERMINAL_MISSION_SOURCES:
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


for _terminal_trainer in TERMINAL_MISSION_SOURCES:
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
