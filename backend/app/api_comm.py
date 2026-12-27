"""«Эфир»: общий чат, комнаты по языкам и личные диалоги пилотов.

Не ИИ и не радио. Автор берётся только из входа. Любой доступ к сообщению, картинке, переводу и
поиску идёт через `_room()`: чужой диалог отвечает 404, как будто его нет.

Новое клиент узнаёт опросом `/updates` по журналу событий в базе. Постоянное соединение не подходит:
сервер на Go держит для чтения шесть мест на процесс, и открытые чаты заняли бы их все.
"""

from __future__ import annotations

import base64
import json
import re
from datetime import datetime, timedelta, timezone


from fastapi import APIRouter, Depends, HTTPException, Request, Response
from fastapi.concurrency import run_in_threadpool
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import func, or_, text as sql
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app import comm_images, comm_translate, limits
from app.auth_deps import get_current_pilot
from app.comm_models import (CommBlock, CommEvent, CommFile, CommMember, CommMessage, CommModerator, CommMute,
                             CommReaction, CommRead, CommReport, CommRoom, CommTranslation, now)
from app.db import engine, get_db
from app.localize import UI_LANGS
from app.pilots import Pilot, is_developer

router = APIRouter(prefix="/api/comm", tags=["comm"])

ROOMS = ("general", "en", "de", "es", "fr", "it", "help")
MAX_TEXT = 2000
MAX_IMAGES = 4
MAX_IMAGE_BYTES = 8 * 1024 * 1024
FILES_PER_DAY = 60
FILES_TOTAL = 100 * 1024 * 1024         # места на картинки у одного пилота
NEW_DIALOGS_PER_DAY = 10
REPORTS_PER_DAY = 20
REPORTS_TO_HIDE = 3
PAGE = 50
COUNT_CAP = 100                         # дальше считать незачем: на кнопке «99+»
KEEP_EVENTS = timedelta(days=7)
REACTIONS = ("👍", "❤️", "😂", "😮", "😢", "👏")
_DATA_URL = re.compile(r"^data:(image/(?:png|jpeg|jpg|gif|webp));base64,([A-Za-z0-9+/=\s]+)$", re.I)
# управляющие знаки и смена направления письма: ими маскируют адреса и ломают чужую ленту
_BAD = re.compile("[\x00-\x08\x0b-\x1f\x7f\u202a-\u202e\u2066-\u2069]")


def err(status: int, code: str, **more) -> HTTPException:
    return HTTPException(status, {"code": code, **more})


# ------------------------------------------------------------------ подготовка базы
def prepare() -> None:
    """Комнаты, индексы и перенос прежней ленты в «Общий чат». Повторный запуск ничего не меняет."""
    from app.db import SessionLocal

    with engine.begin() as conn:
        conn.execute(sql("CREATE INDEX IF NOT EXISTS ix_comm_messages_room ON comm_messages(room_id, id)"))
        conn.execute(sql("CREATE UNIQUE INDEX IF NOT EXISTS uq_comm_client ON comm_messages(author_id, client_id) "
                         "WHERE client_id <> ''"))
    with SessionLocal() as db:
        have = {s for (s,) in db.query(CommRoom.slug).filter(CommRoom.kind == "room")}
        for pos, slug in enumerate(ROOMS):
            if slug not in have:
                db.add(CommRoom(kind="room", slug=slug, pos=pos))
        try:
            db.commit()
        except IntegrityError:              # соседний процесс успел раньше
            db.rollback()
        general = _general(db)
        old = db.query(CommMessage).filter(CommMessage.room_id == 0).order_by(CommMessage.id).all()
        if not old:
            return
        for m in old:
            m.room_id, m.fold = general.id, (m.text or "").casefold()
        for r in db.query(CommRead).all():
            if db.get(CommMember, (general.id, r.pilot_id)) is None:
                seen = max((m.id for m in old if _ts(m.created_at) <= r.last_ts + 0.001), default=0)
                db.add(CommMember(room_id=general.id, pilot_id=r.pilot_id, last_read_id=seen))
        try:
            db.commit()
        except IntegrityError:
            db.rollback()
            return
        for m in old:
            if _legacy_images(m):
                _move_images(db, m)


def _move_images(db: Session, m: CommMessage) -> None:
    """Картинки прежней ленты лежали текстом в сообщении. Не вышло — остаются как были."""
    try:
        done = [comm_images.process(base64.b64decode(_DATA_URL.match(u).group(2))) for u in _legacy_images(m)]
    except Exception:  # noqa: BLE001
        return
    for image, thumb, w, h in done:
        db.add(CommFile(room_id=m.room_id, pilot_id=m.author_id, message_id=m.id, w=w, h=h,
                        size=len(image) + len(thumb), image=image, thumb=thumb))
    m.images_json = "[]"
    db.commit()


def _legacy_images(m: CommMessage) -> list[str]:
    if not m.images_json or m.images_json == "[]":
        return []
    try:
        data = json.loads(m.images_json)
    except ValueError:
        return []
    return [u for u in data if isinstance(u, str) and _DATA_URL.match(u)] if isinstance(data, list) else []


def _general(db: Session) -> CommRoom:
    return db.query(CommRoom).filter(CommRoom.slug == "general").one()


def forget(db: Session, pid: int) -> None:
    """Пилота стирают. Его номер может достаться новому, поэтому диалоги уходят целиком."""
    dms = [r for (r,) in db.query(CommMember.room_id).join(CommRoom, CommRoom.id == CommMember.room_id)
           .filter(CommMember.pilot_id == pid, CommRoom.kind == "dm")]
    gone = db.query(CommMessage.id, CommMessage.room_id).filter(
        or_(CommMessage.author_id == pid, CommMessage.room_id.in_(dms))).all()
    ids = [i for i, _r in gone]
    for i in range(0, len(ids), 400):
        part = ids[i:i + 400]
        for model in (CommReaction, CommTranslation, CommReport, CommFile):
            db.query(model).filter(model.message_id.in_(part)).delete(synchronize_session=False)
        db.query(CommMessage).filter(CommMessage.id.in_(part)).delete(synchronize_session=False)
    for mid, room in gone:
        if room not in dms:
            emit(db, room, mid)
    db.query(CommFile).filter(or_(CommFile.pilot_id == pid, CommFile.room_id.in_(dms))).delete(synchronize_session=False)
    for model in (CommMember, CommEvent):
        db.query(model).filter(model.room_id.in_(dms)).delete(synchronize_session=False)
    db.query(CommRoom).filter(CommRoom.id.in_(dms)).delete(synchronize_session=False)
    db.query(CommBlock).filter(CommBlock.blocked_id == pid).delete(synchronize_session=False)


# --------------------------------------------------------------------------- общее
def _utc(at: datetime) -> datetime:
    return at if at.tzinfo else at.replace(tzinfo=timezone.utc)


def _ts(at: datetime | None) -> float:
    return _utc(at).timestamp() if at else 0.0


def emit(db: Session, room_id: int, message_id: int = 0, lang: str = "") -> None:
    """Событие в журнал — в той же транзакции, что и само изменение."""
    if db.get_bind().dialect.name == "postgresql":
        # Номера событий должны появляться по порядку, иначе опрос перешагнёт через опоздавшее.
        db.execute(sql("SELECT pg_advisory_xact_lock(7340021)"))
    db.add(CommEvent(room_id=room_id, message_id=message_id, lang=lang))
    db.flush()


def crew(pilot: Pilot = Depends(get_current_pilot)) -> Pilot:
    if pilot.is_guest:
        raise HTTPException(401, "login required")
    return pilot


def is_moderator(db: Session, pilot: Pilot) -> bool:
    return is_developer(pilot) or db.get(CommModerator, pilot.id) is not None


def moderator(pilot: Pilot = Depends(crew), db: Session = Depends(get_db)) -> Pilot:
    if not is_moderator(db, pilot):
        raise err(403, "moderators_only")
    return pilot


def _minor(db: Session, pid: int) -> bool:
    """Зарегистрирован с согласия родителей или детский профиль: личных сообщений нет."""
    from app.accounts_models import Account, AccountPilot

    return db.query(AccountPilot.id).join(Account, Account.id == AccountPilot.account_id).filter(
        AccountPilot.pilot_id == pid, or_(Account.age_consent == "parent", AccountPilot.role == "child")
    ).first() is not None


def _room(db: Session, pilot: Pilot, room_id: int) -> tuple[CommRoom, CommMember | None]:
    """Единственная дверь: комната общая или пилот — участник диалога."""
    room = db.get(CommRoom, room_id)
    me = db.get(CommMember, (room_id, pilot.id)) if room else None
    if room is None or (room.kind != "room" and me is None):
        raise err(404, "no_room")
    return room, me


def _message(db: Session, pilot: Pilot, mid: int) -> tuple[CommMessage, CommRoom]:
    m = db.get(CommMessage, mid)
    if m is None:
        raise err(404, "no_message")
    try:
        room, _me = _room(db, pilot, m.room_id)
    except HTTPException as exc:
        raise err(404, "no_message") from exc
    return m, room


def _blocked(db: Session, pid: int) -> set[int]:
    return {b for (b,) in db.query(CommBlock.blocked_id).filter(CommBlock.pilot_id == pid)}


def _partner(db: Session, room: CommRoom, pid: int) -> CommMember:
    return db.query(CommMember).filter(CommMember.room_id == room.id, CommMember.pilot_id != pid).one()


def _known(db: Session, pilot: Pilot, pid: int) -> Pilot:
    """Пилот по номеру — только если его сообщения и так видны. Иначе перебором номеров
    узнали бы позывные всех: списка экипажа открытый сервер не показывает."""
    mine = db.query(CommMember.room_id).filter(CommMember.pilot_id == pilot.id)
    public = db.query(CommRoom.id).filter(CommRoom.kind == "room")
    met = db.query(CommMessage.id).filter(CommMessage.author_id == pid, or_(
        CommMessage.room_id.in_(public), CommMessage.room_id.in_(mine))).first()
    who = db.get(Pilot, pid) if met else None
    if who is None:
        raise err(404, "no_pilot")
    return who


def _dm_open(db: Session, a: int, b: int) -> bool:
    pair = db.query(CommBlock.pilot_id).filter(or_(
        (CommBlock.pilot_id == a) & (CommBlock.blocked_id == b),
        (CommBlock.pilot_id == b) & (CommBlock.blocked_id == a))).first()
    return pair is None and not _minor(db, a) and not _minor(db, b)


def _may_write(db: Session, pilot: Pilot, room: CommRoom, me: CommMember | None, *, files: bool = False) -> None:
    mute = db.get(CommMute, pilot.id)
    if mute is not None and _utc(mute.until) > now():
        raise err(403, "muted", until=_ts(mute.until))
    if room.kind != "dm":
        return
    other = _partner(db, room, pilot.id)
    if not _dm_open(db, pilot.id, other.pilot_id):
        raise err(403, "dm_closed")
    if me.status != "ok":
        raise err(403, "accept_first")
    if other.status != "ok" and (files or db.query(CommMessage.id).filter(
            CommMessage.room_id == room.id, CommMessage.author_id == pilot.id).first()):
        raise err(403, "wait_answer")


def _member(db: Session, room: CommRoom, pilot: Pilot) -> CommMember:
    me = db.get(CommMember, (room.id, pilot.id))
    if me is None:
        me = CommMember(room_id=room.id, pilot_id=pilot.id, last_read_id=0)
        db.add(me)
    return me


def _lang(code: str) -> str:
    return code if code in UI_LANGS else ""


def clean(text: str) -> str:
    lines = [ln.rstrip() for ln in _BAD.sub("", (text or "").replace("\r\n", "\n").replace("\r", "\n")).split("\n")]
    return re.sub(r"\n{3,}", "\n\n", "\n".join(lines)).strip()


# ------------------------------------------------------------------- что видит клиент
def _outs(db: Session, pilot: Pilot, rows: list[CommMessage], lang: str = "") -> list[dict]:
    if not rows:
        return []
    ids = [m.id for m in rows]
    blocked = _blocked(db, pilot.id)
    rooms = {r.id: r for r in db.query(CommRoom).filter(CommRoom.id.in_({m.room_id for m in rows}))}
    files: dict[int, list[dict]] = {}
    for f in db.query(CommFile.id, CommFile.message_id, CommFile.w, CommFile.h).filter(
            CommFile.message_id.in_(ids)).order_by(CommFile.id):
        files.setdefault(f.message_id, []).append({"id": f.id, "w": f.w, "h": f.h})
    reacts: dict[int, dict[str, dict]] = {}
    for r in db.query(CommReaction).filter(CommReaction.message_id.in_(ids)):
        x = reacts.setdefault(r.message_id, {}).setdefault(r.emoji, {"e": r.emoji, "n": 0, "mine": False})
        x["n"] += 1
        x["mine"] = x["mine"] or r.pilot_id == pilot.id
    quoted = {m.id: m for m in db.query(CommMessage).filter(
        CommMessage.id.in_({m.reply_to for m in rows if m.reply_to}))}
    can_tr = {rid: comm_translate.allowed(db, r) for rid, r in rooms.items()}
    trs = {t.message_id: t for t in db.query(CommTranslation).filter(
        CommTranslation.dst == lang, CommTranslation.message_id.in_(ids))} if lang else {}

    def quote(m: CommMessage) -> dict | None:
        q = quoted.get(m.reply_to)
        if not m.reply_to:
            return None
        if q is None or q.room_id != m.room_id or q.deleted_at or q.hidden_at or q.author_id in blocked:
            return {"id": m.reply_to, "callsign": "", "text": "", "gone": True}
        return {"id": q.id, "callsign": q.callsign, "text": q.text[:140], "gone": False}

    out = []
    for m in rows:
        mine = m.author_id == pilot.id
        shut = bool(m.deleted_at) or bool(m.hidden_at) and not mine
        tr = trs.get(m.id) if can_tr.get(m.room_id) and not shut else None
        out.append({
            "id": m.id, "room": m.room_id, "author": m.author_id, "callsign": m.callsign, "accent": m.accent or "cyan",
            "mine": mine, "ts": _ts(m.created_at), "text": "" if shut else m.text,
            "files": [] if shut else files.get(m.id, []),
            "images": [] if shut else _legacy_images(m),
            "edited": bool(m.edited_at), "deleted": bool(m.deleted_at), "hidden": bool(m.hidden_at),
            "reply": None if shut else quote(m),
            "reactions": [] if shut else sorted(reacts.get(m.id, {}).values(), key=lambda x: REACTIONS.index(x["e"])),
            "lang": m.lang, "tr": {"state": tr.state, "text": tr.text} if tr else None,
            "client_id": m.client_id if mine else "",
        })
    return out


def _seen(db: Session, pilot: Pilot, room: CommRoom):
    """Сообщения комнаты, которые этот пилот вообще должен видеть."""
    q = db.query(CommMessage).filter(CommMessage.room_id == room.id)
    blocked = _blocked(db, pilot.id) if room.kind == "room" else set()
    return q.filter(CommMessage.author_id.not_in(blocked)) if blocked else q


def _unread(db: Session, pilot: Pilot, room: CommRoom, last: int) -> int:
    q = _seen(db, pilot, room).filter(CommMessage.id > last, CommMessage.author_id != pilot.id,
                                      CommMessage.deleted_at.is_(None), CommMessage.hidden_at.is_(None))
    return q.with_entities(CommMessage.id).limit(COUNT_CAP).count()


def _lists(db: Session, pilot: Pilot) -> dict:
    """Комнаты и диалоги со счётчиками. Непосещённая языковая комната о себе не напоминает."""
    mine = {m.room_id: m for m in db.query(CommMember).filter(CommMember.pilot_id == pilot.id)}
    rooms = []
    for r in db.query(CommRoom).filter(CommRoom.kind == "room").order_by(CommRoom.pos):
        me = mine.get(r.id)
        n = _unread(db, pilot, r, me.last_read_id if me else 0) if me or r.slug == "general" else 0
        rooms.append({"id": r.id, "slug": r.slug, "unread": n})
    dms = []
    blocked = _blocked(db, pilot.id)
    if mine:
        ids = [r for (r,) in db.query(CommRoom.id).filter(CommRoom.kind == "dm", CommRoom.id.in_(mine))]
        others = {m.room_id: (m, p) for m, p in db.query(CommMember, Pilot).join(
            Pilot, Pilot.id == CommMember.pilot_id).filter(CommMember.room_id.in_(ids), CommMember.pilot_id != pilot.id)}
        last = {m.room_id: m for m in db.query(CommMessage).filter(CommMessage.id.in_(
            db.query(func.max(CommMessage.id)).filter(CommMessage.room_id.in_(ids)).group_by(CommMessage.room_id)))}
        for rid in ids:
            me, m = mine[rid], last.get(rid)
            if rid not in others or me.status == "declined" or m is None and me.status == "pending":
                continue
            other, p = others[rid]
            text = "" if m is None or m.deleted_at or m.hidden_at else m.text[:80]
            dms.append({
                "id": rid, "pilot": {"id": p.id, "callsign": p.callsign, "accent": p.accent or "cyan"},
                "status": "request" if me.status == "pending" else "ok" if other.status == "ok" else "sent",
                "unread": _unread(db, pilot, _Dm(rid), me.last_read_id), "last": text,
                "last_ts": _ts(m.created_at) if m else 0.0, "blocked": p.id in blocked,
                "tr_mine": bool(me.translate), "tr_other": bool(other.translate)})
        dms.sort(key=lambda d: -d["last_ts"])
    dm = sum(d["unread"] for d in dms if not d["blocked"])
    return {"rooms": rooms, "dms": dms, "unread": min(sum(r["unread"] for r in rooms) + dm, COUNT_CAP), "dm": min(dm, COUNT_CAP)}


def _counts(db: Session, pilot: Pilot) -> dict:
    """Всего непрочитанного и отдельно личного — для кнопок вне «Эфира»."""
    got = _lists(db, pilot)
    return {"unread": got["unread"], "dm": got["dm"]}


class _Dm:
    kind = "dm"

    def __init__(self, rid: int) -> None:
        self.id = rid


def _limits() -> dict:
    return {"max_text": MAX_TEXT, "max_images": MAX_IMAGES, "max_image_bytes": MAX_IMAGE_BYTES,
            "images": comm_images.available(), "reactions": list(REACTIONS)}


def _cursor(db: Session) -> int:
    return db.query(func.max(CommEvent.id)).scalar() or 0


@router.get("/state")
def state(pilot: Pilot = Depends(crew), db: Session = Depends(get_db)) -> dict:
    """Первый ответ при входе в раздел."""
    cur = _cursor(db)                   # до чтения списков: лишнее событие лучше потерянного
    mute = db.get(CommMute, pilot.id)
    names = db.query(Pilot.id, Pilot.callsign).filter(Pilot.id.in_(_blocked(db, pilot.id))).all()
    return {**_lists(db, pilot), "cursor": cur, "limits": _limits(),
            "blocked": [{"id": i, "callsign": c} for i, c in names],
            "me": {"id": pilot.id, "callsign": pilot.callsign, "moderator": is_moderator(db, pilot),
                   "admin": is_developer(pilot), "dm": not _minor(db, pilot.id),
                   "muted_until": _ts(mute.until) if mute and _utc(mute.until) > now() else 0}}


@router.get("/updates")
def updates(after: int = 0, room: int = 0, lang: str = "", pilot: Pilot = Depends(crew),
            db: Session = Depends(get_db)) -> dict:
    """Что изменилось после `after`. Сообщения — только открытой комнаты, остальное видно по счётчикам."""
    low, cur = db.query(func.min(CommEvent.id), func.max(CommEvent.id)).one()
    low, cur = low or 0, cur or 0
    if after == cur:
        return {"cursor": cur}
    if after > cur or after < low - 1:  # журнал обрезан или база другая: клиент перечитает всё
        return {"cursor": cur, "reset": True, **_lists(db, pilot)}
    if room:
        _room(db, pilot, room)
    mine = db.query(CommMember.room_id).filter(CommMember.pilot_id == pilot.id)
    public = db.query(CommRoom.id).filter(CommRoom.kind == "room")
    lang = _lang(lang)
    seen = db.query(CommEvent.room_id, CommEvent.message_id, CommEvent.lang).filter(
        CommEvent.id > after, CommEvent.id <= cur, CommEvent.lang.in_(("", lang)),
        or_(CommEvent.room_id.in_(mine), CommEvent.room_id.in_(public))).distinct().limit(1000).all()
    if len(seen) >= 1000:
        return {"cursor": cur, "reset": True, **_lists(db, pilot)}
    if not seen:
        return {"cursor": cur}
    out: dict = {"cursor": cur}
    ids = {mid for r, mid, _l in seen if r == room and mid}
    if ids:
        rows = _seen(db, pilot, db.get(CommRoom, room)).filter(CommMessage.id.in_(ids)).order_by(CommMessage.id).all()
        out["messages"] = _outs(db, pilot, rows, lang)
        out["gone"] = sorted(ids - {m.id for m in rows})
    if any(not lg for _r, _m, lg in seen):
        out |= _lists(db, pilot)
    return out


# --------------------------------------------------------------------------- лента
@router.get("/rooms/{room_id}/messages")
def messages(room_id: int, before: int = 0, after: int = 0, around: int = 0, lang: str = "",
             pilot: Pilot = Depends(crew), db: Session = Depends(get_db)) -> dict:
    """Страница истории: последние, старее `before`, новее `after` или вокруг найденного сообщения."""
    room, _me = _room(db, pilot, room_id)
    q, new_first = _seen(db, pilot, room), CommMessage.id.desc()
    if around:
        a = q.filter(CommMessage.id <= around).order_by(new_first).limit(PAGE // 2 + 1).all()
        b = q.filter(CommMessage.id > around).order_by(CommMessage.id).limit(PAGE // 2 + 1).all()
        older, newer = len(a) > PAGE // 2, len(b) > PAGE // 2
        rows = a[:PAGE // 2][::-1] + b[:PAGE // 2]
    elif after:
        rows = q.filter(CommMessage.id > after).order_by(CommMessage.id).limit(PAGE + 1).all()
        older, newer = True, len(rows) > PAGE
        rows = rows[:PAGE]
    else:
        rows = (q.filter(CommMessage.id < before) if before else q).order_by(new_first).limit(PAGE + 1).all()
        older, newer = len(rows) > PAGE, bool(before)
        rows = rows[:PAGE][::-1]
    return {"items": _outs(db, pilot, rows, _lang(lang)), "older": older, "newer": newer}


@router.get("/rooms/{room_id}/search")
def search(room_id: int, q: str, lang: str = "", pilot: Pilot = Depends(crew), db: Session = Depends(get_db)) -> dict:
    room, _me = _room(db, pilot, room_id)
    needle = " ".join(q.split()).casefold()[:100]
    if len(needle) < 2:
        return {"items": []}
    rows = _seen(db, pilot, room).filter(
        CommMessage.deleted_at.is_(None), CommMessage.hidden_at.is_(None),
        or_(CommMessage.fold.contains(needle, autoescape=True), func.lower(CommMessage.callsign) == needle)
    ).order_by(CommMessage.id.desc()).limit(PAGE).all()
    return {"items": _outs(db, pilot, rows, _lang(lang))}


class MessageIn(BaseModel):
    model_config = ConfigDict(extra="ignore")

    text: str = Field(default="", max_length=MAX_TEXT * 4)
    files: list[int] = Field(default_factory=list, max_length=MAX_IMAGES)
    reply_to: int = 0
    client_id: str = Field(default="", max_length=40)


def _slow_down(db: Session, pilot: Pilot) -> None:
    """Частоту считаем по базе: процессов несколько, а пилот один."""
    for seconds, most in ((10, 6), (60, 20), (3600, 300)):
        if db.query(CommMessage.id).filter(CommMessage.author_id == pilot.id,
                                           CommMessage.created_at > now() - timedelta(seconds=seconds)).count() >= most:
            raise HTTPException(429, {"code": "too_many", "retry_after": seconds}, headers={"Retry-After": str(seconds)})


def _post(db: Session, pilot: Pilot, room: CommRoom, me: CommMember | None, body: MessageIn) -> CommMessage:
    if body.client_id:
        old = db.query(CommMessage).filter_by(author_id=pilot.id, client_id=body.client_id).first()
        if old is not None:             # ответ потерялся по дороге, сообщение уже есть
            return old
    text = clean(body.text)
    if len(text) > MAX_TEXT:
        raise err(413, "text_long", limit=MAX_TEXT)
    want = list(dict.fromkeys(body.files))
    if not text and not want:
        raise err(400, "empty")
    _may_write(db, pilot, room, me, files=bool(want))
    _slow_down(db, pilot)
    files = db.query(CommFile).filter(CommFile.id.in_(want), CommFile.pilot_id == pilot.id,
                                      CommFile.room_id == room.id, CommFile.message_id == 0).all()
    if len(files) != len(want):
        raise err(400, "no_file")
    if body.reply_to and db.query(CommMessage.id).filter_by(id=body.reply_to, room_id=room.id).first() is None:
        raise err(400, "no_message")
    m = CommMessage(room_id=room.id, author_id=pilot.id, callsign=pilot.callsign or "", accent=pilot.accent or "cyan",
                    text=text, fold=text.casefold(), reply_to=max(body.reply_to, 0), client_id=body.client_id,
                    created_at=now())
    db.add(m)
    try:
        db.flush()
        for f in files:
            f.message_id = m.id
        _member(db, room, pilot).last_read_id = m.id
        emit(db, room.id, m.id)
        db.commit()
    except IntegrityError as exc:       # тот же client_id или первая отметка — одновременно из двух окон
        db.rollback()
        old = db.query(CommMessage).filter_by(author_id=pilot.id, client_id=body.client_id).first() if body.client_id else None
        if old is None:
            raise err(409, "again") from exc
        return old
    return m


@router.post("/rooms/{room_id}/messages")
def send(room_id: int, body: MessageIn, pilot: Pilot = Depends(crew), db: Session = Depends(get_db)) -> dict:
    room, me = _room(db, pilot, room_id)
    m = _post(db, pilot, room, me, body)
    if m.id % 200 == 0:
        _sweep(db)
    return _outs(db, pilot, [m])[0]


def _sweep(db: Session) -> None:
    """Старые события и картинки, которые загрузили, но так и не отправили."""
    db.query(CommEvent).filter(CommEvent.at < now() - KEEP_EVENTS).delete(synchronize_session=False)
    db.query(CommFile).filter(CommFile.message_id == 0, CommFile.created_at < now() - timedelta(days=1)
                              ).delete(synchronize_session=False)
    db.commit()


class EditIn(BaseModel):
    text: str = Field(max_length=MAX_TEXT * 4)


@router.patch("/messages/{mid}")
def edit(mid: int, body: EditIn, pilot: Pilot = Depends(crew), db: Session = Depends(get_db)) -> dict:
    m, room = _message(db, pilot, mid)
    if m.author_id != pilot.id or m.deleted_at or m.hidden_at:
        raise err(403, "not_yours")
    text = clean(body.text)
    if len(text) > MAX_TEXT:
        raise err(413, "text_long", limit=MAX_TEXT)
    if not text and not db.query(CommFile.id).filter_by(message_id=mid).first():
        raise err(400, "empty")
    _may_write(db, pilot, room, _Accepted if room.kind == "dm" else None)
    if text != m.text:
        m.text, m.fold, m.lang, m.edited_at = text, text.casefold(), "", now()
        db.query(CommTranslation).filter_by(message_id=mid).delete(synchronize_session=False)
        emit(db, m.room_id, mid)
        db.commit()
    return _outs(db, pilot, [m])[0]


class _Accepted:
    """Правка своего уже отправленного: ждать ответа на запрос не нужно."""

    status = "ok"


def _wipe(db: Session, m: CommMessage) -> None:
    m.text = m.fold = m.lang = ""
    m.images_json, m.deleted_at = "[]", now()
    for model in (CommTranslation, CommReaction, CommFile):
        db.query(model).filter_by(message_id=m.id).delete(synchronize_session=False)
    emit(db, m.room_id, m.id)


@router.delete("/messages/{mid}")
def delete(mid: int, pilot: Pilot = Depends(crew), db: Session = Depends(get_db)) -> dict:
    m, _r = _message(db, pilot, mid)
    if m.author_id != pilot.id:
        raise err(403, "not_yours")
    if not m.deleted_at:
        _wipe(db, m)
        db.commit()
    return {"ok": True}


class ReactIn(BaseModel):
    emoji: str = Field(max_length=16)


@router.post("/messages/{mid}/react")
def react(mid: int, body: ReactIn, pilot: Pilot = Depends(crew), db: Session = Depends(get_db)) -> dict:
    """Поставить или снять."""
    m, room = _message(db, pilot, mid)
    if body.emoji not in REACTIONS or m.deleted_at or m.hidden_at:
        raise err(400, "bad_reaction")
    limits.hit(f"comm-react:{pilot.id}", 60, 60)
    if room.kind == "dm" and not _dm_open(db, pilot.id, _partner(db, room, pilot.id).pilot_id):
        raise err(403, "dm_closed")
    row = db.get(CommReaction, (mid, pilot.id, body.emoji))
    if row is not None:
        db.delete(row)
    else:
        db.add(CommReaction(message_id=mid, pilot_id=pilot.id, emoji=body.emoji))
    emit(db, m.room_id, mid)
    db.commit()
    return _outs(db, pilot, [m])[0]


class ReadIn(BaseModel):
    id: int = Field(ge=0)


@router.post("/rooms/{room_id}/read")
def read_room(room_id: int, body: ReadIn, pilot: Pilot = Depends(crew), db: Session = Depends(get_db)) -> dict:
    room, _me = _room(db, pilot, room_id)
    top = db.query(func.max(CommMessage.id)).filter(CommMessage.room_id == room.id).scalar() or 0
    me = _member(db, room, pilot)
    me.last_read_id = max(me.last_read_id or 0, min(body.id, top))
    try:
        db.commit()
    except IntegrityError:
        db.rollback()                   # другое окно отметило то же самое
    return _counts(db, pilot)


# ------------------------------------------------------------------------- картинки
@router.post("/rooms/{room_id}/files")
async def upload(room_id: int, request: Request, pilot: Pilot = Depends(crew), db: Session = Depends(get_db)) -> dict:
    """Тело запроса — сам файл. Прикрепится к сообщению, когда его отправят."""
    await run_in_threadpool(_may_upload, db, pilot, room_id)
    raw = bytearray()
    async for chunk in request.stream():
        raw += chunk
        if len(raw) > MAX_IMAGE_BYTES:
            raise err(413, "image_big")
    return await run_in_threadpool(_store, db, pilot, room_id, bytes(raw))


def _may_upload(db: Session, pilot: Pilot, room_id: int) -> None:
    room, me = _room(db, pilot, room_id)
    _may_write(db, pilot, room, me, files=True)
    n, size = db.query(func.count(CommFile.id), func.coalesce(func.sum(CommFile.size), 0)).filter(
        CommFile.pilot_id == pilot.id).one()
    today = db.query(CommFile.id).filter(CommFile.pilot_id == pilot.id,
                                         CommFile.created_at > now() - timedelta(days=1)).count() if n else 0
    if today >= FILES_PER_DAY:
        raise err(429, "files_day", limit=FILES_PER_DAY)
    if size >= FILES_TOTAL:
        raise err(413, "files_full")


def _store(db: Session, pilot: Pilot, room_id: int, raw: bytes, message_id: int = 0) -> dict:
    image, thumb, w, h = comm_images.process(raw)
    f = CommFile(room_id=room_id, pilot_id=pilot.id, message_id=message_id, w=w, h=h, size=len(image) + len(thumb),
                 image=image, thumb=thumb)
    db.add(f)
    db.commit()
    return {"id": f.id, "w": w, "h": h}


@router.delete("/files/{fid}")
def drop_file(fid: int, pilot: Pilot = Depends(crew), db: Session = Depends(get_db)) -> dict:
    """Передумал прикладывать."""
    db.query(CommFile).filter_by(id=fid, pilot_id=pilot.id, message_id=0).delete(synchronize_session=False)
    db.commit()
    return {"ok": True}


@router.get("/files/{fid}/{kind}")
def file(fid: int, kind: str, request: Request, pilot: Pilot = Depends(crew), db: Session = Depends(get_db)) -> Response:
    f = db.get(CommFile, fid) if kind in ("image", "thumb") else None
    if f is None or not _may_see(db, pilot, f):
        raise err(404, "no_file")
    tag = f'"{fid}-{kind}"'
    # no-cache: браузер хранит копию, но каждый раз спрашивает — за тем же экраном мог сесть другой пилот
    headers = {"Cache-Control": "private, no-cache", "ETag": tag, "Vary": "Cookie, Authorization",
               "X-Content-Type-Options": "nosniff"}
    if request.headers.get("if-none-match") == tag:
        return Response(status_code=304, headers=headers)
    return Response(getattr(f, kind), media_type="image/webp", headers=headers)


def _may_see(db: Session, pilot: Pilot, f: CommFile) -> bool:
    if f.message_id == 0:
        return f.pilot_id == pilot.id
    m = db.get(CommMessage, f.message_id)
    if m is None or m.deleted_at:
        return False
    if f.pilot_id != pilot.id and is_moderator(db, pilot) and db.query(CommReport.id).filter_by(
            message_id=m.id, closed_by=0).first():
        return True                     # на сообщение пожаловались: модератор видит и картинку
    try:
        _room(db, pilot, f.room_id)
    except HTTPException:
        return False
    return not m.hidden_at or m.author_id == pilot.id


# -------------------------------------------------------------------------- перевод
class TranslateIn(BaseModel):
    ids: list[int] = Field(max_length=PAGE)
    lang: str = Field(max_length=8)


@router.post("/rooms/{room_id}/translate")
def translate(room_id: int, body: TranslateIn, pilot: Pilot = Depends(crew), db: Session = Depends(get_db)) -> dict:
    """Готовые переводы — сразу, остальные придут событиями."""
    room, _me = _room(db, pilot, room_id)
    dst = _lang(body.lang)
    if not dst:
        raise err(400, "bad_lang")
    if not comm_translate.allowed(db, room):
        raise err(403, "tr_not_agreed")
    rows = _seen(db, pilot, room).filter(CommMessage.id.in_(body.ids), CommMessage.deleted_at.is_(None),
                                         CommMessage.hidden_at.is_(None), CommMessage.text != "").all()
    fresh = now() - timedelta(seconds=comm_translate.RETRY)
    have = {t.message_id: t for t in db.query(CommTranslation).filter(
        CommTranslation.dst == dst, CommTranslation.message_id.in_([m.id for m in rows]))}
    ready = {i: t for i, t in have.items() if t.state != "fail" or _utc(t.at) > fresh}
    out = {str(i): {"state": t.state, "text": t.text} for i, t in ready.items()}
    wait = []
    for m in rows:
        if m.id in ready:
            continue
        if m.lang == dst:
            out[str(m.id)] = {"state": "same", "text": ""}
        else:
            wait.append(m.id)
    if wait:
        limits.hit(f"comm-tr:{pilot.id}", 60, 60)
        comm_translate.ask(wait, dst)
    return {"tr": out, "wait": wait}


class OnIn(BaseModel):
    on: bool


@router.post("/rooms/{room_id}/translation")
def allow_translation(room_id: int, body: OnIn, pilot: Pilot = Depends(crew), db: Session = Depends(get_db)) -> dict:
    """Согласие на перевод диалога внешним переводчиком. Нужны оба; любой может передумать."""
    room, me = _room(db, pilot, room_id)
    if room.kind != "dm" or me.status != "ok":
        raise err(400, "dm_only")
    me.translate = body.on
    emit(db, room.id)
    db.commit()
    return _lists(db, pilot)


# --------------------------------------------------------------------------- личные
class DmIn(BaseModel):
    pilot_id: int = 0
    callsign: str = Field(default="", max_length=64)


@router.post("/dm")
def open_dm(body: DmIn, pilot: Pilot = Depends(crew), db: Session = Depends(get_db)) -> dict:
    """Диалог по точному позывному или из сообщения. Списка пилотов сервер не показывает."""
    limits.hit(f"comm-dm:{pilot.id}", 30, 60)
    if body.pilot_id:
        other = _known(db, pilot, body.pilot_id)
    else:
        from app.accounts import find_pilot

        other = find_pilot(db, body.callsign.strip()) if body.callsign.strip() else None
    if other is None or other.is_guest:
        raise err(404, "no_pilot")
    if other.id == pilot.id:
        raise err(400, "self")
    slug = "dm:{}:{}".format(*sorted((pilot.id, other.id)))
    room = db.query(CommRoom).filter_by(slug=slug).first()
    if room is not None:
        me = db.get(CommMember, (room.id, pilot.id))
        if me.status == "declined":     # сам отклонил, а теперь пишет сам
            me.status = "ok"
            emit(db, room.id)
            db.commit()
        return {"id": room.id, **_lists(db, pilot)}
    if not _dm_open(db, pilot.id, other.id):
        raise err(403, "dm_closed")
    if db.query(CommRoom.id).filter(CommRoom.creator_id == pilot.id, CommRoom.kind == "dm",
                                    CommRoom.created_at > now() - timedelta(days=1)).count() >= NEW_DIALOGS_PER_DAY:
        raise err(429, "dm_day", limit=NEW_DIALOGS_PER_DAY)
    room = CommRoom(kind="dm", slug=slug, creator_id=pilot.id)
    db.add(room)
    try:
        db.flush()
        db.add(CommMember(room_id=room.id, pilot_id=pilot.id, status="ok"))
        db.add(CommMember(room_id=room.id, pilot_id=other.id, status="pending"))
        db.commit()
    except IntegrityError as exc:
        db.rollback()
        room = db.query(CommRoom).filter_by(slug=slug).first()
        if room is None:
            raise err(409, "again") from exc
    return {"id": room.id, **_lists(db, pilot)}


@router.post("/rooms/{room_id}/answer")
def answer(room_id: int, body: OnIn, pilot: Pilot = Depends(crew), db: Session = Depends(get_db)) -> dict:
    """Принять запрос на переписку или отклонить. Об отказе собеседнику не сообщаем."""
    room, me = _room(db, pilot, room_id)
    if room.kind != "dm":
        raise err(400, "dm_only")
    if me.status == "pending":
        me.status = "ok" if body.on else "declined"
        if body.on:
            emit(db, room.id)
        db.commit()
    return _lists(db, pilot)


@router.post("/blocks/{pid}")
def block(pid: int, pilot: Pilot = Depends(crew), db: Session = Depends(get_db)) -> dict:
    if pid == pilot.id:
        raise err(400, "self")
    _known(db, pilot, pid)
    if db.get(CommBlock, (pilot.id, pid)) is None:
        db.add(CommBlock(pilot_id=pilot.id, blocked_id=pid))
        db.commit()
    return state(pilot, db)


@router.delete("/blocks/{pid}")
def unblock(pid: int, pilot: Pilot = Depends(crew), db: Session = Depends(get_db)) -> dict:
    db.query(CommBlock).filter_by(pilot_id=pilot.id, blocked_id=pid).delete(synchronize_session=False)
    db.commit()
    return state(pilot, db)


# ------------------------------------------------------------------ жалобы и порядок
class ReportIn(BaseModel):
    reason: str = Field(default="", max_length=300)


@router.post("/messages/{mid}/report")
def report(mid: int, body: ReportIn, pilot: Pilot = Depends(crew), db: Session = Depends(get_db)) -> dict:
    m, room = _message(db, pilot, mid)
    if m.author_id == pilot.id or m.deleted_at:
        raise err(400, "bad_report")
    if db.query(CommReport.id).filter(CommReport.pilot_id == pilot.id,
                                      CommReport.created_at > now() - timedelta(days=1)).count() >= REPORTS_PER_DAY:
        raise err(429, "too_many", retry_after=3600)
    if db.query(CommReport.id).filter_by(message_id=mid, pilot_id=pilot.id).first() is None:
        db.add(CommReport(message_id=mid, pilot_id=pilot.id, reason=clean(body.reason), text=m.text))
        db.flush()
        n = db.query(CommReport.id).filter_by(message_id=mid, closed_by=0).count()
        if room.kind == "room" and n >= REPORTS_TO_HIDE and not m.hidden_at:
            m.hidden_at = now()
            emit(db, m.room_id, mid)
        db.commit()
    return {"ok": True}


@router.get("/moderation")
def moderation(pilot: Pilot = Depends(moderator), db: Session = Depends(get_db)) -> dict:
    """Открытые жалобы. Из личного диалога видно только то сообщение, на которое пожаловался участник."""
    rows: dict[int, list[CommReport]] = {}
    for r in db.query(CommReport).filter_by(closed_by=0).order_by(CommReport.id).limit(500):
        rows.setdefault(r.message_id, []).append(r)
    items = []
    for mid, rs in rows.items():
        m = db.get(CommMessage, mid)
        room = db.get(CommRoom, m.room_id) if m else None
        if m is None or room is None:
            continue
        files = [{"id": i, "w": w, "h": h} for i, w, h in
                 db.query(CommFile.id, CommFile.w, CommFile.h).filter(CommFile.message_id == mid)]
        items.append({"id": mid, "room": room.slug if room.kind == "room" else "dm", "author": m.author_id,
                      "callsign": m.callsign, "text": rs[-1].text, "files": files, "ts": _ts(m.created_at),
                      "hidden": bool(m.hidden_at), "deleted": bool(m.deleted_at), "count": len(rs),
                      "reasons": [r.reason for r in rs if r.reason]})
    mutes = [{"id": p.id, "callsign": p.callsign, "until": _ts(x.until)} for x, p in
             db.query(CommMute, Pilot).join(Pilot, Pilot.id == CommMute.pilot_id) if _utc(x.until) > now()]
    mods = [{"id": p.id, "callsign": p.callsign} for p in
            db.query(Pilot).join(CommModerator, CommModerator.pilot_id == Pilot.id)]
    return {"reports": items, "mutes": mutes, "moderators": mods, "admin": is_developer(pilot)}


class DecideIn(BaseModel):
    action: str = Field(pattern="^(keep|delete)$")


@router.post("/moderation/messages/{mid}")
def decide(mid: int, body: DecideIn, pilot: Pilot = Depends(moderator), db: Session = Depends(get_db)) -> dict:
    """Решение по жалобам. Сообщения без жалоб модератор убирает только в общих комнатах."""
    m = db.get(CommMessage, mid)
    room = db.get(CommRoom, m.room_id) if m else None
    open_ = db.query(CommReport).filter_by(message_id=mid, closed_by=0)
    if m is None or room is None or room.kind != "room" and open_.first() is None:
        raise err(404, "no_message")
    if body.action == "delete":
        if not m.deleted_at:
            _wipe(db, m)
    elif m.hidden_at:
        m.hidden_at = None
        emit(db, m.room_id, mid)
    open_.update({"closed_by": pilot.id}, synchronize_session=False)
    db.commit()
    return moderation(pilot, db)


class MuteIn(BaseModel):
    pilot_id: int
    hours: int = Field(ge=0, le=24 * 3650)


@router.post("/moderation/mute")
def mute(body: MuteIn, pilot: Pilot = Depends(moderator), db: Session = Depends(get_db)) -> dict:
    """Запретить писать на время; 0 часов — разрешить снова."""
    who = db.get(Pilot, body.pilot_id)
    if who is None:
        raise err(404, "no_pilot")
    if is_moderator(db, who) and not is_developer(pilot) or is_developer(who):
        raise err(403, "moderators_only")
    db.query(CommMute).filter_by(pilot_id=who.id).delete(synchronize_session=False)
    if body.hours:
        db.add(CommMute(pilot_id=who.id, until=now() + timedelta(hours=body.hours), by_id=pilot.id))
    db.commit()
    return moderation(pilot, db)


class ModeratorIn(BaseModel):
    callsign: str = Field(min_length=1, max_length=64)
    on: bool


@router.post("/moderation/moderators")
def appoint(body: ModeratorIn, pilot: Pilot = Depends(crew), db: Session = Depends(get_db)) -> dict:
    """Модераторов назначает только разработчик."""
    from app.accounts import find_pilot

    if not is_developer(pilot):
        raise err(403, "moderators_only")
    who = find_pilot(db, body.callsign.strip())
    if who is None or who.is_guest:
        raise err(404, "no_pilot")
    db.query(CommModerator).filter_by(pilot_id=who.id).delete(synchronize_session=False)
    if body.on:
        db.add(CommModerator(pilot_id=who.id))
    db.commit()
    return moderation(pilot, db)


# ---------------------------------------------- прежние адреса: общий чат одной лентой
class CommIn(BaseModel):
    model_config = ConfigDict(extra="ignore")

    text: str = Field(default="", max_length=MAX_TEXT * 4)
    images: list[str] = Field(default_factory=list, max_length=3)


def _old(m: dict) -> dict:
    return {**{k: m[k] for k in ("id", "callsign", "accent", "text", "ts", "mine")},
            "images": [f"/api/comm/files/{f['id']}/image" for f in m["files"]] + m["images"]}


@router.get("")
def list_messages(pilot: Pilot = Depends(crew), db: Session = Depends(get_db)) -> dict:
    room = _general(db)
    rows = _seen(db, pilot, room).filter(CommMessage.deleted_at.is_(None), CommMessage.hidden_at.is_(None)).order_by(
        CommMessage.id.desc()).limit(500).all()[::-1]
    me = db.get(CommMember, (room.id, pilot.id))
    return {"items": [_old(m) for m in _outs(db, pilot, rows)], "total": len(rows),
            "unread": _unread(db, pilot, room, me.last_read_id if me else 0),
            "limits": {"max_text": MAX_TEXT, "max_messages": 500, "max_images": 3, "max_image_bytes": 2_000_000}}


@router.get("/unread")
def unread(pilot: Pilot = Depends(crew), db: Session = Depends(get_db)) -> dict:
    return _counts(db, pilot)


@router.post("")
def send_old(body: CommIn, pilot: Pilot = Depends(crew), db: Session = Depends(get_db)) -> dict:
    room = _general(db)
    ids = []
    for url in body.images:
        found = _DATA_URL.match(url.strip())
        if not found or len(found.group(2)) > MAX_IMAGE_BYTES * 4 // 3 + 4:
            raise err(415, "image_bad")
        _may_upload(db, pilot, room.id)
        ids.append(_store(db, pilot, room.id, base64.b64decode(found.group(2)))["id"])
    m = _post(db, pilot, room, None, MessageIn(text=body.text, files=ids))
    return _old(_outs(db, pilot, [m])[0])


@router.post("/read")
def mark_read(pilot: Pilot = Depends(crew), db: Session = Depends(get_db)) -> dict:
    room = _general(db)
    top = db.query(func.max(CommMessage.id)).filter(CommMessage.room_id == room.id).scalar() or 0
    read_room(room.id, ReadIn(id=top), pilot, db)
    return {"unread": 0}



