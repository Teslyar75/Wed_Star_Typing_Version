"""Вход и доступ: чужой профиль, чужие ученики, отзыв входа, почта, правила открытого сервера."""

from __future__ import annotations

import re

import pytest
from fastapi.testclient import TestClient

from app import accounts, config, mailer
from app.accounts_models import Account, AccountLinkCode
from app.config import settings
from app.main import app
from app.pilots import Pilot
from tests.test_integration import SessionLocal, client, me  # noqa: F401

PW = "lodka12345"
A = "/api/v1/auth/"


@pytest.fixture
def public(monkeypatch):
    monkeypatch.setattr(settings, "public_server", "1")


@pytest.fixture
def post(monkeypatch):
    box: list[tuple[str, str]] = []
    monkeypatch.setattr(settings, "smtp_host", "smtp.test")
    monkeypatch.setattr(settings, "smtp_from", "ship@test")
    monkeypatch.setattr(mailer, "send", lambda to, _subject, text: box.append((to, text)) or True)
    return box


def other() -> TestClient:
    return TestClient(app)


def code_of(r) -> str:
    return r.json()["detail"]["code"]


def reg(c, nick="Bob", **more):
    return c.post(A + "register", json={"nickname": nick, "password": PW, "consent": "self", **more})


def sign(c, nick="Bob", password=PW):
    return c.post(A + "login", json={"nickname": nick, "password": password})


def bearer(token: str) -> dict:
    return {"Authorization": f"Bearer {token}"}


def teacher(c, name="Teach") -> int:
    assert c.post("/api/pilots/register", json={"callsign": name, "pin": "secret99"}).status_code == 200
    with SessionLocal() as db:
        p = db.query(Pilot).filter_by(callsign=name).one()
        p.is_teacher = True
        db.commit()
        return p.id


# ------------------------------------------------------------ чужой профиль
def test_registering_a_taken_callsign_does_not_give_the_pilot_away(me):
    r = reg(other(), "ada")
    assert r.status_code == 409 and code_of(r) == "pin_needed"
    assert code_of(reg(other(), "ada", pin="0000")) == "bad_pin"
    r = reg(other(), "ada", pin="1234")
    assert r.status_code == 200 and r.json()["summary"]["pilot"]["callsign"] == "Ada"
    assert code_of(reg(other(), "Ada", pin="1234")) == "nick_taken"


def test_current_pilot_is_kept_in_the_new_account(client):
    me = client.post("/api/pilots/register", json={"callsign": "Орёл", "pin": "1234"}).json()
    r = reg(client, "orel7", keep_current=True)
    assert r.json()["summary"]["pilot"]["id"] == me["id"]
    # С чистой машины по нику возвращается тот же пилот.
    assert sign(other(), "OREL7").json()["summary"]["pilot"]["callsign"] == "Орёл"


def test_account_without_pilot_never_takes_a_stranger(client):
    reg(client)
    with SessionLocal() as db:
        db.query(accounts.AccountPilot).delete()
        db.query(Pilot).filter_by(callsign="Bob").update({"callsign": "BOB", "xp": 900})
        db.commit()
    s = sign(other()).json()["summary"]
    assert s["pilot"]["callsign"] == "Bob 2" and s["summary"]["xp"] == 0


def test_developer_rights_are_not_taken_by_name_in_the_internet(client, public, monkeypatch):
    r = client.post("/api/pilots/register", json={"callsign": "George Orwell", "pin": "secret99"})
    assert r.status_code == 200 and not r.json()["is_developer"] and not r.json()["is_teacher"]
    monkeypatch.setattr(settings, "dev_pilots", str(r.json()["id"]))
    assert client.get("/api/pilots/me").json()["is_developer"]


# ------------------------------------------------------------ сессии
def test_revoked_session_really_stops_working(client):
    a = reg(client).json()
    b = sign(other()).json()
    h = other()
    assert h.get("/api/pilots/me", headers=bearer(b["token"])).json()["callsign"] == "Bob"
    assert client.post(f"{A}sessions/{b['sid']}/revoke").status_code == 200
    assert h.get("/api/pilots/me", headers=bearer(b["token"])).json() is None
    assert h.get("/api/pilots/me", headers=bearer(a["token"])).json()["callsign"] == "Bob"


def test_logout_ends_only_this_device(client):
    a = reg(client).json()
    b = sign(other()).json()
    client.post("/api/pilots/logout")
    h = other()
    assert h.get("/api/pilots/me", headers=bearer(a["token"])).json() is None
    assert h.get("/api/pilots/me", headers=bearer(b["token"])).json()["callsign"] == "Bob"


def test_new_password_signs_out_everyone_else(client):
    client.post("/api/pilots/register", json={"callsign": "Bob", "pin": "1234"})
    by_pin = other().post("/api/pilots/login", json={"callsign": "Bob", "pin": "1234"}).json()["token"]
    reg(client, keep_current=True)
    desk = sign(other()).json()["token"]
    assert client.post(A + "password", json={"old": "nope", "new": "novyi12345"}).status_code == 403
    assert client.post(A + "password", json={"old": PW, "new": "novyi12345"}).status_code == 200
    assert client.get("/api/pilots/me").json()["callsign"] == "Bob"      # это устройство вошло заново
    for token in (by_pin, desk):
        assert other().get("/api/pilots/me", headers=bearer(token)).json() is None
    assert sign(other()).status_code == 401 and sign(other(), password="novyi12345").status_code == 200


def test_password_guessing_is_slowed_down(client):
    reg(client)
    codes = [sign(other(), password="wrong-one").status_code for _ in range(12)]
    assert codes[:10] == [401] * 10 and codes[10:] == [429, 429]


def test_secure_cookie_behind_https(client):
    r = client.post("/api/pilots/guest", headers={"x-forwarded-proto": "https"})
    assert "Secure" in r.headers["set-cookie"] and "HttpOnly" in r.headers["set-cookie"]
    assert "Secure" not in client.post("/api/pilots/guest").headers["set-cookie"]


# ------------------------------------------------------------ код и билет
def test_link_code_signs_in_once_and_is_stored_hashed(client):
    assert client.post(A + "link-code").status_code == 401
    reg(client)
    code = client.post(A + "link-code").json()["code"]
    with SessionLocal() as db:
        assert code not in db.query(AccountLinkCode).one().code
    typed = f" {code[:4].lower()}-{code[4:]} "
    r = other().post(A + "link", json={"code": typed, "device": "PC"})
    assert r.status_code == 200 and r.json()["summary"]["pilot"]["callsign"] == "Bob"
    assert code_of(other().post(A + "link", json={"code": code})) == "bad_code"


def test_module_enters_with_a_ticket_from_the_account(client):
    token = reg(client).json()["token"]
    t = other().post(A + "ticket", headers=bearer(token)).json()
    c = other()
    assert c.post("/api/integration/desktop-ticket", json={**t, "callsign": "Eve"}).status_code != 200
    t = other().post(A + "ticket", headers=bearer(token)).json()
    assert c.post("/api/integration/desktop-ticket", json=t).json()["callsign"] == "Bob"
    assert c.get("/api/pilots/me").json()["callsign"] == "Bob"
    assert c.post("/api/integration/desktop-ticket", json=t).status_code != 200


# ------------------------------------------------------------ почта
def letter(box) -> str:
    return re.search(r": ([0-9A-Z]{8})\n", box[-1][1]).group(1)


def test_forgotten_password_comes_back_by_mail(client, post):
    old = reg(client).json()["token"]
    assert client.post(A + "email", json={"email": "bob@test.org", "password": "nope"}).status_code == 403
    assert client.post(A + "email", json={"email": "bob@test.org", "password": PW}).json()["verified"] is False
    # Почта не подтверждена — код для пароля на неё не уходит, а ответ тот же.
    n = len(post)
    assert client.post(A + "forgot", json={"nickname": "Bob"}).json()["ok"] and len(post) == n
    assert code_of(client.post(A + "email/confirm", json={"code": "ZZZZZZZZ"})) == "bad_code"
    assert client.post(A + "email/confirm", json={"code": letter(post)}).json()["verified"]

    ghost, bob = (other().post(A + "forgot", json={"nickname": n}) for n in ("Ghost", "bob"))
    assert ghost.json() == bob.json() and len(post) == n + 1 and post[-1][0] == "bob@test.org"
    code, c = letter(post), other()
    body = {"nickname": "bob", "code": code}
    assert code_of(c.post(A + "reset", json={**body, "password": "123"})) == "password_short"
    assert c.post(A + "reset", json={**body, "password": "novyi12345"}).status_code == 200
    assert c.get("/api/pilots/me").json()["callsign"] == "Bob"
    assert code_of(c.post(A + "reset", json={**body, "password": "novyi99999"})) == "bad_code"
    assert other().get("/api/pilots/me", headers=bearer(old)).json() is None


def test_code_of_one_account_does_not_open_another(client, post):
    reg(client)
    client.post(A + "email", json={"email": "bob@test.org", "password": PW})
    client.post(A + "email/confirm", json={"code": letter(post)})
    client.post(A + "forgot", json={"nickname": "Bob"})
    code = letter(post)
    reg(other(), "Eve")
    r = other().post(A + "reset", json={"nickname": "Eve", "code": code, "password": "novyi12345"})
    assert code_of(r) == "bad_code"


def test_no_mail_server_is_said_plainly(client):
    assert client.get(A + "info").json()["mail"] is False
    assert code_of(client.post(A + "forgot", json={"nickname": "Bob"})) == "mail_off"


def test_letters_exist_in_all_languages():
    for texts in mailer.TEXTS.values():
        assert set(texts) == {"ru", "uk", "en", "de", "es", "fr", "it"}
        for _subject, text in texts.values():
            assert "C0DE" in text.format(name="N", code="C0DE", min=5)
    assert mailer.valid_email("a.b+c@mail.example.org")
    for bad in ("a@b", "a b@c.de", "a@c.de\nBcc: x@y.z", "@c.de"):
        assert not mailer.valid_email(bad)


# ------------------------------------------------------------ задания и группы
def test_homework_only_for_own_students(client):
    client.post("/api/pilots/register", json={"callsign": "Pupil", "pin": "1234"})
    pupil = client.get("/api/pilots/me").json()["id"]
    c = other()
    c.post("/api/pilots/register", json={"callsign": "Nobody", "pin": "1234"})
    task = {"title": "x", "goal": 1, "word_ids": [1], "pilot_id": pupil}
    assert c.post("/api/english/practice/tasks", json=task).status_code == 403
    assert client.get("/api/english/practice/tasks").json()["tasks"] == []
    assert c.post("/api/english/practice/tasks", json={**task, "pilot_id": 999}).status_code == 403


def test_pupil_joins_by_code_and_may_leave(client, public):
    client.post("/api/pilots/register", json={"callsign": "Pupil", "pin": "secret99"})
    pupil = client.get("/api/pilots/me").json()["id"]
    t = other()
    teacher(t)
    gid = t.post("/api/teacher/groups", json={"name": "A1"}).json()["id"]
    r = t.post(f"/api/teacher/groups/{gid}/members", json={"pilot_id": pupil})
    assert r.status_code == 403 and code_of(r) == "use_join_code"
    code = t.post(f"/api/teacher/groups/{gid}/code").json()["join_code"]

    seen = client.post("/api/teacher/join", json={"code": code.lower()}).json()
    assert seen == {"id": gid, "name": "A1", "teacher": "Teach", "joined": False}
    assert client.get("/api/teacher/mine").json()["groups"] == []        # посмотреть — не вступить
    assert client.post("/api/teacher/join", json={"code": code, "agree": True}).json()["joined"]

    task = {"title": "x", "goal": 1, "word_ids": [1], "pilot_id": pupil}
    tid = t.post("/api/english/practice/tasks", json=task).json()["id"]
    assert t.get(f"/api/english/practice/tasks/{tid}").status_code == 200
    assert client.post(f"/api/teacher/groups/{gid}/leave").json()["ok"]
    assert t.get(f"/api/english/practice/tasks/{tid}").status_code == 403
    assert t.get("/api/english/practice/tasks").json()["tasks"] == []
    assert len(client.get("/api/english/practice/tasks").json()["tasks"]) == 1

    t.post(f"/api/teacher/groups/{gid}/code")
    assert client.post("/api/teacher/join", json={"code": code}).status_code == 404


# ------------------------------------------------------------ открытый сервер
def test_crew_is_not_listed_in_the_internet(client, public):
    client.post("/api/pilots/register", json={"callsign": "Ada", "pin": "secret99"})
    other().post("/api/pilots/register", json={"callsign": "Eve", "pin": "secret99"})
    stranger = other()
    assert stranger.get("/api/pilots/roster").json() == [] == stranger.get("/api/pilots/honor").json()
    assert stranger.get("/api/v1/leaderboard").status_code == 401
    for path in ("roster", "honor"):
        assert [p["callsign"] for p in client.get(f"/api/pilots/{path}").json()] == ["Ada"]


def test_public_server_wants_a_real_code_and_consent(client, public):
    for pin in ("", "1234"):
        r = client.post("/api/pilots/register", json={"callsign": "Ada", "pin": pin})
        assert r.status_code == 400 and r.json()["detail"] == "pin_weak"
    assert code_of(reg(client, consent="")) == "consent_required"
    assert reg(client, consent="parent").status_code == 200
    with SessionLocal() as db:
        assert db.query(Account).one().age_consent == "parent"
    # Профиль без кода по одному позывному не открыть, а пароль аккаунта подходит (мобильное приложение).
    app_ = other()
    assert app_.post("/api/pilots/login", json={"callsign": "Bob", "pin": ""}).status_code == 401
    r = app_.post("/api/pilots/login", json={"callsign": "Bob", "pin": PW})
    assert r.status_code == 200 and other().get("/api/pilots/me", headers=bearer(r.json()["token"])).json()


def test_owner_tools_are_closed_to_strangers(client, public):
    client.post("/api/pilots/register", json={"callsign": "Ada", "pin": "secret99"})
    assert client.post("/api/updates/apply").status_code == 403
    assert client.get("/api/orion/config").json()["opencode"]["reason"] == "opencode_owner_only"


@pytest.mark.parametrize("domain, flag, want", [
    ("", "", False), (":80", "", False), ("http://localhost", "", False), ("127.0.0.1:8000", "", False),
    ("192.168.1.5", "", False), ("pc.local", "", False), ("[::1]:80", "", False),
    ("star.example.com", "", True), ("https://star.example.com:443", "", True), ("8.8.8.8", "", True),
    ("star.example.com", "0", False), ("", "1", True)])
def test_domain_turns_public_rules_on(monkeypatch, domain, flag, want):
    monkeypatch.setattr(settings, "public_domain", domain)
    monkeypatch.setattr(settings, "public_server", flag)
    assert settings.is_public() is want


def test_published_key_is_never_used(monkeypatch, tmp_path):
    text = (config.Path(__file__).parents[2] / "docker-compose.yml").read_text("utf-8")
    assert "SECRET_KEY: ${SECRET_KEY:-}" in text
    leaked = "local-dev-star-typing-jwt-secret-key-32b"
    monkeypatch.setattr(settings, "secret_key", leaked)
    monkeypatch.setattr(settings, "allow_dev_secret", False)
    monkeypatch.setattr(settings, "secret_key_file", str(tmp_path / "k" / "jwt"))
    config.check_secret()
    first = settings.secret_key
    assert first != leaked and len(first) >= 32
    monkeypatch.setattr(settings, "secret_key", "")
    config.check_secret()
    assert settings.secret_key == first                                 # после перезапуска ключ тот же
