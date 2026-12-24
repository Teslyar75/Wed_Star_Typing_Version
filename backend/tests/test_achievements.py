"""Достижения на сервере: решение по общим данным, обмен с приложением, рейтинг, свои данные."""
from __future__ import annotations

import filecmp
import json
from datetime import date, datetime, timedelta, timezone
from pathlib import Path

import pytest
from sqlalchemy import select

from app import achievements as rules
from app import study_log
from app.accounts_models import PilotAchievement
from app.config import settings
from app.db import Base
from app.pilots import Pilot
from app.sessions import TypingSession
from tests.test_integration import SessionLocal, client, me  # noqa: F401 — общие фикстуры

URL = "/api/achievements"


def _items(c) -> dict[str, dict]:
    return {x["key"]: x for x in c.get(URL).json()["items"]}


def _pid() -> int:
    with SessionLocal() as db:
        return db.scalar(select(Pilot.id).where(Pilot.callsign == "Ada"))


def _study(rows) -> None:
    pid = _pid()                # до сессии: база в памяти на одном соединении, вторая сессия откатила бы первую
    with SessionLocal() as db:
        for i, (days_ago, kw) in enumerate(rows):
            at = datetime.now(timezone.utc) - timedelta(days=days_ago, seconds=-i)
            study_log.add(db, pid, at=at, day=(date.today() - timedelta(days=days_ago)).isoformat(),
                          event_id=f"t:{days_ago}:{i}:{id(rows)}", **kw)
        db.commit()


@pytest.mark.skipif(not settings.stamina_available(), reason="нужен каталог десктопа")
def test_rules_are_the_same_file_as_on_the_desktop():
    assert filecmp.cmp(rules.__file__, Path(settings.stamina_repo_root) / "stamina" / "achievements.py", shallow=False)


def test_old_progress_counts_but_is_not_announced(me):  # noqa: F811
    pid = _pid()
    with SessionLocal() as db:
        db.add(TypingSession(pilot_id=pid, chars=200, cpm=305, acc=98.2, elapsed=40,
                             created_at=datetime(2026, 3, 5, 12, tzinfo=timezone.utc)))
        db.get(Pilot, pid).xp = 300
        db.commit()
    assert me.post(f"{URL}/check").json() == {"new": []}
    got = _items(me)
    assert got["cpm_300"]["day"] == got["clean_300"]["day"] == "2026-03-05"
    assert got["rank_300"]["earned"] and got["rank_300"]["day"] == ""
    assert not got["rank_700"]["earned"] and got["rank_700"]["value"] == 300
    assert not any(x["lang"] for x in got.values()), "языками ещё не занимались"
    assert {x["lang"] for x in me.get(f"{URL}?lang=it").json()["items"]} == {"", "it"}


def test_new_one_is_announced_once_and_stays(me):  # noqa: F811
    me.post(f"{URL}/check")
    _study([(0, dict(section="gender", lang="de", ref=f"w{i}", ok=True, score=100)) for i in range(10)])
    new = [x["key"] for x in me.post(f"{URL}/check").json()["new"]]
    assert new == ["de:first_step", "de:perfect_session"]
    assert me.post(f"{URL}/check").json() == {"new": []}
    got = _items(me)
    assert got["de:gender_100"]["value"] == 10 and got["de:perfect_session"]["day"] == date.today().isoformat()
    with SessionLocal() as db:
        db.query(study_log.StudyEvent).delete()
        db.commit()
    assert _items(me)["de:perfect_session"]["earned"]


def test_desktop_and_site_share_one_list(me):  # noqa: F811
    _study([(9, dict(section="review", lang="fr", ref="x", ok=True))])
    sent = [{"key": "book_50", "day": "2025-11-02", "value": 63}, {"key": "fr:first_step", "day": "2025-10-01", "value": 1},
            {"key": "cpm_300", "day": "2025-10-01", "value": 299}, {"key": "schulte_35", "day": "2999-01-01", "value": 30},
            {"key": "en:gender_100", "value": 100}, {"key": "нет", "value": 1}]
    back = {x["key"]: x for x in me.post(URL, json={"items": sent}).json()["items"]}
    assert set(back) == {"book_50", "fr:first_step", "schulte_35"}
    assert back["book_50"] == {"key": "book_50", "day": "2025-11-02", "value": 63, "source": "device"}
    assert back["fr:first_step"]["day"] == "2025-10-01" and back["fr:first_step"]["source"] == "server"
    assert back["schulte_35"]["day"] == ""
    assert me.post(URL, json={"items": sent}).json()["items"] == list(back.values()), "повтор ничего не меняет"
    assert me.post(f"{URL}/check").json() == {"new": []}, "о своём приложение уже сказало"


def test_server_confirms_what_a_device_reported(me):  # noqa: F811
    me.post(URL, json={"items": [{"key": "cpm_200", "day": "2026-01-01", "value": 220}]})
    pid = _pid()
    with SessionLocal() as db:
        db.add(TypingSession(pilot_id=pid, chars=200, cpm=205, acc=90, elapsed=40))
        db.commit()
    got = _items(me)["cpm_200"]
    assert (got["source"], got["day"], got["value"]) == ("server", "2026-01-01", 220)


def test_guest_of_the_site_gets_nothing(client):  # noqa: F811
    assert client.get(URL).status_code == 401 and client.post(f"{URL}/check").status_code == 401


def test_english_log_shows_real_dates(me):  # noqa: F811
    _study([(3, dict(section="review", lang="en", ref="cat", ok=True))])
    badges = {b["id"]: b for b in me.get("/api/english/journal").json()["badges"]}
    assert badges["first_step"]["date"] == (date.today() - timedelta(days=3)).isoformat()
    assert not badges["known_1000"]["ok"] and "gender_100" not in badges


def test_my_data_has_everything_but_secrets(me):  # noqa: F811
    _study([(0, dict(section="review", lang="de", ref="haus", ok=True))])
    r = me.get(f"{URL}/data")
    assert "attachment" in r.headers["content-disposition"]
    d = json.loads(r.text)
    assert d["pilot"]["callsign"] == "Ada" and len(d["study_events"]) == 1
    assert "pin_hash" not in r.text and "apekey" not in r.text


def test_erasing_a_pilot_leaves_nothing_behind(me):  # noqa: F811
    from app.models import TextDoc

    pid = _pid()
    _study([(0, dict(section="review", lang="de", ref="haus", ok=True))])
    me.post(f"{URL}/check")
    with SessionLocal() as db:
        from app.api_comm import CommMessage
        from app.api_library import PilotText

        other = Pilot(callsign="Bob")
        mine, shared = TextDoc(title="личный"), TextDoc(title="общий")
        db.add_all([other, mine, shared, CommMessage(author_id=pid, text="привет")])
        db.flush()
        db.add_all([PilotText(pilot_id=pid, text_id=mine.id), PilotText(pilot_id=pid, text_id=shared.id),
                    PilotText(pilot_id=other.id, text_id=shared.id)])
        study_log.add(db, other.id, section="review", lang="de", ref="haus", ok=True)
        db.commit()
    assert me.delete(f"/api/pilots/{pid}").status_code == 200
    with SessionLocal() as db:
        for t in Base.metadata.tables.values():
            if "pilot_id" in t.c:
                assert db.execute(select(t).where(t.c.pilot_id == pid)).first() is None, t.name
        assert [t.title for t in db.query(TextDoc)] == ["общий"]
        assert db.query(CommMessage).count() == 0
        assert db.query(study_log.StudyEvent).count() == 1 and db.query(PilotAchievement).count() == 0
