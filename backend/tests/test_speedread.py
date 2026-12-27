import uuid

from fastapi.testclient import TestClient

from app.main import app

client = TestClient(app)


def test_speedread_save_and_list() -> None:
    cs = f"Sr{uuid.uuid4().hex[:6]}"
    reg = client.post("/api/pilots/register", json={"callsign": cs, "pin": "3333"})
    assert reg.status_code == 200
    client.cookies.set("st_token", reg.cookies["st_token"])
    r = client.post(
        "/api/speedread/results",
        json={"mode": "rsvp", "wpm": 320, "words": 12, "elapsed": 2.2, "score": 320},
    )
    assert r.status_code == 200
    body = r.json()
    assert body["mode"] == "rsvp"
    listed = client.get("/api/speedread/results").json()
    assert any(x["id"] == body["id"] for x in listed)


def _login() -> None:
    client.cookies.clear()
    reg = client.post("/api/pilots/register", json={"callsign": f"Sr{uuid.uuid4().hex[:6]}", "pin": "3333"})
    client.cookies.set("st_token", reg.cookies["st_token"])


def test_drills_catalog_and_tasks() -> None:
    client.cookies.clear()
    cat = client.get("/api/speedread/drills").json()
    assert len(cat["drills"]) == 12 and cat["today"] == ["E-WPM", "E-TAC", "E-SKM"]
    for d in cat["drills"]:
        r = client.get(f"/api/speedread/drills/{d['code']}", params={"lang": "de"})
        assert r.status_code == (404 if d["kind"] == "grid" else 200)
    assert client.get("/api/speedread/drills/XXX").status_code == 404
    r = client.post("/api/speedread/drills/E-LEX/finish", json={"right": 28, "total": 30, "secs": 40}).json()
    assert r["saved"] is False and r["stars"] == 2


def test_drill_result_is_saved_and_compared() -> None:
    _login()
    url = "/api/speedread/drills/E-FND/finish"
    first = client.post(url, json={"found": 8, "errors": 0, "secs": 80}).json()
    assert first["result"] == 10 and first["best"] is None and not first["record"]
    better = client.post(url, json={"found": 8, "errors": 0, "secs": 40}).json()
    assert better["record"] and better["best"] == 10
    cat = client.get("/api/speedread/drills").json()
    assert next(d for d in cat["drills"] if d["code"] == "E-FND")["best"] == 5
    assert "E-FND" not in cat["today"]
    assert client.post(url.replace("FND", "WPM"), json={"words": 180, "secs": 5}).status_code == 422
    assert client.post(url.replace("FND", "TAC"), json={"level": 15}).status_code == 422


def test_drill_uses_the_pilots_book() -> None:
    from app.drill_core import TEXTS

    _login()
    body = "\n\n".join(TEXTS["en"].replace("keeper", w) for w in ("sailor", "doctor", "farmer"))
    doc = client.post("/api/texts", json={"title": "Lighthouse", "content": body, "lang": "en"})
    assert doc.status_code == 200, doc.text
    tid = doc.json()["id"]
    task = client.get("/api/speedread/drills/E-WPM", params={"text_id": tid}).json()
    assert task["own"] and task["words"] >= 180 and len(task["quiz"]) >= 4
    _login()                                                       # чужая книга — запасной рассказ
    assert not client.get("/api/speedread/drills/E-WPM", params={"text_id": tid}).json()["own"]
