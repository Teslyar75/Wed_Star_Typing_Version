"""Цитата дня на изучаемом языке — бесплатные источники без ключа.

Основной источник — Wikiquote (шаблон «цитата дня» на вики), запасной —
ZenQuotes /api/today (английский, free tier с атрибуцией). Ответ кэшируется
в памяти на сутки: внешние сервисы не дёргаются на каждый запрос телефона.
"""

from __future__ import annotations

import html
import json
import re
import threading
import urllib.error
import urllib.parse
import urllib.request
from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel
from sqlalchemy.orm import Session

from app.db import get_db
from app.ssrf import assert_safe_url
from app.translate_cache import cache_get, cache_put, uplink_translate

router = APIRouter(prefix="/api/quotes", tags=["quotes"])

UA = "StarTypingQuoteOfDay/0.2 (educational, no key)"
TIMEOUT = 20

# На каждом Wikiquote шаблон «цитаты дня» называется по-своему.
QOTD_TEMPLATES: dict[str, tuple[str, ...]] = {
    "en": ("QoD",),
    "de": ("Zitat des Tages",),
    "fr": ("Citation du jour",),
    "es": ("Cita del día", "Cita del dia"),
    "it": ("Qotd", "Citazione del giorno"),
    "ru": ("Избранная цитата", "Цитата дня"),
    "uk": ("Цитата дня",),
}
LANGUAGES = tuple(sorted(QOTD_TEMPLATES))


class QuoteOut(BaseModel):
    id: str
    text: str
    author: str
    lang: str
    requested_lang: str
    source: str
    source_url: str
    license: str
    date: str
    note: str = ""


_cache: dict[tuple[str, str], QuoteOut] = {}
_lock = threading.Lock()


def _get_json(url: str) -> object:
    try:
        assert_safe_url(url, allow_http=True)
    except ValueError as exc:
        raise HTTPException(400, f"unsafe url: {exc}") from exc
    req = urllib.request.Request(url, headers={"User-Agent": UA, "Accept": "application/json"})
    try:
        with urllib.request.urlopen(req, timeout=TIMEOUT) as response:  # noqa: S310 — после проверки
            return json.loads(response.read().decode("utf-8", "replace"))
    except urllib.error.HTTPError as exc:
        raise HTTPException(400, f"quote source HTTP {exc.code}") from exc
    except (urllib.error.URLError, OSError) as exc:
        raise HTTPException(503, "quote source unreachable") from exc


def _plain(raw: str) -> str:
    """Убрать вики-разметку и HTML, оставить читаемый текст цитаты."""
    def link(match: re.Match[str]) -> str:
        return match.group(2) or match.group(1)

    # Картинки не часть цитаты: иначе в текст попадает «100px|Автор».
    text = re.sub(
        r"\[\[(?:File|Image|Bild|Fichier|Файл|Изображение):[^\]]*\]\]",
        " ",
        raw,
        flags=re.I,
    )
    text = re.sub(r"<span\b[^>]*>(.*?)</span>", r"\1", text, flags=re.I | re.S)
    text = re.sub(r"<[^>]+>", " ", text)
    text = re.sub(r"\[\[([^\]|]+)(?:\|([^\]]+))?\]\]", link, text)
    text = re.sub(r"\{\{[^{}]*\}\}", " ", text)
    text = text.replace("'''", "").replace("''", "")
    text = html.unescape(text).replace("\xa0", " ")
    return re.sub(r"\s+", " ", text).strip()


def parse_qotd(wikitext: str) -> tuple[str, str]:
    """Достать текст и автора из раскрытого шаблона «цитата дня».

    У разных языков разметка своя: FDA — <blockquote>, таблицы с ячейками
    text-align:center, у англоязычного — class=cquote с <cite>.
    """
    # В атрибутах бывают переводы строк: без нормализации разбор по строкам
    # откусывает половину тега (<span style="… color:\n#ccf;">).
    wikitext = re.sub(
        r"<([^>]*)>",
        lambda match: "<" + re.sub(r"\s+", " ", match.group(1)) + ">",
        wikitext,
        flags=re.S,
    )
    # Русская витрина кладёт автора в отдельный div с float:right, а текст —
    # в <cite>; эту пару надо разделить до того, как соберём ячейку таблицы.
    author = ""
    floated = re.search(r"<div[^>]*float\s*:\s*right[^>]*>(.*?)</div>", wikitext, re.I | re.S)
    if floated:
        author = _plain(floated.group(1)).lstrip("—–-").strip(" ,")

    quote = ""
    block = re.search(r"<blockquote\b[^>]*>(.*?)</blockquote>", wikitext, re.I | re.S)
    if block:
        quote = _plain(block.group(1))
    if not quote:
        cells: list[str] = []
        for line in wikitext.splitlines():
            stripped = line.strip()
            if not stripped.startswith("|"):
                continue
            parts = [p for p in stripped.split("|") if p.strip()]
            candidate = _plain(parts[-1]) if parts else ""
            if 40 <= len(candidate) <= 800:
                cells.append(candidate)
        if cells:
            # В викитаблице цитата — самая длинная ячейка.
            quote = max(cells, key=len)
    if not quote:
        for line in wikitext.splitlines():
            candidate = _plain(line)
            if 40 <= len(candidate) <= 800 and not re.match(
                r"(?i)(modifier|modificar|edit|citation au hasard|pour le|selected|featured)",
                candidate,
            ):
                quote = candidate
                break
    if not quote:
        # Итальянская витрина — просто <span> без blockquote и таблиц.
        cleaned = _plain(wikitext)
        for marker in (
            "Citazione del giorno", "Citation du jour", "Zitat des Tages",
            "Цитата дня", "Избранная цитата", "Qotd",
        ):
            cleaned = cleaned.replace(marker, " ")
        cleaned = re.sub(r"__[A-Z_]+__", " ", cleaned)
        parts = [
            part.strip(" \"“”„'")
            for part in re.split(r"(?<=[.!?])\s+|[„”]\s*|\s+[—–]\s+", cleaned)
            if part.strip()
        ]
        candidates = [part for part in parts if 40 <= len(part) <= 800]
        if candidates:
            quote = max(candidates, key=len)
    # Хвост «” Автор» — не часть цитаты, даже если он попал в ту же строку.
    quote = re.sub(r"\s*[„”»]\s+.*$", "", quote).strip()
    if author and quote.endswith(author):
        quote = quote[: -len(author)].strip(" —–.,\"“”„")
    if not quote:
        return "", ""

    if not author:
        for pattern in (
            r"<cite[^>]*>(.*?)</cite>",
            r"(?:—|–)\s*(?:&nbsp;|\s)*\[\[([^\]|]+)(?:\|([^\]]+))?\]\]",
            r"\[\[([^\]|]+)(?:\|([^\]]+))?\]\]\s*,<br",
        ):
            match = re.search(pattern, wikitext, re.I | re.S)
            if not match:
                continue
            if pattern.startswith("<cite"):
                value = _plain(match.group(1))
                # В русской витрине <cite> — сама цитата, а не автор.
                if len(value) > 80 or (quote and quote.startswith(value)):
                    continue
                author = value
            else:
                author = _plain(match.group(2) or match.group(1))
            author = author.lstrip("—–-").strip(" ,")
            if author:
                break
    if not author:
        cleaned = _plain(wikitext)
        if quote in cleaned:
            tail = re.sub(r"__[A-Z_]+__", " ", cleaned.split(quote, 1)[1])
            tail = tail.strip(" \n—–\"“”„")
            if 2 <= len(tail) <= 80 and not re.search(
                r"(?i)(citation|citazione|zitat|цитат|quote of the day)", tail
            ):
                author = tail
    return quote, author


def _wikiquote(lang: str) -> QuoteOut | None:
    api = f"https://{lang}.wikiquote.org/w/api.php"
    for template in QOTD_TEMPLATES.get(lang, ()):
        params = {
            "action": "expandtemplates",
            "text": "{{" + template + "}}",
            "prop": "wikitext",
            "format": "json",
            "formatversion": "2",
        }
        try:
            data = _get_json(api + "?" + urllib.parse.urlencode(params))
        except HTTPException:
            continue
        if not isinstance(data, dict):
            continue
        expanded = (data.get("expandtemplates") or {}).get("wikitext") or ""
        text, author = parse_qotd(expanded)
        if not text or re.search(
            r"(?i)(ще не обрано|не обрано|no quote.*chosen|not yet chosen|noch nicht gewählt|pas encore choisi)",
            text,
        ):
            # На вики бывает заглушка «цитата ещё не выбрана» — берём запасной источник.
            continue
        day = datetime.now(timezone.utc).strftime("%Y-%m-%d")
        return QuoteOut(
            id=f"{lang}-{day}",
            text=text,
            author=author,
            lang=lang,
            requested_lang=lang,
            source="wikiquote",
            source_url=f"https://{lang}.wikiquote.org/",
            license="CC BY-SA 4.0 · Wikiquote",
            date=day,
        )
    return None


def _zenquotes(requested: str) -> QuoteOut:
    """Запасной источник без ключа: одна английская цитата на день."""
    try:
        data = _get_json("https://zenquotes.io/api/today")
    except HTTPException as exc:
        raise HTTPException(503, "both quote sources unavailable") from exc
    if not isinstance(data, list) or not data:
        raise HTTPException(503, "quote source returned nothing")
    row = data[0] if isinstance(data[0], dict) else {}
    text = str(row.get("q") or "").strip()
    if not text:
        raise HTTPException(503, "quote source returned nothing")
    day = str(row.get("date") or datetime.now(timezone.utc).strftime("%Y-%m-%d"))
    return QuoteOut(
        id=f"zen-{day}",
        text=text,
        author=str(row.get("a") or "").strip(),
        lang="en",
        requested_lang=requested,
        source="zenquotes",
        source_url="https://zenquotes.io/",
        license="ZenQuotes free tier · атрибуция обязательна",
        date=day,
        note="Для этого языка цитата дня пока недоступна — показана английская.",
    )


@router.get("/translate")
def translate_quote(
    text: str = Query(..., min_length=1, max_length=900),
    src: str = Query("en", min_length=2, max_length=8),
    dst: str = Query("uk", min_length=2, max_length=8),
    db: Session = Depends(get_db),
) -> dict:
    """Онлайн-перевод цитаты для языка интерфейса с кэшированием."""
    clean = text.strip()
    source = src.strip().lower()[:8]
    target = dst.strip().lower()[:8]
    if not clean:
        raise HTTPException(400, "text is empty")
    if source == target:
        return {"tr": clean, "approximate": False}

    hit = cache_get(db, clean, source, target)
    if hit is not None:
        return {"tr": hit, "approximate": hit.startswith(f"[{target}] ")}

    translated = uplink_translate(clean, source, target)
    approximate = not translated or translated.startswith(f"[{target}] ")
    if translated:
        cache_put(db, clean, source, target, translated)
    return {"tr": translated, "approximate": approximate}


@router.get("/daily", response_model=QuoteOut)
def daily_quote(
    lang: str = Query("en", min_length=2, max_length=2),
    refresh: bool = False,
) -> QuoteOut:
    requested = lang.strip().lower()[:2]
    if requested not in LANGUAGES:
        requested = "en"
    day = datetime.now(timezone.utc).strftime("%Y-%m-%d")
    key = (requested, day)
    if not refresh:
        with _lock:
            cached = _cache.get(key)
        if cached is not None:
            return cached
    quote = _wikiquote(requested) or _zenquotes(requested)
    with _lock:
        _cache[key] = quote
    return quote
