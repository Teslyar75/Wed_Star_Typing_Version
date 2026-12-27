"""Таблицы «Эфира»: комнаты, личные диалоги, картинки, переводы, жалобы."""

from __future__ import annotations

from datetime import datetime, timezone

from sqlalchemy import Boolean, DateTime, Float, Index, Integer, LargeBinary, String, Text, UniqueConstraint, func
from sqlalchemy.orm import Mapped, deferred, mapped_column

from app.db import Base


def now() -> datetime:
    return datetime.now(timezone.utc)


class CommRoom(Base):
    """kind: room — общая для всех, dm — личный диалог двоих (slug `dm:<меньший>:<больший>`)."""

    __tablename__ = "comm_rooms"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    kind: Mapped[str] = mapped_column(String(8), default="room")
    slug: Mapped[str] = mapped_column(String(64), unique=True)
    pos: Mapped[int] = mapped_column(Integer, default=0)
    creator_id: Mapped[int] = mapped_column(Integer, default=0)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)


class CommMember(Base):
    """Где пилот остановился. В диалоге — ещё и ответ на запрос и согласие на перевод."""

    __tablename__ = "comm_members"

    room_id: Mapped[int] = mapped_column(Integer, primary_key=True)
    pilot_id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    last_read_id: Mapped[int] = mapped_column(Integer, default=0)
    status: Mapped[str] = mapped_column(String(12), default="ok")       # ok | pending | declined
    translate: Mapped[bool] = mapped_column(Boolean, default=False)


class CommMessage(Base):
    __tablename__ = "comm_messages"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    room_id: Mapped[int] = mapped_column(Integer, default=0)
    author_id: Mapped[int] = mapped_column(Integer, index=True, nullable=False)
    callsign: Mapped[str] = mapped_column(String(64), default="")
    accent: Mapped[str] = mapped_column(String(32), default="cyan")
    text: Mapped[str] = mapped_column(Text, default="")
    fold: Mapped[str] = mapped_column(Text, default="")                 # для поиска: SQLite не знает регистра кириллицы
    images_json: Mapped[str] = mapped_column(Text, default="[]")        # картинки прежней ленты, если не перенеслись
    reply_to: Mapped[int] = mapped_column(Integer, default=0)
    client_id: Mapped[str] = mapped_column(String(40), default="")      # повтор отправки не создаёт второе сообщение
    lang: Mapped[str] = mapped_column(String(8), default="")            # язык определил переводчик; "" — ещё не знаем
    edited_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    deleted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    hidden_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())


class CommRead(Base):
    """Отметки прежней ленты. Перенесены в comm_members; таблица осталась, чтобы ничего не терять."""

    __tablename__ = "comm_read"

    pilot_id: Mapped[int] = mapped_column(Integer, primary_key=True)
    last_ts: Mapped[float] = mapped_column(Float, default=0.0)


class CommFile(Base):
    """Картинка. message_id = 0 — загружена, но ещё не отправлена. Номера не повторяются."""

    __tablename__ = "comm_files"
    __table_args__ = {"sqlite_autoincrement": True}

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    room_id: Mapped[int] = mapped_column(Integer)
    pilot_id: Mapped[int] = mapped_column(Integer, index=True)
    message_id: Mapped[int] = mapped_column(Integer, default=0, index=True)
    w: Mapped[int] = mapped_column(Integer, default=0)
    h: Mapped[int] = mapped_column(Integer, default=0)
    size: Mapped[int] = mapped_column(Integer, default=0)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)
    image: Mapped[bytes] = deferred(mapped_column(LargeBinary))
    thumb: Mapped[bytes] = deferred(mapped_column(LargeBinary))


class CommReaction(Base):
    __tablename__ = "comm_reactions"

    message_id: Mapped[int] = mapped_column(Integer, primary_key=True)
    pilot_id: Mapped[int] = mapped_column(Integer, primary_key=True)
    emoji: Mapped[str] = mapped_column(String(16), primary_key=True)


class CommTranslation(Base):
    """state: ok — перевод готов, same — сообщение и так на этом языке, fail — переводчик не ответил."""

    __tablename__ = "comm_translations"

    message_id: Mapped[int] = mapped_column(Integer, primary_key=True)
    dst: Mapped[str] = mapped_column(String(8), primary_key=True)
    state: Mapped[str] = mapped_column(String(8), default="ok")
    text: Mapped[str] = mapped_column(Text, default="")
    at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)


class CommEvent(Base):
    """Журнал изменений: по нему любой процесс сервера отвечает, что нового."""

    __tablename__ = "comm_events"
    __table_args__ = (Index("ix_comm_events_room", "room_id", "id"), {"sqlite_autoincrement": True})

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    room_id: Mapped[int] = mapped_column(Integer)
    message_id: Mapped[int] = mapped_column(Integer, default=0)
    lang: Mapped[str] = mapped_column(String(8), default="")            # готов перевод на этот язык
    at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)


class CommBlock(Base):
    __tablename__ = "comm_blocks"

    pilot_id: Mapped[int] = mapped_column(Integer, primary_key=True)
    blocked_id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)


class CommReport(Base):
    """Жалоба. Текст хранится копией: автор мог поправить сообщение после неё."""

    __tablename__ = "comm_reports"
    __table_args__ = (UniqueConstraint("message_id", "pilot_id", name="uq_comm_report"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    message_id: Mapped[int] = mapped_column(Integer, index=True)
    pilot_id: Mapped[int] = mapped_column(Integer, index=True)
    reason: Mapped[str] = mapped_column(String(300), default="")
    text: Mapped[str] = mapped_column(Text, default="")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)
    closed_by: Mapped[int] = mapped_column(Integer, default=0)


class CommMute(Base):
    __tablename__ = "comm_mutes"

    pilot_id: Mapped[int] = mapped_column(Integer, primary_key=True)
    until: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    by_id: Mapped[int] = mapped_column(Integer, default=0)


class CommModerator(Base):
    __tablename__ = "comm_moderators"

    pilot_id: Mapped[int] = mapped_column(Integer, primary_key=True)
