import datetime as dt
import json
import time

from fastapi.testclient import TestClient

from app import api_monkeytype, api_portal, portal
from app.db import SessionLocal
from app.main import app

client = TestClient(app)
TODAY = dt.date(2026, 10, 23)


def _profile(**kw):
    last = int(dt.datetime(2026, 10, 23, tzinfo=dt.timezone.utc).timestamp() * 1000)
    d = {"name": "Teslyar75", "xp": 1000,
         "typingStats": {"completedTests": 100, "startedTests": 120, "timeTyping": 7200},
         "personalBests": {"time": {"15": [{"wpm": 90.4, "acc": 97, "language": "english"}],
                                    "30": [{"wpm": 80, "acc": 96}]},
                           "words": {"10": [{"wpm": 100, "acc": 100}]}},
         "streak": 3, "maxStreak": 10, "testActivity": {"testsByDays": [5, 0, 7], "lastDay": last}}
    d.update(kw)
    return d


def test_summarize_and_merge_priority():
    mt = portal.summarize_mt(_profile())
    assert mt["tests"] == 100 and mt["hours"] == 2.0
    assert dict(mt["activity"])["2026-10-23"] == 7
    ts = dt.datetime(2026, 10, 23, 12, tzinfo=dt.timezone.utc).timestamp()
    ours = portal.summarize_ours([{"ts": ts, "mode": "time", "mode2": 15, "wpm": 70, "acc": 95, "time": 15}],
                                 1, today=TODAY)
    m = portal.merge(ours, mt, today=TODAY)
    pbs = {(p["mode"], p["mode2"]): p for p in m["pbs"]}
    assert pbs[("time", "15")]["wpm"] == 70 and pbs[("time", "15")]["src"] == "ST"   # наш приоритетнее
    assert pbs[("time", "30")]["src"] == "MT"
    assert pbs[("words", "50")]["src"] == ""
    act = dict(m["activity"])
    assert act["2026-10-23"] == 1 and m["both"]["2026-10-23"] == [1, 7]
    assert act["2026-10-21"] == 5
    assert m["tests"] == 101
    assert m["streak"] == 1  # 22-го нет тестов


def test_kogasa_level():
    assert portal.level(0) == 1
    assert portal.level_progress(100)[0] == 2


def test_api_results_and_sync(monkeypatch):
    calls = []

    def fake(url, headers):
        calls.append(url)
        return 200, {"data": _profile()}

    monkeypatch.setattr(api_portal, "FETCH", fake)
    r = client.post("/api/pilots/register", json={"callsign": f"Zen{int(time.time()*1000)%10**8}", "pin": "1234"})
    client.cookies.set("st_token", r.cookies["st_token"])
    s = client.post("/api/portal/mt-sync").json()
    assert s["sync"]["status"] == "no_username"
    client.put("/api/portal/mt-user", json={"username": "Teslyar75"})
    s = client.post("/api/portal/mt-sync").json()
    assert s["sync"]["status"] == "ok" and s["mt"]["tests"] == 100
    assert calls and calls[0].endswith("/users/Teslyar75/profile")
    s = client.post("/api/portal/mt-sync").json()
    assert s["sync"]["status"] == "cached" and len(calls) == 1
    s = client.post("/api/portal/mt-sync?force=true").json()
    assert s["sync"]["status"] == "ok" and len(calls) == 2  # ручной ↻ обходит 5 минут
    s = client.post("/api/portal/results", json={"mode": "words", "mode2": 10, "wpm": 120, "acc": 98,
                                                 "time": 5, "raw": 125, "consistency": 80}).json()
    p = {(x["mode"], x["mode2"]): x for x in s["merged"]["pbs"]}
    assert p[("words", "10")]["wpm"] == 120 and p[("words", "10")]["src"] == "ST"
    assert s["merged"]["tests"] == 101


def test_rate_limit_backoff(monkeypatch):
    monkeypatch.setattr(api_portal, "FETCH", lambda u, h: (429, {}))
    r = client.post("/api/pilots/register", json={"callsign": f"Zl{int(time.time()*1000)%10**8}", "pin": "1234"})
    client.cookies.set("st_token", r.cookies["st_token"])
    client.put("/api/portal/mt-user", json={"username": "x"})
    s = client.post("/api/portal/mt-sync").json()
    assert s["sync"]["error"] == "rate_limit"
    s = client.post("/api/portal/mt-sync").json()
    assert s["sync"]["status"] == "backoff"
    s = client.post("/api/portal/mt-sync?force=true").json()
    assert s["sync"]["status"] == "backoff" and s["sync"]["retry_at"] > time.time()  # 429 не обходится


def _pilot(name):
    c = TestClient(app)
    r = c.post("/api/pilots/register", json={"callsign": f"{name}{int(time.time() * 1000) % 10**8}", "pin": "1234"})
    c.cookies.set("st_token", r.cookies["st_token"])
    return c


def test_journal_panel_fills_the_table(monkeypatch):
    """Ник и ↻ в «Бортжурнале» — та же активность в таблице под ними и на мостике."""
    monkeypatch.setattr(api_monkeytype.mt, "_default_fetch", lambda url, headers: (200, {"data": _profile()}))
    c = _pilot("Jr")
    assert c.post("/api/portal/creds", json={"username": " Zen ", "apekey": None}).json()["username"] == "Zen"
    p = c.post("/api/portal/sync?force=true").json()
    s = c.get("/api/portal/stats").json()
    assert p["status"] == "ok" and s["mt_username"] == "Zen" and s["fetched_at"] == p["fetched_at"]
    assert s["mt"]["tests"] == 100 and sum(n for _d, n in s["mt"]["activity"]) == 12
    assert c.post("/api/portal/sync").json()["status"] == "fresh"
    assert c.post("/api/portal/mt-sync").json()["sync"]["status"] == "cached"

    c.put("/api/portal/mt-user", json={"username": "Other"})        # сменили в таблице — панель знает
    p = c.get("/api/portal").json()
    assert p["username"] == "Other" and not p["fetched_at"]
    c.post("/api/portal/creds", json={"username": ""})              # стёрли — таблица пуста
    s = c.get("/api/portal/stats").json()
    assert s["mt_username"] == "" and s["mt"] is None


def test_saved_name_and_profile_are_picked_up():
    """База до исправления: ник и профиль лежат только у панели — таблица находит их сама."""
    c = _pilot("Old")
    c.post("/api/portal/creds", json={"username": "Zen"})
    pid = c.get("/api/pilots/me").json()["id"]
    with SessionLocal() as db:
        row = db.query(api_monkeytype.PilotPortal).filter_by(pilot_id=pid).one()
        row.mt_cache = json.dumps({"fetched_at": 5.0, "username": "Zen", "profile": _profile(), "summary": {"username": "Zen"}})
        db.query(api_portal.PortalState).filter_by(pilot_id=pid).delete()
        db.commit()
    s = c.get("/api/portal/stats").json()
    assert s["mt_username"] == "Zen" and s["fetched_at"] == 5.0 and s["mt"]["tests"] == 100
