"""Аккаунты: вход по нику, сводка успехов и возврат прогресса после переустановки.

Главный тест здесь — `test_progress_survives_reinstall`. Он проверяет ровно то,
ради чего сделаны аккаунты: человек теряет машину, входит ником и паролем на
чистом клиенте и получает свой прогресс обратно.
"""

from __future__ import annotations

import os
import uuid

os.environ.setdefault("ALLOW_DEV_SECRET", "1")

import pytest
from fastapi.testclient import TestClient

from app.main import app


@pytest.fixture()
def client():
    """Один живой клиент приложения.

    Базу не подменяем на лету: движок создан при импорте, и перезагрузка модулей
    ломает связку. Тесты пишут в ту же базу, что и приложение, но каждый берёт
    **свой уникальный ник**, поэтому прогоны не мешают друг другу.
    """
    with TestClient(app) as c:
        yield c


def _nick(prefix="orwell"):
    return "%s-%s" % (prefix, uuid.uuid4().hex[:6])


def _register(c, nick=None, pw="lodka12345"):
    nick = nick or _nick()
    r = c.post("/api/v1/auth/register", json={"nickname": nick, "password": pw})
    assert r.status_code == 200, r.text
    return r.json()


def _set_xp(pid: int, xp: int) -> None:
    from app.db import SessionLocal
    from app.pilots import Pilot

    db = SessionLocal()
    try:
        p = db.get(Pilot, pid)
        p.xp = xp
        db.commit()
    finally:
        db.close()


def _add_run(pid: int, cpm: float) -> None:
    from app.db import SessionLocal
    from app.sessions import TypingSession

    db = SessionLocal()
    try:
        db.add(TypingSession(pilot_id=pid, chars=400, typed=400, errors=1,
                             elapsed=90.0, cpm=cpm, acc=97.0))
        db.commit()
    finally:
        db.close()


def test_register_returns_identity_and_summary(client):
    d = _register(client)
    assert d["token"] and d["sid"]
    s = d["summary"]
    assert s["account"]["nickname"]
    assert s["pilot"]["callsign"]
    assert s["summary"]["rank_name"]
    assert "rating_place" in s["summary"]


def test_nick_is_case_insensitive(client):
    nick = _nick("Case")
    _register(client, nick, "lodka12345")
    r = client.post("/api/v1/auth/login", json={"nickname": nick.upper(), "password": "lodka12345"})
    assert r.status_code == 200, r.text


def test_errors_are_clear_codes(client):
    r = client.post("/api/v1/auth/register", json={"nickname": "a", "password": "lodka12345"})
    assert r.status_code == 400 and r.json()["detail"]["code"] == "nick_short"

    r = client.post("/api/v1/auth/register", json={"nickname": _nick("pw"), "password": "123"})
    assert r.json()["detail"]["code"] == "password_short"

    nick = _nick("taken")
    _register(client, nick)
    r = client.post("/api/v1/auth/register", json={"nickname": nick, "password": "lodka12345"})
    assert r.status_code == 409 and r.json()["detail"]["code"] == "nick_taken"

    r = client.post("/api/v1/auth/login", json={"nickname": nick, "password": "wrong"})
    assert r.status_code == 401 and r.json()["detail"]["code"] == "bad_credentials"

    r = client.post("/api/v1/auth/login", json={"nickname": _nick("ghost"), "password": "lodka12345"})
    assert r.status_code == 401 and r.json()["detail"]["code"] == "bad_credentials"


def test_me_summary_requires_login(client):
    r = client.get("/api/v1/me/summary")
    assert r.status_code == 401
    assert r.json()["detail"]["code"] == "login_required"
    d = _register(client)
    r = client.get("/api/v1/me/summary")
    assert r.status_code == 200
    assert r.json()["account"]["nickname"] == d["summary"]["account"]["nickname"]


def test_summary_counts_real_progress(client):
    """XP и рекорд берутся из таблиц прогресса, а не из головы клиента."""
    d = _register(client)
    pid = d["summary"]["pilot"]["id"]
    _set_xp(pid, 3200)
    _add_run(pid, 280.0)

    s = client.get("/api/v1/me/summary").json()["summary"]
    assert s["xp"] == 3200
    assert s["rank_name"] != "Кадет"
    assert s["best_cpm"] == 280


def test_progress_survives_reinstall(client):
    """ГЛАВНЫЙ СЦЕНАРИЙ: переустановка клиента не отнимает прогресс.

    1. Человек регистрируется и наигрывает прогресс.
    2. Машина пропала: локальных файлов нет, cookie нет, сессии нет.
    3. Он входит тем же ником и паролем «с чистого листа».
    4. XP, звание, рекорд — те же.
    """
    nick = _nick("survivor")
    d = _register(client, nick, "moyparol2026")
    pid = d["summary"]["pilot"]["id"]
    _set_xp(pid, 15000)
    for cpm in (180.0, 240.0, 210.0):
        _add_run(pid, cpm)
    before = client.get("/api/v1/me/summary").json()["summary"]

    # --- имитация переустановки: новый клиент без cookie и без локальных файлов
    fresh = TestClient(app)
    r = fresh.post("/api/v1/auth/login", json={"nickname": nick, "password": "moyparol2026"})
    assert r.status_code == 200, r.text
    after = r.json()["summary"]["summary"]

    assert after["xp"] == before["xp"] == 15000
    assert after["rank_name"] == before["rank_name"]
    assert after["best_cpm"] == before["best_cpm"] == 240
    assert after["rating_place"] == before["rating_place"]


def test_sessions_can_be_revoked_one_by_one(client):
    nick = _nick("devices")
    _register(client, nick, "lodka12345")
    r = TestClient(app).post("/api/v1/auth/login",
                             json={"nickname": nick, "password": "lodka12345", "client": "desktop"})
    sid = r.json()["sid"]

    assert len(client.get("/api/v1/auth/sessions").json()["sessions"]) >= 1
    assert client.post("/api/v1/auth/sessions/%s/revoke" % sid).status_code == 200
    left = [s["sid"] for s in client.get("/api/v1/auth/sessions").json()["sessions"]]
    assert sid not in left


def test_link_code_is_one_short_string(client):
    """Код переноса старого профиля: короткий, чтобы продиктовать."""
    _register(client)
    r = client.post("/api/v1/auth/link-code", json={"purpose": "link"})
    assert r.status_code == 200
    assert 6 <= len(r.json()["code"]) <= 12
    assert r.json()["expires_minutes"] == 30


def test_leaderboard_lists_by_xp(client):
    marks = []
    for xp in (100, 900, 500):
        d = _register(client, _nick("lb"))
        pid = d["summary"]["pilot"]["id"]
        _set_xp(pid, xp)
        assert d["summary"]["pilot"]["callsign"] not in {
            x["callsign"] for x in client.get("/api/v1/leaderboard?limit=200").json()["leaders"]}
        assert client.put("/api/achievements/rating", json={"on": True}).json() == {"in_rating": True}
        marks.append((xp, d["summary"]["pilot"]["callsign"]))
    r = client.get("/api/v1/leaderboard?limit=200")
    assert r.status_code == 200
    leaders = r.json()["leaders"]
    xs = [l["xp"] for l in leaders]
    assert xs == sorted(xs, reverse=True)
    # наши три пилота присутствуют и стоят по убыванию
    mine = [l["xp"] for l in leaders if l["callsign"] in {c for _x, c in marks}]
    assert mine == [900, 500, 100]


def test_summary_counts_words_and_days_without_raw_sql(client):  # noqa: F811
    """Сырой SQL здесь работал только в SQLite: на PostgreSQL регистрация падала."""
    import inspect

    from app import accounts

    src = inspect.getsource(accounts._known_words) + inspect.getsource(accounts._streak_days)
    assert "text(" not in src and "except" not in src


def test_head_count_is_public_and_has_no_names(client):
    """Счётчик окна входа: два числа без входа; вышедший и удалённый не считаются."""
    from datetime import datetime, timedelta, timezone

    from app.accounts_models import Account, AccountSession
    from app.db import SessionLocal

    def count():
        with TestClient(app) as guest:               # без cookie
            r = guest.get("/api/v1/accounts/count")
        assert r.status_code == 200, r.text
        assert set(r.json()) == {"accounts", "online"}
        return r.json()["accounts"], r.json()["online"]

    total, online = count()
    nick = _nick("count")
    _register(client, nick)
    assert count() == (total + 1, online + 1)
    client.post("/api/v1/auth/login", json={"nickname": nick, "password": "lodka12345"})
    assert count() == (total + 1, online + 1)        # второе устройство - тот же человек

    db = SessionLocal()
    try:
        acc = db.query(Account).filter(Account.nickname == nick).one()
        old = datetime.now(timezone.utc).replace(tzinfo=None) - timedelta(minutes=6)
        db.query(AccountSession).filter(AccountSession.account_id == acc.id).update({"last_seen_at": old})
        db.commit()
        assert count() == (total + 1, online)        # давно не видели - не в сети
        assert client.get("/api/v1/me/summary").status_code == 200
        assert count() == (total + 1, online + 1)    # любое обращение снова отмечает
        acc.deleted_at = old
        db.commit()
        assert count() == (total, online)
    finally:
        db.close()


@pytest.mark.parametrize("public,least", [(False, 4), (True, 8)])
def test_password_length_depends_on_the_server(client, monkeypatch, public, least):
    from app.config import settings
    monkeypatch.setattr(type(settings), "is_public", lambda _s: public)
    assert client.get("/api/v1/auth/info").json()["password_min"] == least
    for size, status in ((least - 1, 400), (least, 200)):
        r = client.post("/api/v1/auth/register", json={
            "nickname": f"len-{least}", "password": "x" * size, "consent": "self"})
        assert r.status_code == status, r.text
        assert status == 200 or r.json()["detail"]["code"] == "password_short"
