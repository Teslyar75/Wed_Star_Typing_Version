"""Отметки «проработано» по пунктам курса: слова, глаголы, упражнения, уроки.

Таблица живёт в общей базе сервера рядом с заданиями и аккаунтами. Она не
заменяет источник контента: слова и упражнения по-прежнему читаются из пакетов
и плагинов, а здесь хранится только факт и объём проделанной работы пилотом.
Ключ пункта стабильный: w:<id|slug>, verb:<lemma>, lesson:<id>,
exercise:<lesson>:<drill>. По этому же ключу списки курса сортируются так,
чтобы непроработанное шло первым.
"""

from __future__ import annotations

from datetime import datetime
from typing import Any, Iterable

from sqlalchemy import Boolean, DateTime, Integer, String, UniqueConstraint
from sqlalchemy.orm import Mapped, Session, mapped_column

from app.db import Base


class CourseItemProgress(Base):
    __tablename__ = "course_item_progress"
    __table_args__ = (
        UniqueConstraint(
            "pilot_id", "language", "kind", "item_key", name="uq_course_item_progress"
        ),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    pilot_id: Mapped[int] = mapped_column(Integer, index=True, nullable=False)
    language: Mapped[str] = mapped_column(String(8), default="en", nullable=False)
    # word | verb | lesson | exercise
    kind: Mapped[str] = mapped_column(String(16), index=True, nullable=False)
    item_key: Mapped[str] = mapped_column(String(200), nullable=False)
    progress: Mapped[int] = mapped_column(Integer, default=0)
    total: Mapped[int] = mapped_column(Integer, default=1)
    attempts: Mapped[int] = mapped_column(Integer, default=0)
    worked: Mapped[bool] = mapped_column(Boolean, default=False, index=True)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime, default=datetime.utcnow, onupdate=datetime.utcnow
    )


def word_key(ref: str | int) -> str:
    """Ключ слова: числовой id английского словаря или slug плагина."""
    return f"w:{ref}"


def verb_key(lemma: str) -> str:
    return f"verb:{str(lemma).strip().casefold()}"


def lesson_key(lesson_id: str) -> str:
    return f"lesson:{str(lesson_id).strip().casefold()}"


def exercise_key(lesson_id: str, drill_id: str) -> str:
    return f"exercise:{str(lesson_id).strip().casefold()}:{str(drill_id).strip().casefold()}"


def mark_worked(
    db: Session,
    pilot_id: int | None,
    language: str,
    kind: str,
    item_key: str,
    *,
    progress: int = 1,
    total: int = 1,
    attempts: int = 0,
) -> bool:
    """Идемпотентно записать продвижение; вернуть True, если пункт закрыт.

    Повторное прохождение не сбрасывает отметку: прогресс и попытки только
    растут, а `worked` вычисляется сервером из ratios progress/total.
    """
    if not pilot_id or not item_key:
        return False
    row = (
        db.query(CourseItemProgress)
        .filter_by(
            pilot_id=int(pilot_id),
            language=(language or "en").lower(),
            kind=kind,
            item_key=item_key[:200],
        )
        .first()
    )
    if row is None:
        row = CourseItemProgress(
            pilot_id=int(pilot_id),
            language=(language or "en").lower(),
            kind=kind,
            item_key=item_key[:200],
        )
        db.add(row)
    row.progress = max(int(row.progress or 0), max(0, int(progress)))
    row.total = max(1, int(total or 1))
    row.attempts = int(row.attempts or 0) + max(0, int(attempts))
    row.worked = bool(row.progress >= row.total)
    row.updated_at = datetime.utcnow()
    db.commit()
    return bool(row.worked)


def worked_keys(
    db: Session,
    pilot_id: int | None,
    language: str,
    kind: str | None = None,
) -> set[str]:
    if not pilot_id:
        return set()
    q = db.query(CourseItemProgress.item_key).filter_by(
        pilot_id=int(pilot_id), language=(language or "en").lower(), worked=True
    )
    if kind:
        q = q.filter_by(kind=kind)
    return {str(key) for (key,) in q.all()}


def finish_lesson(
    db: Session,
    pilot_id: int | None,
    language: str,
    lesson_id: str,
    exercise_ids: Iterable[str],
) -> bool:
    """Урок закрывается, когда верно решены все его упражнения."""
    ids = [str(item) for item in exercise_ids]
    if not pilot_id or not ids:
        return False
    done = worked_keys(db, pilot_id, language, "exercise")
    if all(exercise_key(lesson_id, eid) in done for eid in ids):
        return mark_worked(db, pilot_id, language, "lesson", lesson_key(lesson_id))
    return False


def unworked_first(
    items: Iterable[Any], key_of, worked: set[str]
) -> list[Any]:
    """Непроработанные пункты идут первыми; внутри группы порядок сохраняется."""
    rows = list(items)
    return sorted(rows, key=lambda row: str(key_of(row)) in worked)
