"""Картинки и схемы документов: хранение рядом с документом и перевод «текст с метками ↔ сегменты .stdoc».

В тексте документа картинка — короткая метка ``![подпись|ширина](st:ключ)``, сами данные — в таблице
``pilot_doc_files``. Запись не меняется: правка схемы создаёт новую, поэтому каждая версия документа
показывает свою картинку. Прежние документы с ``<img src="data:…">`` не переписываем — читаем как есть.
"""

from __future__ import annotations

import base64
import binascii
import io
import json
import re
import secrets
import threading
import warnings
from datetime import datetime, timedelta, timezone

from fastapi import HTTPException
from sqlalchemy import DateTime, ForeignKey, Integer, LargeBinary, String, Text, UniqueConstraint, func
from sqlalchemy.orm import Mapped, Session, defer, mapped_column

from app.db import Base
from app.docs_shared import scheme_core

MAX_IMAGE = 12_000_000                    # одна картинка
MAX_PIXELS = 40_000_000
SIDE = 2400
TOTAL = 100 * 1024 * 1024                 # всего у пилота: Go-сервер эту таблицу не считает
SHOWN = 560                               # ширина новой картинки в тексте

TOKEN = re.compile(r"!\[([^\]\n]*?)(?:\|(\d{1,4}))?\]\(st:([0-9a-f]{16})\)")
#: Картинки прямо в тексте: так веб вставлял их раньше, так же приходят файлы .md.
_DATA = r"data:image/(?:png|jpe?g|gif|webp);base64,([A-Za-z0-9+/=]+)"
LEGACY = re.compile(rf'<img src="{_DATA}"(?: width="(\d{{1,4}})")?[^<>]*>|!\[[^\]\n]*\]\({_DATA}\)')

_ONE = threading.Lock()                   # рисуем по одной: большая схема занимает десятки мегабайт


class PilotDocFile(Base):
    __tablename__ = "pilot_doc_files"
    __table_args__ = (UniqueConstraint("doc_id", "key", name="uq_doc_file"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    doc_id: Mapped[int] = mapped_column(ForeignKey("pilot_docs.id", ondelete="CASCADE"), index=True)
    pilot_id: Mapped[int] = mapped_column(Integer, index=True, nullable=False)
    key: Mapped[str] = mapped_column(String(16), index=True)
    mime: Mapped[str] = mapped_column(String(32), default="image/png")
    data: Mapped[bytes] = mapped_column(LargeBinary, default=b"")       # у схемы пусто: рисуется из источника
    scheme: Mapped[str] = mapped_column(Text, default="")
    words: Mapped[str] = mapped_column(Text, default="")                # надписи схемы — для поиска
    size: Mapped[int] = mapped_column(Integer, default=0)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc))


def visible(body: str) -> str:
    """Текст без картинок — для счёта слов, начала текста и поиска."""
    return LEGACY.sub(" ", TOKEN.sub(" ", body or ""))


def token(key: str, width: int = 0, name: str = "") -> str:
    name = re.sub(r"[\[\]|\n]", " ", name).strip()[:60]
    return f"![{name}{f'|{width}' if width else ''}](st:{key})"


# -- запись ------------------------------------------------------------------------------
def _room(db: Session, pilot_id: int, size: int) -> None:
    used = db.query(func.coalesce(func.sum(PilotDocFile.size), 0)).filter(PilotDocFile.pilot_id == pilot_id).scalar()
    if int(used or 0) + size > TOTAL:
        raise HTTPException(413, "docs_files_full")


def _add(db: Session, doc, **values) -> PilotDocFile:
    _room(db, doc.pilot_id, values["size"])
    row = PilotDocFile(doc_id=doc.id, pilot_id=doc.pilot_id, key=secrets.token_hex(8), **values)
    db.add(row)
    db.flush()
    return row


def picture(raw: bytes) -> tuple[bytes, str, int]:
    """Проверить картинку по содержимому и собрать заново без метаданных; → (байты, тип, ширина)."""
    if len(raw) > MAX_IMAGE:
        raise HTTPException(413, "image_big")
    try:
        from PIL import Image, ImageOps
    except ImportError as exc:
        raise HTTPException(503, "no_images") from exc
    with _ONE, warnings.catch_warnings():
        warnings.simplefilter("ignore")
        try:
            im = Image.open(io.BytesIO(raw), formats=("PNG", "JPEG", "WEBP", "GIF", "BMP"))
            if im.width * im.height > MAX_PIXELS:
                raise HTTPException(413, "image_big")
            photo = im.format in ("JPEG", "WEBP") and "A" not in im.getbands()
            im.load()
            im = ImageOps.exif_transpose(im)
            im = im.convert("RGB" if photo or not ("A" in im.getbands() or "transparency" in im.info) else "RGBA")
            im.thumbnail((SIDE, SIDE), Image.Resampling.LANCZOS)
            clean = Image.new(im.mode, im.size)
            clean.paste(im)
            out = io.BytesIO()
            if photo:
                clean.save(out, "JPEG", quality=90)
            else:
                clean.save(out, "PNG")
            return out.getvalue(), "image/jpeg" if photo else "image/png", clean.width
        except HTTPException:
            raise
        except Image.DecompressionBombError as exc:
            raise HTTPException(413, "image_big") from exc
        except Exception as exc:  # noqa: BLE001 — битый файл роняет Pillow по-разному
            raise HTTPException(415, "image_bad") from exc


def add_image(db: Session, doc, raw: bytes) -> tuple[str, int]:
    data, mime, width = picture(raw)
    return _add(db, doc, mime=mime, data=data, size=len(data)).key, width


def add_scheme(db: Session, doc, data) -> tuple[str, int]:
    """Проверенная схема; → (ключ, логическая ширина рисунка)."""
    try:
        data = scheme_core.clean(data)
    except scheme_core.SchemeError as exc:
        raise HTTPException(422, "scheme_bad") from exc
    text = json.dumps(data, ensure_ascii=False, separators=(",", ":"))
    row = _add(db, doc, scheme=text, words=scheme_core.words(data)[:20_000], size=len(text.encode()))
    return row.key, scheme_core.overview(data)["w"]


def replace_scheme(db: Session, doc, key: str, data) -> str:
    """Новая запись вместо прежней: прежняя остаётся версиям; → текст с новой меткой."""
    old = find(db, doc, key)
    if not old.scheme:
        raise HTTPException(404, "file not found")
    was = scheme_core.overview(scheme_core.clean(old.scheme))["w"]
    new, width = add_scheme(db, doc, data)
    if db.get(PilotDocFile, old.id).scheme == db.query(PilotDocFile.scheme).filter(
            PilotDocFile.doc_id == doc.id, PilotDocFile.key == new).scalar():
        db.query(PilotDocFile).filter(PilotDocFile.doc_id == doc.id, PilotDocFile.key == new).delete()
        return doc.body                              # ничего не изменилось

    def swap(m):
        if m.group(3) != key:
            return m.group(0)
        shown = int(m.group(2) or 0)
        # ширину, которую пилот не менял, ведём за рисунком
        return token(new, min(width, SHOWN) if shown in (0, min(was, SHOWN)) else shown, m.group(1))
    return TOKEN.sub(swap, doc.body)


# -- чтение --------------------------------------------------------------------------------
def find(db: Session, doc, key: str) -> PilotDocFile:
    row = db.query(PilotDocFile).filter(PilotDocFile.doc_id == doc.id, PilotDocFile.pilot_id == doc.pilot_id,
                                        PilotDocFile.key == key).first()
    if row is None:
        raise HTTPException(404, "file not found")
    return row


def drawn(row: PilotDocFile) -> tuple[bytes, str]:
    """Картинка для показа; схему рисуем из источника."""
    if not row.scheme:
        return row.data, row.mime
    with _ONE:
        return scheme_core.to_png(scheme_core.clean(row.scheme))[0], "image/png"


def adopt(db: Session, doc, body: str) -> None:
    """Метку скопировали из другого своего документа — копируем и файл, чужие не трогаем."""
    keys = {m.group(3) for m in TOKEN.finditer(body)}
    if not keys:
        return
    have = {k for (k,) in db.query(PilotDocFile.key).filter(PilotDocFile.doc_id == doc.id)}
    for key in keys - have:
        src = db.query(PilotDocFile).filter(PilotDocFile.pilot_id == doc.pilot_id, PilotDocFile.key == key).first()
        if src is not None:
            _room(db, doc.pilot_id, src.size)
            db.add(PilotDocFile(doc_id=doc.id, pilot_id=doc.pilot_id, key=key, mime=src.mime, data=src.data,
                                scheme=src.scheme, words=src.words, size=src.size))


def scheme_keys(db: Session, doc) -> list[str]:
    """Какие метки текста — схемы: клиент предлагает править только их."""
    keys = {m.group(3) for m in TOKEN.finditer(doc.body)}
    if not keys:
        return []
    rows = db.query(PilotDocFile.key).filter(PilotDocFile.doc_id == doc.id, PilotDocFile.scheme != "").all()
    return sorted(k for (k,) in rows if k in keys)


def scheme_words(db: Session, pilot_id: int) -> dict[tuple[int, str], str]:
    rows = db.query(PilotDocFile.doc_id, PilotDocFile.key, PilotDocFile.words).filter(
        PilotDocFile.pilot_id == pilot_id, PilotDocFile.words != "").all()
    return {(d, k): w for d, k, w in rows}


def sweep(db: Session, doc, bodies: list[str]) -> None:
    """Убрать файлы, которых нет ни в тексте, ни в версиях. Свежие ждут: их ещё могут вернуть отменой."""
    used = {m.group(3) for body in bodies for m in TOKEN.finditer(body or "")}
    now = datetime.now(timezone.utc)
    for row in db.query(PilotDocFile).options(defer(PilotDocFile.data)).filter(PilotDocFile.doc_id == doc.id).all():
        at = row.created_at if row.created_at.tzinfo else row.created_at.replace(tzinfo=timezone.utc)
        if row.key not in used and now - at > (timedelta(hours=1) if row.scheme else timedelta(days=1)):
            db.delete(row)


# -- текст с метками ↔ сегменты .stdoc ----------------------------------------------------------
def to_segments(db: Session, doc, body: str) -> tuple[list, dict, dict]:
    """→ (сегменты, картинки, схемы) — в том же виде, что у документа десктопа."""
    segments: list[dict] = []
    images: dict[str, bytes] = {}
    schemes: dict[str, dict] = {}
    pos = 0
    marks = sorted([*TOKEN.finditer(body), *LEGACY.finditer(body)], key=lambda m: m.start())
    for m in marks:
        if m.start() < pos:
            continue
        name = f"images/{len(images) + 1}"
        if m.re is TOKEN:
            row = db.query(PilotDocFile).filter(PilotDocFile.doc_id == doc.id, PilotDocFile.key == m.group(3)).first()
            if row is None:
                continue
            raw, mime = drawn(row)
            name += ".jpg" if mime == "image/jpeg" else ".png"
            width = int(m.group(2) or 0)
            if row.scheme:
                schemes[name] = scheme_core.clean(row.scheme)
        else:
            try:
                raw, mime, _w = picture(base64.b64decode(m.group(1) or m.group(3), validate=True))
            except (binascii.Error, HTTPException):
                continue
            name += ".jpg" if mime == "image/jpeg" else ".png"
            width = int(m.group(2) or 0)
        images[name] = raw
        if m.start() > pos:
            segments.append({"t": body[pos:m.start()]})
        segments.append({"img": name, "w": width})
        pos = m.end()
    if pos < len(body):
        segments.append({"t": body[pos:]})
    return segments, images, schemes


def from_segments(db: Session, doc, segments: list, images: dict, schemes: dict) -> str:
    """Содержимое файла — в документ пилота: картинки и схемы в таблицу, в текст — метки."""
    out: list[str] = []
    for s in segments:
        if not isinstance(s, dict):
            continue
        if isinstance(s.get("t"), str):
            out.append(s["t"].replace("\r\n", "\n"))
            continue
        name = s.get("img")
        width = s.get("w") if isinstance(s.get("w"), int) and 0 < s["w"] < 10_000 else 0
        try:
            if name in schemes:
                key, natural = add_scheme(db, doc, schemes[name])
            elif isinstance(images.get(name), bytes):
                key, natural = add_image(db, doc, images[name])
            else:
                continue
        except HTTPException as exc:
            if exc.detail == "docs_files_full":
                raise
            continue                                # битая картинка не мешает открыть остальное
        out.append(token(key, width or min(natural, SHOWN)))
    return "".join(out)


def unpack_data(db: Session, doc, body: str) -> str:
    """Картинки, лежащие прямо в тексте нового файла, — в таблицу."""
    def swap(m):
        try:
            key, w = add_image(db, doc, base64.b64decode(m.group(1) or m.group(3), validate=True))
        except (binascii.Error, HTTPException):
            return m.group(0)
        return token(key, int(m.group(2) or 0) or min(w, SHOWN))
    return LEGACY.sub(swap, body)
