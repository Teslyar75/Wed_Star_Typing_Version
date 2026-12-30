"""Курсы «Отдыха» через API: ответы скрыты, решения засчитываются, Python на сервере не исполняется."""
from __future__ import annotations

import json
import subprocess
import sys
import uuid

import pytest
from fastapi.testclient import TestClient

from app import api_courses
from app.lounge_courses import loader, progress, py_harness
from app.main import app

BASE = "/api/lounge/courses"


@pytest.fixture()
def pilot():
    with TestClient(app) as c:
        r = c.post("/api/pilots/register", json={"callsign": f"crs-{uuid.uuid4().hex[:8]}", "pin": ""})
        assert r.status_code == 200
        yield c


def _code(course):
    return [it for les in loader.lessons(course) for it in les["items"] if it["kind"] == "code"]


def test_list_covers_every_course(pilot):
    rows = pilot.get(BASE).json()
    assert [r["id"] for r in rows] == list(loader.COURSE_IDS)
    assert all(r["lessons"] and r["items"] for r in rows)


@pytest.mark.parametrize("course", loader.COURSE_IDS)
def test_answers_are_not_sent_with_tasks(pilot, course):
    body = pilot.get(f"{BASE}/{course}").json()
    for les in body["lessons"]:
        for it in les["items"]:
            assert not {"solution", "right", "accept", "check", "hint", "explain"} & set(it), it["id"]


@pytest.mark.parametrize("course", [c for c, lang in loader.COURSES if lang not in api_courses.CLIENT])
def test_solutions_pass_and_score_once(pilot, course, monkeypatch):
    from app import limits
    monkeypatch.setattr(limits, "hit", lambda *a, **k: None)
    total = 0
    for it in _code(course):
        res = pilot.post(f"{BASE}/{course}/run", json={"code": it["solution"], "item": it["id"]}).json()
        assert res["ok"], (it["id"], res["error"], res["message"])
        assert res["xp_gained"] == it["xp"]
        total += it["xp"]
    assert res["score"] == total
    again = pilot.post(f"{BASE}/{course}/run", json={"code": it["solution"], "item": it["id"]}).json()
    assert again["ok"] and again["xp_gained"] == 0
    assert pilot.get(f"{BASE}/{course}").json()["score"] == total


def test_quiz_and_short_answer(pilot):
    quiz = next(it for les in loader.lessons("sql") for it in les["items"] if it["kind"] == "quiz")
    wrong = pilot.post(f"{BASE}/sql/answer", json={"item": quiz["id"], "value": (quiz["right"] + 1) % 2}).json()
    assert wrong["ok"] is False and wrong["explain"] == ""
    right = pilot.post(f"{BASE}/sql/answer", json={"item": quiz["id"], "value": quiz["right"]}).json()
    assert right["ok"] and right["explain"] == quiz["explain"] and 0 < right["xp_gained"] < quiz["xp"]
    short = next(it for les in loader.lessons("pytorch") for it in les["items"] if it["kind"] == "answer")
    assert pilot.post(f"{BASE}/pytorch/answer", json={"item": short["id"], "value": short["accept"][0]}).json()["ok"]


def test_python_never_runs_on_the_server(pilot):
    marker = "raise SystemExit('executed on server')"
    it = _code("python")[0]
    assert pilot.post(f"{BASE}/python/run", json={"code": marker, "item": it["id"]}).status_code == 422
    job = pilot.post(f"{BASE}/python/job", json={"code": marker, "item": it["id"]}).json()["job"]
    assert job["code"] == marker and job["mode"] == "check"
    source = (loader.DIR.parent.parent / "api_courses.py").read_text(encoding="utf-8")
    assert "py_harness.run_job" not in source and "exec(" not in source


@pytest.mark.parametrize("course", ["html", "css", "javascript"])
def test_pages_run_only_in_the_browser(pilot, course):
    it = _code(course)[0]
    body = {"code": it["solution"], "item": it["id"]}
    assert pilot.post(f"{BASE}/{course}/run", json=body).status_code == 422
    task = pilot.post(f"{BASE}/{course}/job", json=body).json()
    assert task["rule"] == "" and task["job"]["check"] == it["check"] and task["job"]["lang"] == loader.LANG[course]
    assert pilot.post(f"{BASE}/{course}/result", json={"item": it["id"], "ok": True}).json()["xp_gained"] == it["xp"]
    assert "runWebJob" in pilot.get(f"{BASE}/harness.js").json()["source"]


def test_browser_flow_for_python(pilot):
    """Сервер отдаёт задание, обвязка считает (здесь — отдельным процессом), результат записывается."""
    it = next(i for i in _code("python") if i["check"])
    job = pilot.post(f"{BASE}/python/job", json={"code": it["solution"], "item": it["id"]}).json()
    assert job["rule"] == ""
    p = subprocess.run([sys.executable, "-X", "utf8", py_harness.__file__], input=json.dumps(job["job"]),
                       capture_output=True, text=True, encoding="utf-8", timeout=60)
    assert json.loads(p.stdout.rpartition("@@RESULT@@")[2])["ok"]
    res = pilot.post(f"{BASE}/python/result", json={"item": it["id"], "ok": True}).json()
    assert res["xp_gained"] == it["xp"] and it["id"] in res["done"]
    assert "def run_job" in pilot.get(f"{BASE}/harness.py").json()["source"]


def test_hints_then_solution(pilot):
    it = next(i for i in _code("golang") if len(i["hint"]) == 2)
    url = f"{BASE}/golang/hint"
    assert pilot.post(url, json={"item": it["id"], "level": 1}).json() == {"hints": it["hint"][:1], "total": 2, "solution": ""}
    assert pilot.post(url, json={"item": it["id"], "level": 3}).json()["solution"] == it["solution"]
    res = pilot.post(f"{BASE}/golang/run", json={"code": it["solution"], "item": it["id"]}).json()
    assert res["xp_gained"] == progress.reward(it["xp"], 0, progress.SOLUTION)


def test_draft_and_place_are_kept_per_pilot(pilot):
    it = _code("mongo")[0]
    pilot.put(f"{BASE}/mongo/draft", json={"item": it["id"], "code": "db.crew.find()"})
    pilot.put(f"{BASE}/mongo/place", json={"lesson": "filters"})
    body = pilot.get(f"{BASE}/mongo").json()
    assert body["drafts"] == {it["id"]: "db.crew.find()"} and body["lesson"] == "filters"
    with TestClient(app) as other:
        guest = other.get(f"{BASE}/mongo").json()
        assert guest["drafts"] == {} and guest["saved"] is False


def test_guest_can_study_without_saving():
    with TestClient(app) as c:
        it = _code("sql")[0]
        res = c.post(f"{BASE}/sql/run", json={"code": it["solution"], "item": it["id"]}).json()
        assert res["ok"] and res["saved"] is False
        assert c.get(f"{BASE}/sql").json()["done"] == []


def test_unknown_names_are_404_and_rate_is_limited(pilot):
    assert pilot.get(f"{BASE}/cobol").status_code == 404
    assert pilot.post(f"{BASE}/sql/run", json={"code": "SELECT 1", "item": "nope.1"}).status_code == 404
    codes = [pilot.post(f"{BASE}/sql/run", json={"code": "SELECT 1"}).status_code for _ in range(45)]
    assert codes[0] == 200 and codes[-1] == 429


# --- «Мастерская»: большой проект ---------------------------------------------------------------

def test_project_steps_files_and_comparison(pilot):
    from app.lounge_courses import project
    items = [it for les in loader.lessons("player") for it in les["items"]]
    detail = pilot.get(f"{BASE}/player").json()
    assert detail["lang"] == "project" and len(detail["lessons"]) == 24
    base = f"{BASE}/player"
    mine = next(it for it in items if it.get("paths") == ["src/utils/text.ts"])
    sample = pilot.get(f"{base}/files/{mine['id']}").json()
    assert sample[0]["path"] == "src/utils/text.ts" and "decodeEntities" in sample[0]["text"]
    bad = pilot.post(f"{base}/step", json={"item": mine["id"], "code": sample[0]["text"][:200]}).json()
    assert not bad["ok"] and bad["message"]
    good = pilot.post(f"{base}/step", json={"item": mine["id"], "code": "// моё\n" + sample[0]["text"]}).json()
    assert good["ok"] and good["xp_gained"] > 0 and mine["id"] in good["done"] and not good["due"]
    assert pilot.post(f"{base}/step", json={"item": mine["id"], "code": " "}).status_code == 422
    take = next(it for it in items if it["kind"] == "take" and "assets/*.png" in it["paths"])
    r = pilot.get(f"{base}/files/{take['id']}/zip")
    import io
    import zipfile
    names = zipfile.ZipFile(io.BytesIO(r.content)).namelist()
    assert {"package.json", ".gitignore", "assets/icon.png"} <= set(names)
    assert len(names) == sum(len(project.sources("player", ref)) for ref in take["paths"])
    quiz = next(it for it in items if it["kind"] == "quiz")
    assert pilot.post(f"{base}/step", json={"item": quiz["id"]}).status_code == 422
    assert pilot.post(f"{base}/answer", json={"item": take["id"], "value": 0}).status_code == 422
