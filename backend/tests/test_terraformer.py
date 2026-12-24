import uuid

from fastapi.testclient import TestClient

from app.db import init_db
from app.main import app

init_db()

BP = {"kind": "terraformer_trainer", "version": 7, "w": 64, "h": 40}


def _pilot() -> TestClient:
    c = TestClient(app)
    r = c.post("/api/pilots/register", json={"callsign": f"TF-{uuid.uuid4().hex[:6]}", "pin": "4321"})
    c.cookies.set("st_token", r.cookies["st_token"])
    return c


def test_guest_gets_levels_but_cannot_save() -> None:
    c = TestClient(app)
    d = c.get("/api/terraformer").json()
    assert d["pilot"] is None and d["blueprint"] is None
    assert len(d["cefr"]) == 8 and set(d["freq"]) == {"s1000", "s3000", "s10k", "s20k"}
    assert c.put("/api/terraformer/blueprint", json={"blueprint": BP}).status_code == 401


def test_blueprint_is_personal_and_never_overwritten_by_a_stale_tab() -> None:
    a, b = _pilot(), _pilot()
    assert a.put("/api/terraformer/blueprint", json={"blueprint": BP, "rev": 0}).json() == {"rev": 1}
    assert a.put("/api/terraformer/blueprint", json={"blueprint": BP | {"w": 1}, "rev": 0}).status_code == 409
    got = a.get("/api/terraformer").json()
    assert (got["rev"], got["blueprint"]) == (1, BP)
    assert b.get("/api/terraformer").json()["blueprint"] is None
    assert a.put("/api/terraformer/blueprint", json={"blueprint": {"kind": "x"}, "rev": 1}).status_code == 422


def test_restart_keeps_old_sites_in_the_archive() -> None:
    from app.api_terraformer import ARCHIVE_KEEP, TerraformerArchive
    from app.db import SessionLocal

    c = _pilot()
    for i in range(ARCHIVE_KEEP + 3):
        body = {"blueprint": BP | {"w": 64 + i}, "rev": i, "archive": True}
        assert c.put("/api/terraformer/blueprint", json=body).status_code == 200
    pid = c.get("/api/terraformer").json()["pilot"]
    with SessionLocal() as db:
        assert db.query(TerraformerArchive).filter_by(pilot_id=pid).count() == ARCHIVE_KEEP


def test_robot_choice_per_line() -> None:
    c = _pilot()
    assert c.put("/api/terraformer/choice", json={"robot": "a1"}).json() == {"cefr": "a1", "freq": ""}
    assert c.put("/api/terraformer/choice", json={"robot": "s1000"}).json() == {"cefr": "a1", "freq": "s1000"}
    assert c.put("/api/terraformer/choice", json={"robot": "zz"}).status_code == 404
