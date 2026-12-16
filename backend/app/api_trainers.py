"""Уроки тренажёров из общей базы: VIM (и далее Docker/Linux/PowerShell)."""

from __future__ import annotations

from fastapi import APIRouter, HTTPException

from app.content_db_source import _DbContentSource

router = APIRouter(prefix="/api/lounge", tags=["lounge"])

TRAINERS = ("vim", "docker", "linux", "powershell")


def _trainer(name: str) -> str:
    if name not in TRAINERS:
        raise HTTPException(404, "unknown trainer")
    return name


@router.get("/trainers/{trainer}/lessons")
def trainer_lessons(trainer: str) -> dict:
    """Все уроки тренажёра по порядку прохождения."""
    name = _trainer(trainer)
    source = _DbContentSource()
    lessons = source.trainer_lessons(name)
    if not lessons:
        raise HTTPException(503, f"{name} trainer content is not seeded in the shared database")
    return {
        "trainer": name,
        "content_version": source.manifest().get("content_version"),
        "lessons": lessons,
    }


@router.get("/trainers/{trainer}/lessons/{lesson_id}")
def trainer_lesson(trainer: str, lesson_id: str) -> dict:
    name = _trainer(trainer)
    lesson = _DbContentSource().trainer_lesson(name, lesson_id)
    if lesson is None:
        raise HTTPException(404, "lesson not found")
    return lesson


@router.get("/trainers/{trainer}/references")
def trainer_references(trainer: str) -> dict:
    """Справка F2: темы, теория и клавиши/команды."""
    name = _trainer(trainer)
    source = _DbContentSource()
    topics = source.trainer_references(name)
    if not topics:
        raise HTTPException(503, f"{name} trainer references are not seeded in the shared database")
    return {
        "trainer": name,
        "content_version": source.manifest().get("content_version"),
        "topics": topics,
    }
