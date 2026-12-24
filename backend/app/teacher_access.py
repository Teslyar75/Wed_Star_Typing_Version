"""Shared teacher models and helpers.

Kept small to avoid circular imports: api_teacher.py may import _practice_view
from api_english.py, while api_english.py imports membership helpers from here.
"""

from __future__ import annotations

from datetime import datetime

from fastapi import Depends, HTTPException
from sqlalchemy import Boolean, DateTime, Integer, String, UniqueConstraint, func
from sqlalchemy.orm import Mapped, Session, mapped_column

from app.auth_deps import get_current_pilot
from app.db import Base, get_db
from app.pilots import Pilot, is_developer
from app.pilots import is_teacher as pilot_is_teacher


class TeacherGroup(Base):
    __tablename__ = "teacher_groups"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    teacher_id: Mapped[int] = mapped_column(Integer, index=True)
    name: Mapped[str] = mapped_column(String(128), default="")
    # Код вступления: ученик вводит его сам и видит, кто и что сможет смотреть.
    join_code: Mapped[str] = mapped_column(String(16), default="", index=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now()
    )


class TeacherGroupMember(Base):
    __tablename__ = "teacher_group_members"
    __table_args__ = (
        UniqueConstraint("group_id", "pilot_id", name="uq_teacher_group_member"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    group_id: Mapped[int] = mapped_column(Integer, index=True)
    pilot_id: Mapped[int] = mapped_column(Integer, index=True)
    # Ученик сам разрешил учителю видеть занятия вне заданий (сколько и в каких разделах).
    share_activity: Mapped[bool] = mapped_column(Boolean, default=False)


def require_teacher(pilot: Pilot = Depends(get_current_pilot)) -> Pilot:
    if not pilot_is_teacher(pilot):
        raise HTTPException(403, "teacher access required")
    return pilot


def require_developer(pilot: Pilot = Depends(get_current_pilot)) -> Pilot:
    if not is_developer(pilot):
        raise HTTPException(403, "developer access required")
    return pilot


def get_owned_group(db: Session, group_id: int, teacher: Pilot) -> TeacherGroup:
    group = db.get(TeacherGroup, group_id)
    if group is None or group.teacher_id != teacher.id:
        raise HTTPException(404, "group not found")
    return group


def teacher_student_ids(db: Session, teacher_id: int) -> set[int]:
    rows = (
        db.query(TeacherGroupMember.pilot_id)
        .join(TeacherGroup, TeacherGroup.id == TeacherGroupMember.group_id)
        .filter(TeacherGroup.teacher_id == teacher_id)
        .all()
    )
    return {int(pid) for (pid,) in rows}


def teacher_group_ids_for_students(
    db: Session, teacher_id: int, student_ids: list[int]
) -> dict[int, list[int]]:
    if not student_ids:
        return {}
    rows = (
        db.query(TeacherGroupMember.pilot_id, TeacherGroupMember.group_id)
        .join(TeacherGroup, TeacherGroup.id == TeacherGroupMember.group_id)
        .filter(
            TeacherGroup.teacher_id == teacher_id,
            TeacherGroupMember.pilot_id.in_(student_ids),
        )
        .all()
    )
    out: dict[int, list[int]] = {sid: [] for sid in student_ids}
    for pid, gid in rows:
        out.setdefault(int(pid), []).append(int(gid))
    for vals in out.values():
        vals.sort()
    return out


def group_student_ids(db: Session, group_id: int) -> list[int]:
    rows = (
        db.query(TeacherGroupMember.pilot_id)
        .filter(TeacherGroupMember.group_id == group_id)
        .order_by(TeacherGroupMember.pilot_id.asc())
        .all()
    )
    return [int(pid) for (pid,) in rows]
