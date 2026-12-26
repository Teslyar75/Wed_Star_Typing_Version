"""Срез: один ответ на пункт, без подсказок, итог в процентах. Отчёт учителя по ученикам и по пунктам."""
from __future__ import annotations

from app.api_english import PracticeTask
from app.db import SessionLocal
from tests.test_teacher_cabinet import P, T, answer, crew, give, mine, person, word  # noqa: F401 — crew нужна как фикстура


def report(t, batch):
    r = t.get(f"{T}/batches/{batch}/report")
    assert r.status_code == 200, r.text
    return r.json()


def test_check_hides_answers_and_takes_one_try(crew):  # noqa: F811
    t, a, _b, g, _ = crew
    one, two = word(), word()
    give(t, g, [one, two], kind="check", goal=5)
    task = mine(a)
    assert (task["kind"], task["goal"], task["result"], task["state"]) == ("check", 1, 0, "new")
    assert one["label"] not in str([i["label"] for i in task["items"]]) and task["words"][0]["word"] != one["label"]
    key = task["items"][0]["key"]
    ex = a.get(f"{P}/{task['id']}/exercise", params={"key": key}).json()
    assert ex["exam"] and ex["translation"] == "слово" and one["label"] not in str(ex)
    pack = next(x for x in a.get("/api/english/practice/pack").json()["tasks"] if x["id"] == task["id"])
    assert one["label"] not in str(pack["exercises"])

    # Оценке с устройства срез не верит.
    r = a.post(f"{P}/{task['id']}/attempt", json={"item_key": key, "score": 100})
    assert r.status_code == 400 and r.json()["detail"]["code"] == "answer_in_writing"

    assert answer(a, task, "мимо", key)["done"] is True
    again = answer(a, task, one["label"], key)                       # второй раз правильно — уже не считается
    assert again["locked"] and not again["counted"] and again["attempts"] == 1
    assert mine(a)["items"][0]["label"] == one["label"]              # после ответа слово видно
    last = answer(a, task, two["label"], task["items"][1]["key"])
    assert last["complete"] and not last["locked"]
    done = mine(a)
    first = done["items"][0]["last_score"]
    assert done["state"] == "done" and done["result"] == round((first + 100) / 2) and first < 80


def test_report_by_student_and_item(crew):  # noqa: F811
    t, a, b, g, _ = crew
    one, two = word(), word()
    batch = give(t, g, [one, two], kind="check")
    ta = mine(a)
    answer(a, ta, one["label"], ta["items"][0]["key"])
    answer(a, ta, two["label"], ta["items"][1]["key"])
    rep = report(t, batch)
    assert (rep["kind"], rep["average"], [i["label"] for i in rep["items"]]) == ("check", 100, [one["label"], two["label"]])
    rows = {s["id"]: s for s in rep["students"]}
    assert (rows[a.pid]["done_items"], rows[a.pid]["result"], rows[a.pid]["state"]) == (2, 100, "done")
    assert (rows[b.pid]["done_items"], rows[b.pid]["result"], rows[b.pid]["state"]) == (0, 0, "new")
    assert rows[a.pid]["items"][ta["items"][0]["key"]]["passed"] and [i["tried"] for i in rep["items"]] == [1, 1]
    # Чужой учитель и ученик отчёта не видят; вышедший из группы из него пропадает.
    assert person(True).get(f"{T}/batches/{batch}/report").status_code == 404
    assert a.get(f"{T}/batches/{batch}/report").status_code == 403
    a.post(f"{T}/groups/{g}/leave")
    assert [s["id"] for s in report(t, batch)["students"]] == [b.pid]


def test_homework_report_counts_repeats(crew):  # noqa: F811
    t, a, _b, g, _ = crew
    w = word()
    batch = give(t, g, [w], goal=2)
    task = mine(a)
    assert (task["kind"], task["result"], task["items"][0]["label"]) == ("homework", None, w["label"])
    answer(a, task, "мимо")
    answer(a, task, w["label"])
    rep = report(t, batch)
    cell = next(s for s in rep["students"] if s["id"] == a.pid)
    item = cell["items"][task["items"][0]["key"]]
    assert (item["good"], item["attempts"], item["misses"], item["done"]) == (1, 2, 1, False)
    assert (rep["average"], rep["goal"], cell["pct"], rep["items"][0]["passed"], rep["items"][0]["misses"]) == (None, 2, 0, 0, 1)


def test_returned_check_starts_over(crew):  # noqa: F811
    t, a, _b, g, _ = crew
    w = word()
    give(t, g, [w], kind="check")
    task = mine(a)
    answer(a, task, "мимо")
    r = t.post(f"{T}/tasks/{task['id']}/review", json={"action": "return", "note": "Ещё раз"})
    assert r.status_code == 200, r.text
    assert mine(a)["state"] == "returned" and mine(a)["done_items"] == 0
    assert answer(a, task, w["label"])["counted"] and mine(a)["result"] == 100


def test_newcomer_gets_check_and_old_app_keeps_kind(crew):  # noqa: F811
    t, _a, _b, g, code = crew
    w = word()
    give(t, g, [w], kind="check")
    c = person()
    c.post(f"{T}/join", json={"code": code, "agree": True})
    task = mine(c)
    assert task["kind"] == "check"
    body = {"title": "Новое имя", "items": [w], "goal": 1, "pilot_id": c.pid}
    assert t.put(f"{P}/{task['id']}", json=body).json()["kind"] == "check"
    assert t.post(f"{T}/groups/{g}/assign", json={**body, "kind": "exam"}).status_code == 422
    assert t.post(f"{T}/groups/{g}/assign", json={**body, "kind": "check"}).json()["kind"] == "check"
    with SessionLocal() as db:
        assert db.get(PracticeTask, task["id"]).title == "Новое имя"
