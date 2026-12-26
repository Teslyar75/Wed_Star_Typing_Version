"""Экспорт и импорт документов: Word, HTML, Markdown, текст и .stdoc.

Разбор и сборка файлов общие с десктопом — app/docs_shared (копия, tools/sync_docs.py). Содержимое ходит
в виде сегментов десктопа, метки текста переводит docs_files.py. PDF на сервере не собираем: браузерная печать.
"""

from __future__ import annotations

import io
import json
import re
import zipfile
from datetime import datetime
from pathlib import Path

from app.docs_shared import docs_docx, docs_export, mdlite, scheme_core

EXPORT_KINDS = ("txt", "md", "html", "docx", "stdoc")
IMPORT_KINDS = (".txt", ".md", ".markdown", ".docx", ".stdoc")
KINDS = ("text", "flow", "site")

plain_from_md = mdlite.plain


def _segments(content) -> tuple[list, dict, dict]:
    """Строка — документ без картинок."""
    return ([{"t": content}] if content else [], {}, {}) if isinstance(content, str) else content


def export_txt(title: str, content) -> bytes:
    text = "".join(s.get("t", "") for s in _segments(content)[0])
    return ((title.strip() + "\n\n" if title.strip() else "") + mdlite.plain(text)).encode("utf-8")


def export_md(title: str, content) -> bytes:
    """Markdown; с картинками — архив: файл .md и папка с ними рядом, как у десктопа."""
    segments, images, _s = _segments(content)
    parts = [f"# {title.strip()}\n\n"] if title.strip() else []
    for s in segments:
        if "t" in s:
            parts.append(s["t"].replace("\r\n", "\n"))
        else:
            src = "files/" + Path(s["img"]).name
            parts.append(f'<img src="{src}" width="{s["w"]}">' if s.get("w") else f"![]({src})")
    text = "".join(parts)
    raw = (text if text.endswith("\n") else text + "\n").encode("utf-8")
    if not images:
        return raw
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as z:
        z.writestr("document.md", raw)
        for name, data in images.items():
            z.writestr("files/" + Path(name).name, data)
    return buf.getvalue()


def export_html(title: str, content) -> bytes:
    return docs_export.html_bytes(title, *_segments(content))


def export_docx(title: str, content) -> bytes:
    return docs_export.docx_bytes(title, *_segments(content))


def _stamp(value) -> float:
    try:
        return datetime.fromisoformat(value).timestamp()
    except (TypeError, ValueError):
        return 0.0


def export_stdoc(title: str, content, *, created: str | None = None, modified: str | None = None, kind: str = "text") -> bytes:
    """Файл десктопа (формат 2): программа открывает его вместе с картинками и схемами."""
    segments, images, schemes = _segments(content)
    out, sources = [], {}
    for s in segments:
        s = dict(s)
        if s.get("img") in schemes:
            s["scheme"] = "schemes/" + Path(s["img"]).stem + ".json"
            sources[s["scheme"]] = schemes[s["img"]]
        out.append(s)
    meta = {"format": 2, "title": title, "segments": out}
    for key, value in (("created", _stamp(created)), ("modified", _stamp(modified))):
        if value:
            meta[key] = value
    if kind != "text":
        meta["kind"] = kind
    if sources:
        meta["scheme_text"] = " ".join(scheme_core.words(d) for d in sources.values())[:20_000]
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as z:
        z.writestr("document.json", json.dumps(meta, ensure_ascii=False, indent=1))
        for name, data in images.items():
            z.writestr(name, data, compress_type=zipfile.ZIP_STORED)
        for name, data in sources.items():
            z.writestr(name, json.dumps(data, ensure_ascii=False))
    return buf.getvalue()


# -- импорт ------------------------------------------------------------------------------------------
def import_txt(raw: bytes) -> list:
    for enc in ("utf-8-sig", "cp1251"):
        try:
            return [{"t": raw.decode(enc).replace("\r\n", "\n")}]
        except UnicodeDecodeError:
            continue
    return [{"t": raw.decode("utf-8", "replace").replace("\r\n", "\n")}]


def import_md(raw: bytes) -> tuple[str, list]:
    text = raw.decode("utf-8-sig").replace("\r\n", "\n")
    m = re.match(r"\s*#\s+(.+?)\s*(?:\n+|$)", text)
    return (m.group(1).strip(), [{"t": text[m.end():]}]) if m else ("", [{"t": text}])


def import_stdoc(raw: bytes) -> tuple[str, list, dict, dict, str]:
    """Файл мог прийти со стороны: размер распаковки ограничен, источники схем проверяются."""
    with zipfile.ZipFile(io.BytesIO(raw)) as z:
        docs_docx.check_zip(z, len(raw))
        meta = json.loads(z.read("document.json").decode("utf-8"))
        if not isinstance(meta, dict):
            raise ValueError("not a document")
        title = str(meta.get("title") or "")
        if isinstance(meta.get("body"), str):                    # прежняя выгрузка веба
            return title, [{"t": meta["body"].replace("\r\n", "\n")}], {}, {}, "text"
        names = set(z.namelist())
        segments = [s for s in meta.get("segments") or [] if isinstance(s, dict)]
        images: dict[str, bytes] = {}
        schemes: dict[str, dict] = {}
        for s in segments:
            name, src = s.get("img"), s.get("scheme")
            if not isinstance(name, str):
                continue
            if isinstance(src, str) and src.startswith("schemes/") and src in names:
                try:
                    schemes[name] = scheme_core.clean(z.read(src))
                    continue
                except scheme_core.SchemeError:
                    pass
            if name.startswith("images/") and name in names:
                images[name] = z.read(name)
    kind = meta.get("kind")
    return title, segments, images, schemes, kind if kind in KINDS and schemes else "text"


def read_file(filename: str, raw: bytes) -> tuple[str, list, dict, dict, str]:
    """→ (заголовок, сегменты, картинки, схемы, вид документа)."""
    stem, ext = Path(filename).stem or "doc", Path(filename).suffix.lower()
    if ext == ".stdoc":
        title, *rest = import_stdoc(raw)
        return (title or stem, *rest)
    if ext in (".md", ".markdown"):
        title, segments = import_md(raw)
        return title or stem, segments, {}, {}, "text"
    if ext == ".docx":
        title, segments, images = docs_docx.read(raw)
        return title or stem, segments, images, {}, "text"
    if ext in (".txt", ""):
        return stem, import_txt(raw), {}, {}, "text"
    raise ValueError(f"unsupported: {ext}")


def import_bytes(filename: str, raw: bytes) -> tuple[str, str]:
    """Только заголовок и текст, без картинок."""
    title, segments, *_rest = read_file(filename, raw)
    return title, "".join(s.get("t", "") for s in segments)
