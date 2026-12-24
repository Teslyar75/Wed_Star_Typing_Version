"""«Тренажёры»: задания, проверка на сервере, прогресс, журнал и возврат слов в повторение."""

from __future__ import annotations

import json

import pytest

from app import drills
from app.api_english import VocabWord
from app.config import settings
from tests.test_integration import SessionLocal, client, me  # noqa: F401 — общие фикстуры

EN, DE = "/api/languages/en/drills", "/api/languages/de/drills"
needs_desktop = pytest.mark.skipif(not settings.stamina_available(), reason="нужен каталог десктопа")


def _stats(c, url, name, **q):
    rows = c.get(url, params={"level": "A1", **q}).json()["drills"]
    return next(x["stats"] for x in rows if x["name"] == name)


def test_english_has_no_gender(me):  # noqa: F811
    d = me.get(EN).json()
    assert d["level"] == "A1" and [x["name"] for x in d["drills"]] == ["dictation", "shadow", "sounds", "meaning"]
    lesson = me.get(EN, params={"level": "A1", "lesson": 1}).json()
    assert [x["name"] for x in lesson["drills"]] == ["dictation", "shadow"], "звуки от слов урока не зависят"
    assert me.get(f"{EN}/gender", params={"level": "A1"}).status_code == 404
    assert me.get(f"{EN}/dictation", params={"level": "C2"}).status_code == 403
    assert _stats(me, EN, "dictation", lesson=1)["total"] < _stats(me, EN, "dictation")["total"]
    assert me.get(EN, params={"level": "A1", "lesson": 999}).status_code == 404


def test_dictation_is_checked_by_the_server(me):  # noqa: F811
    cards = me.get(f"{EN}/dictation", params={"level": "A1"}).json()["cards"]
    assert len(cards) == 10 and cards[0]["gaps"]
    url, one = f"{EN}/dictation/answer", {"level": "A1", "id": cards[0]["id"]}
    good = me.post(url, json={**one, "text": cards[0]["text"].lower()}).json()
    assert good["score"] == 100 and good["ok"] and good["words"] == []
    two = {"level": "A1", "id": cards[1]["id"]}
    right = [cards[1]["text"][a:b] for a, b in cards[1]["gaps"]]
    assert me.post(url, json={**two, "mode": "gaps", "words": right}).json()["score"] == 100
    bad = me.post(url, json={**two, "text": ""}).json()
    assert not bad["ok"] and bad["missed"]
    s = _stats(me, EN, "dictation")
    assert (s["known"], s["again"], s["started"]) == (1, 1, 2)
    first = me.get(f"{EN}/dictation", params={"level": "A1"}).json()["cards"][0]
    assert first["id"] == two["id"] and first["again"]
    assert me.post(url, json={"level": "A1", "id": "нет"}).status_code == 404
    from app.study_log import StudyEvent

    with SessionLocal() as db:
        rows = db.query(StudyEvent).filter_by(section="dictation").all()
        assert len(rows) >= 3 and all(r.checked for r in rows)


def test_misspelled_word_is_due_today(me):  # noqa: F811
    card = me.get(f"{EN}/dictation", params={"level": "A1"}).json()["cards"][0]
    with SessionLocal() as db:              # при CI=1 словарь сам не досевается: слова предложения кладём руками
        have = {w for (w,) in db.query(VocabWord.word)}
        for w in {x.strip(".,!?").lower() for x in card["text"].split()} - have:
            db.add(VocabWord(word=w, slug=w, translation="", example="", rank=1, meta=""))
        db.commit()
    got = me.post(f"{EN}/dictation/answer", json={"level": "A1", "id": card["id"], "text": "zzz"}).json()
    due = me.get("/api/english/warehouse", params={"bin": "due", "limit": 100})
    names = {w["slug"] or w["word"] for w in due.json()}
    assert set(got["missed"]) & names, (got["missed"], due.text[:200])


def test_guest_reads_but_does_not_save(client):  # noqa: F811
    cards = client.get(f"{EN}/dictation", params={"level": "A1"}).json()["cards"]
    assert client.post(f"{EN}/dictation/answer", json={"level": "A1", "id": cards[0]["id"]}).status_code == 401


@needs_desktop
def test_gender(me):  # noqa: F811
    d = me.get(f"{DE}/gender", params={"level": "A1"}).json()
    assert d["options"] == [["m", "der"], ["f", "die"], ["n", "das"]] and len(d["cards"]) == 20
    card = d["cards"][0]
    assert "option" not in card and "gender" not in card, "ответ не должен приходить вместе с заданием"
    right = drills.gender_of("de", card["id"])
    url = f"{DE}/gender/answer"
    wrong = me.post(url, json={"level": "A1", "id": card["id"], "option": "?"}).json()
    assert not wrong["ok"] and wrong["option"] == right and wrong["full"].endswith(card["word"])
    for known in (0, 1):
        assert _stats(me, DE, "gender")["known"] == 0
        assert me.post(url, json={"level": "A1", "id": card["id"], "option": right}).json()["ok"], known
    assert _stats(me, DE, "gender") | {"total": 0} == {"total": 0, "known": 1, "again": 0, "started": 1}


@needs_desktop
def test_misspelled_german_word_is_due_today(me):  # noqa: F811
    card = me.get(f"{DE}/dictation", params={"level": "A1"}).json()["cards"][0]
    got = me.post(f"{DE}/dictation/answer", json={"level": "A1", "id": card["id"], "text": ""}).json()
    from app.language_progress import load_progress
    from app.pilots import Pilot

    with SessionLocal() as db:
        pid = db.query(Pilot.id).filter_by(callsign="Ada").scalar()
        cards = load_progress(db, pid, "de").data["cards"]
    assert got["missed"] and all(cards[s]["due_date"] for s in got["missed"])


@needs_desktop
def test_desktop_has_the_same_files():
    from pathlib import Path

    for name in ("drills.py", "contrasts.json", "genders.json"):
        theirs = Path(settings.repo_root()) / "stamina" / "languages" / name
        if not theirs.exists():
            pytest.skip("десктоп без тренажёров")
        ours = Path(drills.__file__).with_name(name)
        assert theirs.read_bytes().replace(b"\r\n", b"\n") == ours.read_bytes().replace(b"\r\n", b"\n"), name
    assert json.loads(ours.read_text(encoding="utf-8"))["sources"]


@pytest.mark.parametrize("name", ["sounds", "meaning"])
def test_choice_hides_the_answer_and_learns_from_the_second_time(me, name):  # noqa: F811
    from app import drills

    card = me.get(f"{EN}/{name}", params={"level": "A1"}).json()["cards"][0]
    assert len(card["options"]) == 2 and not {"right", "why", "mate"} & set(card)
    right = next(c for c in drills.pick("en", "A1", name, []) if c["id"] == card["id"])["right"]
    url, one = f"{EN}/{name}/answer", {"level": "A1", "id": card["id"]}
    bad = me.post(url, json={**one, "option": str(1 - right)}).json()
    assert bad["ok"] is False and bad["right"] == right
    stats = []
    for _ in range(2):
        assert me.post(url, json={**one, "option": str(right)}).json()["ok"]
        stats.append(next(d["stats"]["known"] for d in me.get(EN).json()["drills"] if d["name"] == name))
    assert stats == [0, 1]


def test_shadowing_is_scored_here_but_marked_as_heard_by_the_device(me):  # noqa: F811
    from sqlalchemy import select

    from app.study_log import StudyEvent

    card = me.get(f"{EN}/shadow", params={"level": "A1"}).json()["cards"][0]
    url, one = f"{EN}/shadow/answer", {"level": "A1", "id": card["id"]}
    assert me.post(url, json=one).json()["score"] == 0
    got = me.post(url, json={**one, "said": ["zzz", card["text"].lower()]}).json()
    assert got["ok"] and got["score"] == 100 and "missed" not in got
    with SessionLocal() as db:
        rows = db.scalars(select(StudyEvent).where(StudyEvent.section == "shadow")).all()
        assert rows and not any(r.checked for r in rows)
