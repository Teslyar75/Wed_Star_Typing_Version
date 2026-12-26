"""Картинки, блок-схемы и макеты в документах: доступ, чужие файлы, перенос с десктопом и обратно."""
import base64
import io
import json
import uuid
import zipfile
from datetime import timedelta

import pytest
from fastapi.testclient import TestClient
from PIL import Image

from app import api_docs, docs_files, docs_io
from app.db import SessionLocal, init_db
from app.docs_shared import docs_docx, scheme_core, scheme_templates
from app.main import app

init_db()

BUILD = {t[0]: t[3] for t in scheme_templates.templates()}


def _pilot() -> TestClient:
    c = TestClient(app)
    r = c.post("/api/pilots/register", json={"callsign": f"Fil-{uuid.uuid4().hex[:8]}", "pin": "4242"})
    assert r.status_code == 200
    c.cookies.set("st_token", r.cookies["st_token"])
    return c


def _png(color="red", size=(60, 40), fmt="PNG", **kw) -> bytes:
    buf = io.BytesIO()
    Image.new("RGB", size, color).save(buf, fmt, **kw)
    return buf.getvalue()


@pytest.fixture()
def a():
    return _pilot()


def _doc(c, body="", title="Док"):
    return c.post("/api/docs", json={"title": title, "body": body}).json()


def _put_picture(c, doc, raw=None):
    r = c.post(f"/api/docs/{doc['id']}/files", files={"file": ("a.png", raw or _png(), "image/png")})
    assert r.status_code == 200, r.text
    return r.json()


def _save(c, doc, body):
    r = c.put(f"/api/docs/{doc['id']}", json={"title": doc["title"], "body": body, "rev": doc["rev"]})
    assert r.status_code == 200, r.text
    return r.json()


def test_picture_is_shown_and_counted_as_no_words(a) -> None:
    doc = _doc(a)
    pic = _put_picture(a, doc)
    saved = _save(a, doc, f"раз два\n{pic['token']}\n")
    assert saved["words"] == 2
    got = a.get(f"/api/docs/{doc['id']}/files/{pic['key']}")
    assert got.headers["content-type"] == "image/png"
    assert got.headers["x-content-type-options"] == "nosniff"
    assert "sandbox" in got.headers["content-security-policy"]
    assert a.get("/api/docs").json()["items"][0]["snippet"] == "раз два"


def test_foreign_files_and_schemes_are_closed(a) -> None:
    b, guest = _pilot(), TestClient(app)
    doc = _doc(a)
    pic = _put_picture(a, doc)
    sch = a.post(f"/api/docs/{doc['id']}/schemes", json={"data": BUILD["algorithm"]()}).json()
    base = f"/api/docs/{doc['id']}"
    for path in (f"{base}/files/{pic['key']}", f"{base}/schemes/{sch['key']}", f"{base}/schemes/{sch['key']}?fmt=png",
                 f"{base}/versions/1", f"{base}/export?fmt=stdoc"):
        assert b.get(path).status_code == 404, path
        assert guest.get(path).status_code == 401, path
    assert b.post(f"{base}/files", files={"file": ("a.png", _png(), "image/png")}).status_code == 404
    assert b.post(f"{base}/schemes", json={"data": BUILD["algorithm"]()}).status_code == 404
    # свой документ с чужим ключом: картинки там нет, ни показать, ни выгрузить
    mine = _doc(b, pic["token"] + sch["token"])
    assert b.get(f"/api/docs/{mine['id']}/files/{pic['key']}").status_code == 404
    with zipfile.ZipFile(io.BytesIO(b.get(f"/api/docs/{mine['id']}/export?fmt=stdoc").content)) as z:
        assert z.namelist() == ["document.json"]


def test_own_token_copied_to_another_document(a) -> None:
    one, two = _doc(a), _doc(a)
    pic = _put_picture(a, one)
    _save(a, two, pic["token"])
    a.delete(f"/api/docs/{one['id']}")
    a.delete(f"/api/docs/{one['id']}/purge")
    assert a.get(f"/api/docs/{two['id']}/files/{pic['key']}").status_code == 200


@pytest.mark.parametrize("raw,code", [
    (b"<svg xmlns='http://www.w3.org/2000/svg' onload='alert(1)'/>", 415), (b"GIF89a broken", 415),
    (b"%PDF-1.4", 415), (b"\0" * (docs_files.MAX_IMAGE + 1), 413)])
def test_bad_pictures(a, raw, code) -> None:
    doc = _doc(a)
    assert a.post(f"/api/docs/{doc['id']}/files", files={"file": ("a.png", raw, "image/png")}).status_code == code


def test_pixel_bomb_and_metadata(a) -> None:
    doc = _doc(a)
    big = io.BytesIO()
    Image.new("1", (12_000, 12_000)).save(big, "PNG")
    assert a.post(f"/api/docs/{doc['id']}/files", files={"file": ("a.png", big.getvalue(), "image/png")}).status_code == 413
    exif = Image.Exif()
    exif[0x010E] = "SECRET-PLACE"
    pic = _put_picture(a, doc, _png(fmt="JPEG", exif=exif) + b"SECRET-TAIL")
    raw = a.get(f"/api/docs/{doc['id']}/files/{pic['key']}").content
    assert b"SECRET" not in raw


def test_quota(a, monkeypatch) -> None:
    doc = _doc(a)
    monkeypatch.setattr(docs_files, "TOTAL", 10)
    r = a.post(f"/api/docs/{doc['id']}/files", files={"file": ("a.png", _png(), "image/png")})
    assert (r.status_code, r.json()["detail"]) == (413, "docs_files_full")


def test_scheme_document(a) -> None:
    doc = a.post("/api/docs/scheme", json={"title": "Вход", "data": BUILD["service"]()}).json()
    assert doc["kind"] == "flow"
    key = docs_files.TOKEN.search(doc["body"]).group(3)
    base = f"/api/docs/{doc['id']}/schemes/{key}"
    assert a.get(base).json() == BUILD["service"]()
    assert a.get(base + "?fmt=png").content[:4] == b"\x89PNG"
    assert a.get(base + "?fmt=svg").headers["content-disposition"].startswith("attachment")
    assert a.get(base + "?fmt=zip").status_code == 400
    assert a.get(f"/api/docs/{doc['id']}/files/{key}").content[:4] == b"\x89PNG"
    assert [d["id"] for d in a.get("/api/docs?q=запрос верный").json()["items"]] == [doc["id"]]
    site = a.post("/api/docs/scheme", json={"title": "Магазин", "data": BUILD["shop"]()}).json()
    key = docs_files.TOKEN.search(site["body"]).group(3)
    with zipfile.ZipFile(io.BytesIO(a.get(f"/api/docs/{site['id']}/schemes/{key}?fmt=zip").content)) as z:
        assert set(z.namelist()) == {"index.html", "page-2.html", "page-3.html", "style.css"}


def test_scheme_is_saved_together_with_text(a) -> None:
    doc = a.post("/api/docs/scheme", json={"title": "В", "data": BUILD["algorithm"]()}).json()
    key = docs_files.TOKEN.search(doc["body"]).group(3)
    url = f"/api/docs/{doc['id']}"
    send = {"title": "В2", "body": doc["body"], "rev": 1, "scheme": {"key": key, "data": BUILD["service"]()}}
    saved = a.put(url, json=send).json()
    new = docs_files.TOKEN.search(saved["body"])
    assert new.group(3) != key and new.group(2) == "560" and saved["title"] == "В2"
    assert a.get(f"{url}/schemes/{new.group(3)}").json() == BUILD["service"]()
    # те же данные ещё раз — новая запись не нужна
    same = a.put(url, json={**send, "body": saved["body"], "rev": 2, "scheme": {"key": new.group(3), "data": BUILD["service"]()}}).json()
    assert same["body"] == saved["body"]
    # плохая схема, чужой ключ и устаревший rev ничего не меняют
    send = {**send, "body": saved["body"], "rev": 3}
    assert a.put(url, json={**send, "scheme": {"key": new.group(3), "data": {"kind": "x"}}}).status_code == 422
    assert a.put(url, json={**send, "scheme": {"key": "0" * 16, "data": BUILD["service"]()}}).status_code == 404
    assert a.put(url, json={**send, "rev": 1}).status_code == 409
    assert a.get(url).json()["rev"] == 3


def test_bad_schemes_are_refused(a) -> None:
    doc = _doc(a)
    for bad in ({}, {"kind": "flow", "nodes": [{"id": "<b>", "shape": "step"}]}, {"kind": "site", "pages": []}):
        assert a.post(f"/api/docs/{doc['id']}/schemes", json={"data": bad}).status_code == 422
        assert a.post("/api/docs/scheme", json={"data": bad}).status_code == 422
    assert [d["id"] for d in a.get("/api/docs").json()["items"]] == [doc["id"]]


def test_steps_and_templates(a) -> None:
    got = a.post("/api/docs/scheme/from-steps", json={"text": "Начало\nВерно?\n да: А\n нет: Б\nКонец"}).json()["data"]
    assert len(got["nodes"]) == 5
    assert a.post("/api/docs/scheme/from-steps", json={"text": "а\n" * 1001}).status_code == 422
    lists = a.get("/api/docs/scheme/templates").json()
    assert {t["id"] for t in lists["items"]} == set(BUILD)
    assert set(lists["blocks"]) == set(scheme_core.BLOCKS)


def test_file_travels_there_and_back(a) -> None:
    """Веб → .stdoc → веб: текст, картинка, схема и макет те же."""
    doc = _doc(a)
    pic = _put_picture(a, doc)
    s1 = a.post(f"/api/docs/{doc['id']}/schemes", json={"data": BUILD["algorithm"]()}).json()
    s2 = a.post(f"/api/docs/{doc['id']}/schemes", json={"data": BUILD["card"]()}).json()
    text = f"до\n{pic['token']}\nмежду\n{s1['token']}\n{s2['token']}\nпосле\n"
    _save(a, doc, text)
    raw = a.get(f"/api/docs/{doc['id']}/export?fmt=stdoc").content
    with zipfile.ZipFile(io.BytesIO(raw)) as z:
        meta = json.loads(z.read("document.json"))
        assert meta["format"] == 2
        assert [("img" in s, "scheme" in s) for s in meta["segments"] if "img" in s] == [(True, False), (True, True), (True, True)]
    back = a.post("/api/docs/import", files={"file": ("x.stdoc", raw, "application/zip")}).json()
    assert docs_files.TOKEN.sub("*", back["body"]) == docs_files.TOKEN.sub("*", text)
    assert [m.group(2) for m in docs_files.TOKEN.finditer(back["body"])] == [m.group(2) for m in docs_files.TOKEN.finditer(text)]
    keys = [m.group(3) for m in docs_files.TOKEN.finditer(back["body"])]
    assert a.get(f"/api/docs/{back['id']}/schemes/{keys[1]}").json() == BUILD["algorithm"]()
    assert a.get(f"/api/docs/{back['id']}/schemes/{keys[2]}").json() == BUILD["card"]()


def test_every_export_carries_pictures(a) -> None:
    doc = _doc(a)
    pic = _put_picture(a, doc)
    sch = a.post(f"/api/docs/{doc['id']}/schemes", json={"data": BUILD["shop"]()}).json()
    old = f'<img src="data:image/png;base64,{base64.b64encode(_png("blue")).decode()}" width="40">'
    _save(a, doc, f"{pic['token']}\n{sch['token']}\n{old}\n| a | b |\n|---|---|\n| 1 | 2 |\n[x](javascript:alert(1))\n")
    page = a.get(f"/api/docs/{doc['id']}/export?fmt=html").text
    assert page.count("<img ") == 1 + 3 + 1
    assert "javascript:" not in page and "st:" not in page
    with zipfile.ZipFile(io.BytesIO(a.get(f"/api/docs/{doc['id']}/export?fmt=docx").content)) as z:
        assert sum(n.startswith("word/media/") for n in z.namelist()) == 5
        assert "<w:tbl>" in z.read("word/document.xml").decode()
    with zipfile.ZipFile(io.BytesIO(a.get(f"/api/docs/{doc['id']}/export?fmt=md").content)) as z:
        assert len(z.namelist()) == 4
    assert "st:" not in a.get(f"/api/docs/{doc['id']}/export?fmt=txt").text


def test_word_and_markdown_bring_pictures(a) -> None:
    raw = docs_io.export_docx("Имя", ([{"t": "текст\n"}, {"img": "images/1.png", "w": 50}], {"images/1.png": _png()}, {}))
    got = a.post("/api/docs/import", files={"file": ("x.docx", raw, "application/zip")}).json()
    assert got["title"] == "Имя" and docs_files.TOKEN.search(got["body"])
    md = f"# Т\n\n![](data:image/png;base64,{base64.b64encode(_png()).decode()})\n"
    got = a.post("/api/docs/import", files={"file": ("x.md", md.encode(), "text/markdown")}).json()
    assert docs_files.TOKEN.search(got["body"]) and "base64" not in got["body"]


def test_old_documents_are_not_rewritten(a) -> None:
    old = f'x <img src="data:image/png;base64,{base64.b64encode(_png()).decode()}" width="400"> y'
    doc = _doc(a, old)
    assert a.get(f"/api/docs/{doc['id']}").json()["body"] == old
    assert doc["words"] == 2


def test_dangerous_archives(a) -> None:
    def send(name, parts):
        buf = io.BytesIO()
        with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as z:
            for n, raw in parts.items():
                z.writestr(n, raw)
        return a.post("/api/docs/import", files={"file": (name, buf.getvalue(), "application/zip")}).status_code

    assert send("b.stdoc", {"document.json": "{}", "images/1.png": b"\0" * (docs_docx.MAX_UNPACKED + 1)}) == 400
    assert send("b.docx", {"word/document.xml": '<!DOCTYPE a [<!ENTITY b "c">]><a>&b;</a>'}) == 400
    assert send("b.stdoc", {"document.json": "[1]"}) == 400
    assert send("b.stdoc", {"other": "x"}) == 400
    # битая картинка и поддельный источник не мешают открыть текст
    ok = {"document.json": json.dumps({"format": 2, "title": "t", "kind": "flow", "segments": [
        {"t": "текст"}, {"img": "images/1.png"}, {"img": "../../x"}, {"img": "images/2.png", "scheme": "schemes/2.json"}]}),
        "images/1.png": b"<svg/>", "schemes/2.json": '{"kind":"flow","nodes":1}'}
    assert send("ok.stdoc", ok) == 200
    assert a.get("/api/docs").json()["items"][0]["kind"] == "text"


def test_versions_show_their_own_scheme_and_sweep(a, monkeypatch) -> None:
    monkeypatch.setattr(api_docs, "VERSION_EVERY", timedelta(0))
    doc = a.post("/api/docs/scheme", json={"title": "В", "data": BUILD["algorithm"]()}).json()
    first = docs_files.TOKEN.search(doc["body"]).group(3)
    sch = a.post(f"/api/docs/{doc['id']}/schemes", json={"data": BUILD["service"]()}).json()
    lost = _put_picture(a, doc)["key"]
    with SessionLocal() as db:
        for row in db.query(docs_files.PilotDocFile).filter(docs_files.PilotDocFile.doc_id == doc["id"]):
            row.created_at = row.created_at - timedelta(days=3)
        db.commit()
    doc = _save(a, doc, sch["token"])
    ver = a.get(f"/api/docs/{doc['id']}/versions").json()["items"][0]
    seen = a.get(f"/api/docs/{doc['id']}/versions/{ver['id']}").json()
    assert first in seen["body"]
    doc = _save(a, doc, sch["token"] + " ")
    base = f"/api/docs/{doc['id']}/files/"
    assert a.get(base + first).status_code == 200          # нужна версии
    assert a.get(base + lost).status_code == 404           # ничья и старая
    assert a.post(f"/api/docs/{doc['id']}/restore", json={"version_id": ver["id"]}).json()["body"] == seen["body"]
    a.delete(f"/api/docs/{doc['id']}")
    a.delete(f"/api/docs/{doc['id']}/purge")
    with SessionLocal() as db:
        assert db.query(docs_files.PilotDocFile).filter(docs_files.PilotDocFile.doc_id == doc["id"]).count() == 0
