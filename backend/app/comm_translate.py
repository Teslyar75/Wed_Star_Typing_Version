"""Перевод сообщений «Эфира» в фоне.

Запрос пилота только ставит работу и сразу отвечает: ждать чужой сервис, держа место процесса и
очередь записей пилота, нельзя. Готовое появляется в журнале событий. Личный диалог переводится,
лишь пока перевод разрешён обоими, — это проверяется ещё раз прямо перед отправкой наружу.
"""

from __future__ import annotations

import json
import logging
import os
import queue
import threading
import time
import urllib.parse
import urllib.request

from app.comm_models import CommEvent, CommMember, CommMessage, CommRoom, CommTranslation, now
from app.translate_cache import TIMEOUT, USER_AGENT

log = logging.getLogger(__name__)
QUEUE = 500
RETRY = 60.0                              # столько секунд не повторяем неудачный перевод
_jobs: "queue.Queue[tuple[int, str]]" = queue.Queue(QUEUE)
_waiting: set[tuple[int, str]] = set()
_lock = threading.Lock()
_thread: threading.Thread | None = None


def google(text: str, dst: str) -> tuple[str, str]:
    """(перевод, язык оригинала)."""
    if os.environ.get("TRANSLATE_OFFLINE", "").lower() in {"1", "true", "yes"}:
        raise OSError("offline")
    url = f"https://translate.googleapis.com/translate_a/single?client=gtx&dt=t&sl=auto&tl={dst}"
    req = urllib.request.Request(url, data=urllib.parse.urlencode({"q": text}).encode(),
                                 headers={"User-Agent": USER_AGENT})
    with urllib.request.urlopen(req, timeout=TIMEOUT) as resp:
        data = json.loads(resp.read().decode("utf-8"))
    out = "".join(p[0] for p in (data[0] or []) if p and p[0]).strip()
    if not out:
        raise ValueError("empty")
    return out, str(data[2] or "")[:2].lower()


def allowed(db, room: CommRoom) -> bool:
    if room.kind != "dm":
        return True
    rows = db.query(CommMember.translate).filter(CommMember.room_id == room.id).all()
    return len(rows) == 2 and all(on for (on,) in rows)


def ask(ids: list[int], dst: str) -> None:
    """Поставить в очередь. Лишнее молча отбрасывается: клиент спросит снова."""
    global _thread
    with _lock:
        for mid in ids:
            job = (mid, dst)
            if job in _waiting:
                continue
            try:
                _jobs.put_nowait(job)
            except queue.Full:
                break
            _waiting.add(job)
        if _thread is None or not _thread.is_alive():
            _thread = threading.Thread(target=_work, name="comm-translate", daemon=True)
            _thread.start()


def wait_idle(seconds: float = 5.0) -> bool:
    """Для тестов: дождаться пустой очереди."""
    stop = time.monotonic() + seconds
    while time.monotonic() < stop:
        with _lock:
            if not _waiting:
                return True
        time.sleep(0.01)
    return False


def _work() -> None:
    while True:
        job = _jobs.get()
        try:
            run_one(*job)
        except Exception:  # noqa: BLE001 — одно сообщение не должно останавливать переводчик
            log.exception("comm translate")
        finally:
            with _lock:
                _waiting.discard(job)


def _live(db, mid: int) -> CommMessage | None:
    m = db.get(CommMessage, mid)
    if m is None or m.deleted_at or m.hidden_at or not m.text:
        return None
    room = db.get(CommRoom, m.room_id)
    return m if room is not None and allowed(db, room) else None


def run_one(mid: int, dst: str) -> None:
    from app.db import SessionLocal

    with SessionLocal() as db:
        m = _live(db, mid)
        if m is None:
            return
        source = m.text
    try:
        text, lang = google(source, dst)
        state = "same" if lang == dst or text == source else "ok"
    except Exception as exc:  # noqa: BLE001 — нет сети, лимит, непонятный ответ
        log.warning("comm translate: %s", type(exc).__name__)
        text, lang, state = "", "", "fail"
    from app.api_comm import emit

    with SessionLocal() as db:
        m = _live(db, mid)
        if m is None or m.text != source:       # пока переводили, сообщение поправили или убрали
            return
        if lang:
            m.lang = lang
        row = db.get(CommTranslation, (mid, dst))
        if row is None:
            row = CommTranslation(message_id=mid, dst=dst)
            db.add(row)
        row.state, row.text, row.at = state, text if state == "ok" else "", now()
        emit(db, m.room_id, mid, dst)
        db.commit()
