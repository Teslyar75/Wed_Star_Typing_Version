"""Переводы слов и предложений — на языке интерфейса пилота.

В словарях у предложений есть только русский перевод, у слов — русский и местами английский.
Клиент называет язык интерфейса (заголовок X-UI-Lang или cookie st_ui_lang), и поля перевода
в ответах учебных разделов приходят уже на нём. Перевод идёт пачками через тот же UPLINK, что и
раньше, и навсегда остаётся в таблице translations — для всех пилотов.

Загрузка ленивая: переводится только то, что открыто. Карточка или короткая страница — целиком,
в большом наборе — первые слова; остальное клиент просит сам, когда строка появляется на экране
(POST /api/localize). Нет сети — остаётся исходный перевод.
"""

from __future__ import annotations

import json
import os
import re
import time
from collections import OrderedDict
from contextvars import ContextVar
from typing import Any, Iterable

from fastapi import APIRouter, Depends
from pydantic import BaseModel, Field
from sqlalchemy.exc import SQLAlchemyError

from app.auth_deps import get_current_pilot
from app.pilots import Pilot
from app.translate_cache import TranslationCache, _digest, _google

UI_LANGS = ("ru", "uk", "en", "de", "es", "fr", "it")
HEADER, COOKIE = "x-ui-lang", "st_ui_lang"
#: язык интерфейса текущего запроса; "" — клиент его не назвал, ответы не трогаем
ui_lang: ContextVar[str] = ContextVar("ui_lang", default="")

BATCH_ITEMS, BATCH_CHARS = 40, 1500
PAGE = 60                                # столько строк переводим за раз: примерно один экран
SECONDS = 4.0                            # дольше ответ не ждёт
PAUSE_MIN, PAUSE_MAX = 2.0, 60.0          # Google отказал — пауза растёт с каждым отказом подряд

_PATH = re.compile(r"^/api/(?:english(?:/|$)|languages/(\w\w)(?:/|$)|typing-cards/(\w\w)$)")
_CYR = re.compile(r"[А-Яа-яЁё]")
_FIELDS = ("translation", "ru", "example_ru", "context_ru", "meaning_ru", "base_ru")

Job = tuple[str, str]  # (язык исходника, текст)


def requested_lang(headers, cookies) -> str:
    code = (headers.get(HEADER) or cookies.get(COOKIE) or "").strip().lower()[:2]
    return code if code in UI_LANGS else ""


def study_lang(path: str) -> str:
    """Изучаемый язык раздела или "" — раздел не учебный."""
    m = _PATH.match(path)
    return (m.group(1) or m.group(2) or "en") if m else ""


def _source(text: str) -> str:
    return "ru" if _CYR.search(text) else "en"


def _slots(node: Any, study: str, dst: str, out: list[tuple[dict, str, Job]]) -> None:
    if isinstance(node, list):
        for x in node:
            _slots(x, study, dst, out)
        return
    if not isinstance(node, dict):
        return
    own = node.get("my_tr") or None
    for f in _FIELDS:
        v = node.get(f)
        if isinstance(v, str) and v.strip() and v != own:
            src = _source(v)
            if src != dst:
                out.append((node, f, (src, v.strip()[:900])))
    word = node.get("word")
    if node.get("translation") == "" and node.get("slug") and isinstance(word, str) and word and not own:
        out.append((node, "translation", (study, word)))  # в словаре перевода нет вовсе
    for v in node.values():
        if isinstance(v, (dict, list)):
            _slots(v, study, dst, out)


def _cached(db, jobs: Iterable[Job], dst: str) -> dict[Job, str]:
    by = {(_digest(t), s): (s, t) for s, t in jobs}
    digests = sorted({d for d, _ in by})
    out: dict[Job, str] = {}
    for i in range(0, len(digests), 500):
        for d, s, text in db.query(TranslationCache.digest, TranslationCache.src_lang, TranslationCache.text).filter(
            TranslationCache.dst_lang == dst, TranslationCache.digest.in_(digests[i:i + 500])
        ):
            if (d, s) in by and text and not text.startswith(f"[{dst}] "):
                out[by[(d, s)]] = text
    return out


_quiet_until = 0.0
_fails = 0


def offline() -> bool:
    return os.environ.get("TRANSLATE_OFFLINE", "").lower() in {"1", "true", "yes"} or time.monotonic() < _quiet_until


def translate_lines(lines: list[str], src: str, dst: str) -> list[str]:
    """Пачка строк одним запросом; строки разъехались — по одной."""
    got = [x.strip() for x in _google("\n".join(lines), src, dst).split("\n")]
    if len(got) == len(lines) and all(got):
        return got
    return [_google(x, src, dst).replace("\n", " ") for x in lines] if len(lines) > 1 else [" ".join(got)]


def _batches(jobs: Iterable[Job]) -> list[tuple[str, list[str]]]:
    out: list[tuple[str, list[str]]] = []
    for src in dict.fromkeys(s for s, _ in jobs):
        cur: list[str] = []
        size = 0
        for s, text in jobs:
            if s != src:
                continue
            if cur and (len(cur) >= BATCH_ITEMS or size + len(text) > BATCH_CHARS):
                out.append((src, cur))
                cur, size = [], 0
            cur.append(" ".join(text.split()))
            size += len(text)
        if cur:
            out.append((src, cur))
    return out


def _fetch(db, jobs: list[Job], dst: str, seconds: float) -> dict[Job, str]:
    global _quiet_until, _fails
    out: dict[Job, str] = {}
    stop = time.monotonic() + seconds
    names = {(s, " ".join(t.split())): (s, t) for s, t in jobs}
    for src, lines in _batches(jobs):
        if offline() or time.monotonic() > stop:
            break
        try:
            got = translate_lines(lines, src, dst)
            _fails = 0
        except Exception:  # noqa: BLE001 — нет сети или лимит: помолчим и останемся при исходном переводе
            _fails += 1
            _quiet_until = time.monotonic() + min(PAUSE_MAX, PAUSE_MIN * 2 ** min(_fails - 1, 5))
            break
        out.update({names[(src, line)]: tr for line, tr in zip(lines, got)})
    try:
        have = _cached(db, out, dst)
        for (s, t), tr in out.items():
            if (s, t) not in have:
                db.add(TranslationCache(digest=_digest(t), src_lang=s, dst_lang=dst, text=tr))
        db.commit()
    except SQLAlchemyError:  # тот же перевод одновременно записал другой запрос
        db.rollback()
    return out


#: что уже отдали переведённым: такую строку клиент может прислать обратно, переводить её второй раз нельзя
_outputs: "OrderedDict[tuple[str, str], None]" = OrderedDict()


def localize_texts(texts: Iterable[str], study: str, dst: str) -> dict[str, str]:
    """Строки, показавшиеся на экране → перевод. Чего нет в ответе, то сейчас не вышло — клиент спросит позже."""
    lines = list(dict.fromkeys(x.strip()[:900] for x in texts if x.strip()))
    if not dst or dst == study:
        return {t: t for t in lines}
    same = {t: t for t in lines if _source(t) == dst or (dst, t) in _outputs}
    jobs = [(_source(t), t) for t in lines if t not in same]
    from app.db import SessionLocal

    with SessionLocal() as db:
        have = _cached(db, jobs, dst)
        miss = [j for j in jobs if j not in have][:PAGE]
        if miss and not offline():
            have.update(_fetch(db, miss, dst, SECONDS))
    for tr in have.values():
        _outputs[(dst, tr)] = None
    return same | {text: tr for (_s, text), tr in have.items()}


def localize(data: Any, study: str, dst: str) -> bool:
    """Заменить переводы в ответе; True — что-то изменилось."""
    if not dst or dst == study:  # учит язык интерфейса: переводить не на что, остаётся исходный перевод
        return False
    slots: list[tuple[dict, str, Job]] = []
    _slots(data, study, dst, slots)
    if not slots:
        return False
    from app.db import SessionLocal

    jobs = list(dict.fromkeys(j for _n, _f, j in slots))
    with SessionLocal() as db:
        have = _cached(db, jobs, dst)
        miss = [j for j in jobs if j not in have]
        if len(miss) > PAGE:  # большой набор: на экране сначала только слова, примеры — когда откроют карточку
            gone = set(miss)
            miss = list(dict.fromkeys(j for n, _f, j in slots if j in gone and "en" not in n))[:PAGE]
        if miss and not offline():
            have.update(_fetch(db, miss, dst, SECONDS))
    changed = False
    for node, field, job in slots:
        if job in have:
            node[field] = have[job]
            _outputs[(dst, have[job])] = None
            if "tr_lang" in node:
                node["tr_lang"] = dst
            changed = True
    while len(_outputs) > 100_000:
        _outputs.popitem(last=False)
    return changed


def localize_body(body: bytes, study: str, dst: str, tasks: bool = False) -> bytes:
    """`tasks` — ответ о заданиях: у каждого свой изучаемый язык."""
    try:
        data = json.loads(body)
        parts = [data]
        if tasks and isinstance(data, dict):
            parts = data["tasks"] if isinstance(data.get("tasks"), list) else [data]
        if any([localize(p, p.get("lang") or study if tasks else study, dst) for p in parts]):
            return json.dumps(data, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
    except Exception:  # noqa: BLE001 — лучше исходный перевод, чем ошибка раздела
        pass
    return body


async def middleware(request, call_next):
    dst = requested_lang(request.headers, request.cookies)
    study = study_lang(request.url.path)
    if not dst or not study:
        return await call_next(request)
    ui_lang.set(dst)
    response = await call_next(request)
    if response.status_code != 200 or not response.headers.get("content-type", "").startswith("application/json"):
        return response
    from starlette.concurrency import run_in_threadpool
    from starlette.responses import Response

    body = b"".join([chunk async for chunk in response.body_iterator])
    body = await run_in_threadpool(localize_body, body, study, dst, "/practice/" in request.url.path)
    out = Response(content=body, status_code=200, media_type="application/json", background=response.background)
    # заголовки (Set-Cookie может повторяться) — как были, кроме длины
    out.raw_headers = [h for h in response.raw_headers if h[0].lower() != b"content-length"]
    out.raw_headers.append((b"content-length", str(len(body)).encode()))
    return out


router = APIRouter(prefix="/api/localize", tags=["localize"])


class TextsIn(BaseModel):
    study: str = Field(default="en", pattern="^[a-z]{2}$")
    dst: str = Field(pattern="^[a-z]{2}$")
    texts: list[str] = Field(max_length=PAGE)


@router.post("")
def localize_visible(body: TextsIn, _pilot: Pilot = Depends(get_current_pilot)) -> dict:
    """Ленивый перевод: только строки, которые пилот сейчас видит."""
    return {"tr": localize_texts(body.texts, body.study, body.dst if body.dst in UI_LANGS else "")}
