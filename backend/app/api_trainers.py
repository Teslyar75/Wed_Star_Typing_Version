"""Уроки тренажёров из общей базы: VIM (и далее Docker/Linux/PowerShell)."""

from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException

from app.content_source import get_content_source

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
    source = get_content_source()
    lessons = source.trainer_lessons(name)
    return {
        "trainer": name,
        "content_version": source.manifest().get("content_version"),
        "lessons": lessons,
    }


@router.get("/trainers/{trainer}/lessons/{lesson_id}")
def trainer_lesson(trainer: str, lesson_id: str) -> dict:
    name = _trainer(trainer)
    lesson = get_content_source().trainer_lesson(name, lesson_id)
    if lesson is None:
        raise HTTPException(404, "lesson not found")
    return lesson


@router.get("/trainers/{trainer}/references")
def trainer_references(trainer: str) -> dict:
    """Справка F2: темы, теория и клавиши/команды."""
    name = _trainer(trainer)
    source = get_content_source()
    topics = source.trainer_references(name)
    return {
        "trainer": name,
        "content_version": source.manifest().get("content_version"),
        "topics": topics,
    }
