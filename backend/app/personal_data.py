"""Данные пилота целиком: выгрузить одним файлом или стереть.

Таблицы берём из схемы: у чего есть `pilot_id`, то и его. Новая таблица попадает сюда сама.
SQLite не исполняет ON DELETE CASCADE, а номер стёртого пилота может достаться новому, поэтому
стираем всё сами.
"""
from __future__ import annotations

import re
from typing import Any, Iterator

from sqlalchemy import Table, delete, func, or_, select
from sqlalchemy.orm import Session

from app.db import Base
from app.pilots import Pilot

#: Ключи и пароли в файл не попадают: его могут переслать или потерять.
SECRET = re.compile(r"hash|apekey|api_key|secret|token")
#: Служебное: коды входа и сводка, которая строится заново.
SERVICE = {"account_link_codes", "account_pilots", "pilot_summary", "achievement_state", "github_logins"}


def _own(pid: int, *, export: bool = False) -> Iterator[tuple[Table, Any]]:
    """(таблица, условие «строка этого пилота»). В файл не идут чужие ученики групп, которые он ведёт."""
    tables = Base.metadata.tables
    for t in tables.values():
        if "pilot_id" in t.c:
            yield t, t.c.pilot_id == pid
    lists, groups = tables["english_lists"], tables["teacher_groups"]
    items, members = tables["english_list_items"], tables["teacher_group_members"]
    yield items, items.c.list_id.in_(select(lists.c.id).where(lists.c.pilot_id == pid))
    if not export:
        yield members, members.c.group_id.in_(select(groups.c.id).where(groups.c.teacher_id == pid))
    yield groups, groups.c.teacher_id == pid
    yield tables["comm_messages"], tables["comm_messages"].c.author_id == pid
    yield tables["terminal_progress"], tables["terminal_progress"].c.owner_key == f"pilot:{pid}"


def _texts(db: Session, pid: int) -> list[int]:
    """Личные тексты, которых больше ни у кого нет."""
    links, texts = Base.metadata.tables["pilot_texts"], Base.metadata.tables["texts"]
    others = select(links.c.text_id).where(links.c.pilot_id != pid)
    return list(db.scalars(select(texts.c.id).where(
        texts.c.id.in_(select(links.c.text_id).where(links.c.pilot_id == pid)),
        texts.c.id.not_in(others), or_(texts.c.is_public.is_(False), texts.c.is_public.is_(None)))))


def export(db: Session, pilot: Pilot) -> dict[str, Any]:
    def rows(t: Table, where) -> list[dict]:
        cols = [c for c in t.c if not SECRET.search(c.name)]
        return [dict(r) for r in db.execute(select(*cols).where(where)).mappings()]

    out: dict[str, Any] = {"format": "star-typing-data", "version": 1,
                           "pilot": rows(Pilot.__table__, Pilot.__table__.c.id == pilot.id)[0]}
    for t, where in _own(pilot.id, export=True):
        if t.name in SERVICE:
            continue
        found = rows(t, where)
        if found:
            out[t.name] = out.get(t.name, []) + found
    texts = Base.metadata.tables["texts"]
    own = _texts(db, pilot.id)
    if own:
        out["texts"] = rows(texts, texts.c.id.in_(own))
    return out


def erase(db: Session, pilot: Pilot) -> None:
    """Стереть пилота и всё его. Аккаунт — вместе с последним пилотом. `commit` — за вызвавшим."""
    tables, pid = Base.metadata.tables, pilot.id
    own, links = _texts(db, pid), tables["account_pilots"]
    accounts = list(db.scalars(select(links.c.account_id).where(links.c.pilot_id == pid)))
    from app.api_comm import forget

    forget(db, pid)                     # «Эфир»: диалоги, картинки и отклики на его сообщения
    # Сначала дети: списки и группы нужны, пока ищем их содержимое; версии документов держит внешний ключ.
    parts = list(_own(pid))
    order = {t: i for i, t in enumerate(reversed(Base.metadata.sorted_tables))}
    last = {"english_lists", "teacher_groups"}
    for t, where in sorted(parts, key=lambda x: (x[0].name in last, order[x[0]])):
        db.execute(delete(t).where(where))
    if own:
        for name in ("segments", "sentences", "paragraphs"):
            db.execute(delete(tables[name]).where(tables[name].c.text_id.in_(own)))
        db.execute(delete(tables["texts"]).where(tables["texts"].c.id.in_(own)))
    for acc in accounts:
        if not db.scalar(select(func.count()).select_from(links).where(links.c.account_id == acc)):
            for t in tables.values():
                if "account_id" in t.c:
                    db.execute(delete(t).where(t.c.account_id == acc))
            db.execute(delete(tables["accounts"]).where(tables["accounts"].c.id == acc))
    db.expire_all()
    db.delete(pilot)
