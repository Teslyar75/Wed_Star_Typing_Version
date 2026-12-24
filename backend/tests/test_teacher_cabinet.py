"""Кабинет учителя: выдача группе, проверка на сервере, сигналы, возврат, личное ученика, письма."""

from __future__ import annotations

import json
import uuid
from datetime import date, datetime, timedelta

import pytest
from fastapi.testclient import TestClient

from app import mailer, practice_check, study_log
from app import teacher_cabinet as cab
from app.api_english import PracticeRep, PracticeTask, VocabWord
from app.config import settings
from app.db import SessionLocal, init_db
from app.main import app
from app.pilots import Pilot
from app.study_log import StudyEvent

init_db()
T = "/api/teacher"
P = "/api/english/practice/tasks"
# Уроки грамматики лежат в десктопном проекте; в CI его рядом нет.
lessons_needed = pytest.mark.skipif(not settings.stamina_available(), reason="нужен каталог десктопа")


def person(teacher: bool = False) -> TestClient:
    c = TestClient(app)
    r = c.post("/api/pilots/register", json={"callsign": "C-" + uuid.uuid4().hex[:8], "pin": "1234"})
    assert r.status_code == 200, r.text
    c.pid = r.json()["id"]
    if teacher:
        with SessionLocal() as db:
            db.get(Pilot, c.pid).is_teacher = True
            db.commit()
    return c


def word(text: str = "") -> dict:
    text = text or "w" + uuid.uuid4().hex[:8]
    with SessionLocal() as db:
        w = VocabWord(word=text, slug=text, translation="слово", meta=json.dumps(
            {"sentences": [{"en": f"I like {text}, really.", "ru": "Мне нравится."}]}))
        db.add(w)
        db.commit()
        return {"type": "word", "word_id": w.id, "source_id": text, "label": text, "detail": "слово"}


@pytest.fixture
def crew():
    t, a, b = person(True), person(), person()
    g = t.post(f"{T}/groups", json={"name": "7Б"}).json()["id"]
    code = t.post(f"{T}/groups/{g}/code").json()["join_code"]
    for s in (a, b):
        assert s.post(f"{T}/join", json={"code": code, "agree": True}).json()["joined"]
    return t, a, b, g, code


def give(t, g, items, **kw):
    r = t.post(f"{T}/groups/{g}/assign", json={"title": "Слова", "items": items, "goal": 1, **kw})
    assert r.status_code == 200, r.text
    return r.json()["batch"]


def mine(s) -> dict:
    return s.get(P).json()["tasks"][0]


def answer(s, task, text, key="", **kw):
    r = s.post(f"{P}/{task['id']}/attempt", json={"item_key": key or task["items"][0]["key"], "answers": {"text": text}, **kw})
    assert r.status_code == 200, r.text
    return r.json()


def day(n: int) -> str:
    return (date.today() + timedelta(days=n)).isoformat()


def test_group_task_reaches_everyone_and_newcomers(crew):
    t, a, b, g, code = crew
    w = word()
    batch = give(t, g, [w], deadline=day(3))
    give(t, g, [w], deadline=day(-1), title="Старое")
    give(t, g, [w], student_ids=[a.pid], title="Только одному")
    assert mine(b)["title"] == "Старое" and len(a.get(P).json()["tasks"]) == 3
    late = person()
    late.post(f"{T}/join", json={"code": code, "agree": True})
    got = late.get(P).json()["tasks"]
    assert [x["title"] for x in got] == ["Слова"]              # ни просроченного, ни чужого личного
    assert got[0]["role"] == "assigned" and got[0]["group"] == "7Б" and got[0]["teacher"]
    late.post(f"{T}/groups/{g}/leave")
    late.post(f"{T}/join", json={"code": code, "agree": True})
    assert len(late.get(P).json()["tasks"]) == 1                # вернулся — второй раз не выдаём

    assert t.patch(f"{T}/batches/{batch}", json={"title": "Новое имя", "deadline": day(5)}).json()["tasks"] == 3
    table = t.get(f"{T}/groups/{g}/table").json()
    col = next(c for c in table["columns"] if c["batch"] == batch)
    assert col["title"] == "Новое имя" and col["deadline"] == day(5)
    assert {r["id"] for r in table["students"]} == {a.pid, b.pid, late.pid}
    assert t.delete(f"{T}/batches/{batch}").json()["tasks"] == 3
    assert late.get(P).json()["tasks"] == []


def test_other_people_get_nothing(crew):
    t, a, b, g, _ = crew
    batch = give(t, g, [word()])
    tid = mine(a)["id"]
    x = person(True)
    assert x.get(f"{T}/groups/{g}/table").status_code == 404
    assert x.post(f"{T}/groups/{g}/assign", json={"title": "x", "items": [word()]}).status_code == 404
    assert x.patch(f"{T}/batches/{batch}", json={"title": "x"}).status_code == 404
    assert x.delete(f"{T}/batches/{batch}").status_code == 404
    for url in (f"{T}/tasks/{tid}", f"{T}/students/{a.pid}/report"):
        assert x.get(url).status_code == 404 and a.get(url).status_code == 403
    assert x.post(f"{T}/tasks/{tid}/review", json={"action": "accept"}).status_code == 404
    assert x.get(f"{T}/attention").json()["signals"] == []
    assert b.get(f"{P}/{tid}/exercise", params={"key": "x"}).status_code == 403
    a.post(f"{T}/groups/{g}/leave")
    assert t.get(f"{T}/tasks/{tid}").status_code == 404        # вышел — учитель больше не видит
    assert t.get(f"{T}/students/{a.pid}/report").status_code == 404


@lessons_needed
def test_server_checks_written_answers(crew):
    t, a, _b, g, _ = crew
    w = word()
    give(t, g, [w, {**w, "type": "sentence", "sentence_index": 0},
                {"type": "verb", "source_id": "go", "label": "go"},
                {"type": "grammar", "source_id": "u001", "label": "be"}])
    task = mine(a)
    assert task["state"] == "new"
    kw, ks, kv, kg = [i["key"] for i in task["items"]]
    ex = a.get(f"{P}/{task['id']}/exercise", params={"key": kw}).json()
    assert ex["kind"] == "word" and ex["label"] == w["label"] and ex["sentences"]
    bad = answer(a, task, w["label"] + "z", kw)
    assert not bad["counted"] and bad["score"] < 80 and bad["parts"][0]["answer"] == w["label"]
    assert answer(a, task, f" {w['label'].upper()}! ", kw)["counted"]
    assert answer(a, task, f"i like {w['label']} really", ks)["counted"]
    r = a.post(f"{P}/{task['id']}/attempt", json={"item_key": kv, "answers": {"v2": "went", "v3": "goed"}, "score": 100}).json()
    assert r["score"] == 50 and not r["counted"]                # присланная оценка не спорит с проверкой
    assert a.post(f"{P}/{task['id']}/attempt", json={"item_key": kv, "answers": {"v2": "went", "v3": "gone"}}).json()["counted"]

    lesson = a.get(f"{P}/{task['id']}/exercise", params={"key": kg}).json()
    assert lesson["kind"] == "lesson" and lesson["drills"] and not {"answers", "raw", "why"} & set(lesson["drills"][0])
    _title, drills = practice_check.lesson("en", "u001")
    right = {d["id"]: practice_check._drill_ok(d, "")[1] for d in drills}
    first = drills[0]["id"]
    r = a.post(f"{P}/{task['id']}/attempt", json={"item_key": kg, "answers": {first: right[first]}}).json()
    assert not r["counted"] and r["parts"][0]["ok"] and r["parts"][1]["answer"]
    done = a.post(f"{P}/{task['id']}/attempt", json={"item_key": kg, "answers": right}).json()
    assert done["counted"] and done["complete"]
    v = mine(a)
    assert v["state"] == "done" and not v["device"] and not v["late"]
    rep = t.get(f"{T}/students/{a.pid}/report").json()
    assert rep["topics"][0]["lesson_id"] == "u001" and rep["totals"]["checked"] == rep["totals"]["items"] > 0
    assert {h["key"] for h in rep["hard"]} == {kw, kv, kg}


def test_pronunciation_is_marked_as_device(crew):
    t, a, _b, g, _ = crew
    give(t, g, [word()])
    task = mine(a)
    a.post(f"{P}/{task['id']}/attempt", json={"item_key": task["items"][0]["key"], "score": 90})
    assert mine(a)["device"] and mine(a)["state"] == "done"
    assert t.get(f"{T}/groups/{g}/table").json()["students"][0]["cells"]


def test_offline_work_is_on_time_and_counted_once(crew):
    t, a, _b, g, _ = crew
    w = word()
    give(t, g, [w], deadline=day(-1), goal=2)
    task = mine(a)
    at = datetime.utcnow() - timedelta(days=1)
    eid = "d:" + uuid.uuid4().hex
    for n in (1, 2):
        kw = {"event_id": f"{eid}:{n}", "done_at": at.isoformat() + "Z", "day": day(-1)}
        first = answer(a, task, w["label"], **kw)
        again = answer(a, task, w["label"], **kw)
        assert first["good"] == again["good"] == n
    v = mine(a)
    assert v["state"] == "done" and not v["late"] and v["done_at"][:16] == at.isoformat()[:16]
    assert v["received_at"][:10] == datetime.utcnow().date().isoformat()
    with SessionLocal() as db:
        rows = db.query(StudyEvent).filter_by(pilot_id=a.pid, task_id=task["id"]).all()
        assert len(rows) == 2 and all(r.day == day(-1) and r.checked for r in rows)
    # голос без сети — тоже один раз
    give(t, g, [word()], goal=5)
    voice = mine(a)
    for _ in range(2):
        r = a.post(f"{P}/{voice['id']}/attempt", json={"item_key": voice["items"][0]["key"], "score": 95,
                                                       "event_id": "v" + eid, "done_at": at.isoformat() + "Z"}).json()
    assert r["good"] == 1
    # «сделано в будущем» и «год назад» не принимаем — ставим время сервера
    give(t, g, [w], deadline=day(-1), title="Поздно")
    late = mine(a)
    answer(a, late, w["label"], done_at="2020-01-01T00:00:00Z", day="2020-01-01")
    assert mine(a)["late"]


def test_attention_signals(crew):
    t, a, b, g, _ = crew
    w = word()
    give(t, g, [w], deadline=day(-2), title="Просрочено")
    give(t, g, [w], deadline=day(1), title="Завтра")
    give(t, g, [w], title="Забыто")
    give(t, g, [w], title="Свежее")
    with SessionLocal() as db:
        for x in db.query(PracticeTask).filter_by(group_id=g, title="Забыто"):
            x.created_at = datetime.utcnow() - timedelta(days=3)
        db.commit()
    fresh = mine(a)
    for _ in range(cab.STUCK):
        answer(a, fresh, "не знаю")
    got = t.get(f"{T}/attention", params={"group_id": g}).json()
    pairs = [(s["kind"], s["task"]["title"], s["student"]["id"]) for s in got["signals"]]
    assert ("stuck", "Свежее", a.pid) in pairs and ("idle", "Забыто", b.pid) in pairs
    assert ("overdue", "Просрочено", a.pid) in pairs and ("soon", "Завтра", b.pid) in pairs
    assert got["counts"] == {"overdue": 2, "soon": 2, "stuck": 1, "idle": 2, "review": 0}
    assert ("idle", "Свежее", b.pid) not in pairs
    answer(a, fresh, w["label"])
    assert t.get(f"{T}/attention").json()["counts"]["review"] == 1


def test_return_and_accept(crew):
    t, a, _b, g, _ = crew
    w = word()
    give(t, g, [w], deadline=day(2))
    task = mine(a)
    url = f"{T}/tasks/{task['id']}/review"
    assert t.post(url, json={"action": "return", "note": "Ещё раз"}).status_code == 409
    answer(a, task, w["label"])
    assert t.post(url, json={"action": "return"}).status_code == 400
    back = t.post(url, json={"action": "return", "note": "Ещё раз", "deadline": day(4)}).json()
    assert back["state"] == "returned" and back["deadline"] == day(4)
    v = mine(a)
    assert v["review_note"] == "Ещё раз" and v["items"][0]["good"] == 0 and v["items"][0]["attempts"] == 1
    assert v["done_at"] == ""
    answer(a, task, w["label"])
    assert mine(a)["state"] == "done"
    assert t.post(url, json={"action": "accept", "note": "Отлично"}).json()["state"] == "accepted"
    d = t.get(f"{T}/tasks/{task['id']}").json()
    assert [e["kind"] for e in d["events"]] == ["assigned", "started", "completed", "returned", "completed", "accepted"]
    assert d["events"][3]["detail"] == "Ещё раз"
    assert {e["kind"] for e in a.get(f"{P}/{task['id']}/events").json()["events"]} >= {"returned", "accepted"}
    assert t.get(f"{T}/attention").json()["counts"]["review"] == 0


def test_extra_task_from_mistakes(crew):
    t, a, b, g, _ = crew
    w1, w2 = word(), word()
    give(t, g, [w1, w2])
    task = mine(a)
    answer(a, task, "нет", task["items"][1]["key"])
    hard = t.get(f"{T}/students/{a.pid}/report").json()["hard"]
    assert [h["label"] for h in hard] == [w2["label"]] and hard[0]["misses"] == 1
    made = t.post(f"{T}/students/{a.pid}/extra", json={"keys": [hard[0]["key"]], "title": "Ошибки"})
    assert made.status_code == 200, made.text
    got = mine(a)
    assert got["title"] == "Ошибки" and [i["label"] for i in got["items"]] == [w2["label"]]
    row = next(r for r in t.get(f"{T}/groups/{g}/table").json()["students"] if r["id"] == a.pid)
    assert [p["title"] for p in row["personal"]] == ["Ошибки"]
    assert t.post(f"{T}/students/{a.pid}/extra", json={"keys": ["w:0"], "title": "x"}).status_code == 400


def test_private_activity_only_with_consent(crew):
    t, a, _b, g, _ = crew
    with SessionLocal() as db:
        study_log.add(db, a.pid, section="speedread", ref="моя тайная книга", seconds=600)
        db.commit()
    url = f"{T}/students/{a.pid}/report"
    rep = t.get(url).json()
    assert rep["outside"] == [] and rep["totals"]["items"] == 0 and not rep["shares_activity"]
    assert a.post(f"{T}/groups/{g}/share", json={"on": True}).json()["share_activity"]
    assert a.get(f"{T}/mine").json()["groups"][0]["share_activity"]
    raw = t.get(url).text
    assert "speedread" in raw and "тайная" not in raw            # раздел и время, но не что читал
    a.post(f"{T}/groups/{g}/share", json={"on": False})
    assert t.get(url).json()["outside"] == []
    assert a.post(f"{T}/groups/999999/share", json={"on": True}).status_code == 404


@lessons_needed
def test_other_language_words_and_lessons(crew):
    t, a, _b, g, _ = crew
    got = t.get(f"{T}/pick", params={"lang": "de", "level": "A1"}).json()
    if not got["items"]:
        pytest.skip("немецкого словаря нет")
    w = got["items"][0]
    lessons = t.get(f"{T}/pick", params={"lang": "de", "kind": "grammar", "level": "A1"}).json()["items"]
    items = [{**w, "detail": w["translation"]}, *lessons[:1]]
    give(t, g, [{k: v for k, v in i.items() if k != "translation"} for i in items], lang="de")
    task = mine(a)
    assert task["lang"] == "de" and task["items"][0]["key"] == f"w:{w['source_id']}"
    ex = a.get(f"{P}/{task['id']}/exercise", params={"key": task["items"][0]["key"]}).json()
    assert answer(a, task, ex["label"])["counted"]
    if lessons:
        key = task["items"][1]["key"]
        right = {d["id"]: d["show"] for d in practice_check.lesson("de", lessons[0]["source_id"])[1]}
        assert a.post(f"{P}/{task['id']}/attempt", json={"item_key": key, "answers": right}).json()["complete"]
    bad = t.post(f"{T}/groups/{g}/assign", json={"title": "x", "lang": "de", "items": [
        {"type": "word", "source_id": "нет-такого", "label": "x"}]})
    assert bad.status_code == 400
    found = t.post(f"{T}/pick", json={"lang": "de", "words": [ex["label"], "qqqqqzz"]}).json()
    assert found["items"][0]["source_id"] == w["source_id"] and found["missing"] == ["qqqqqzz"]


@lessons_needed
def test_pick_english():
    t, w = person(True), word()
    got = t.get(f"{T}/pick", params={"q": w["label"]}).json()
    assert got["total"] == 1 and got["items"][0]["word_id"] == w["word_id"]
    assert t.get(f"{T}/pick", params={"kind": "grammar", "level": "A1"}).json()["total"] > 3
    assert t.get(f"{T}/pick", params={"kind": "verb", "q": "go"}).json()["items"][0]["type"] == "verb"
    assert t.post(f"{T}/pick", json={"words": [w["label"], "zzqx"]}).json()["missing"] == ["zzqx"]
    assert person().get(f"{T}/pick").status_code == 403
    assert t.get(f"{T}/pick", params={"lang": "xx"}).status_code == 400


def test_pack_for_offline(crew):
    t, a, _b, g, _ = crew
    w = word()
    give(t, g, [w])
    task = a.get("/api/english/practice/pack").json()["tasks"][0]
    assert task["exercises"][0]["label"] == w["label"]
    answer(a, task, w["label"])
    assert a.get("/api/english/practice/pack").json()["tasks"][0]["exercises"] == []


def test_count_tells_about_news(crew):
    t, a, _b, g, _ = crew
    url = "/api/english/practice/count"
    assert a.get(url).json() == {"open": 0, "latest": 0}
    w = word()
    give(t, g, [w])
    first = a.get(url).json()
    assert first["open"] == 1 and first["latest"] > 0
    task = mine(a)
    answer(a, task, w["label"])
    assert a.get(url).json()["open"] == 0
    t.post(f"{T}/tasks/{task['id']}/review", json={"action": "return", "note": "x"})
    assert a.get(url).json()["latest"] > first["latest"]


def test_digest(crew, monkeypatch):
    t, a, _b, g, _ = crew
    w = word()
    give(t, g, [w], deadline=day(-1), title="Долг")
    assert t.get(f"{T}/digest").json() == {"mode": "off", "mail": mailer.enabled(), "email": False}
    letter = t.get(f"{T}/digest/preview", params={"lang": "ru"}).json()
    assert "Долг" in letter["text"] and "Просрочено — 2" in letter["text"]
    for lang in mailer.TEXTS["reset"]:
        assert cab.MAIL[lang].keys() == cab.MAIL["ru"].keys()
        assert t.get(f"{T}/digest/preview", params={"lang": lang, "mode": "weekly"}).json()["subject"]
    assert t.put(f"{T}/digest", json={"mode": "daily", "lang": "ru"}).json()["mode"] == "daily"
    assert a.put(f"{T}/digest", json={"mode": "daily"}).status_code == 403

    sent = []
    monkeypatch.setattr(mailer, "enabled", lambda: True)
    monkeypatch.setattr(mailer, "send", lambda to, subject, text: sent.append(to) or True)
    monkeypatch.setattr(cab, "_mailbox", lambda _db, p: type("A", (), {"email": f"t{p.id}@x"}))
    now = datetime.now().replace(hour=8)
    me = f"t{t.pid}@x"
    cab.send_due(now)
    assert me not in sent                                        # включили сегодня — первое письмо завтра
    cab.send_due(now + timedelta(days=1))
    cab.send_due(now + timedelta(days=1))
    assert sent.count(me) == 1
    cab.send_due((now + timedelta(days=2)).replace(hour=3))
    assert sent.count(me) == 1                                   # ночью не пишем
    t.put(f"{T}/digest", json={"mode": "weekly"})
    for n in range(2, 9):
        cab.send_due(now + timedelta(days=n))
    assert sent.count(me) == 2
    t.put(f"{T}/digest", json={"mode": "off"})
    cab.send_due(now + timedelta(days=30))
    assert sent.count(me) == 2


def test_rows_keep_working_after_account_erase(crew):
    t, a, _b, g, _ = crew
    give(t, g, [word()])
    with SessionLocal() as db:
        assert db.query(PracticeRep).filter_by(pilot_id=a.pid).count() == 0
        from app import personal_data

        personal_data.erase(db, db.get(Pilot, t.pid))
        db.commit()
    assert mine(a)["title"] == "Слова" and mine(a)["teacher"] == ""
