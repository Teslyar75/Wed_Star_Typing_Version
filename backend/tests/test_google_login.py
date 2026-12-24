"""Вход через Google: подпись, новый аккаунт, привязка, аккаунт без пароля."""
from __future__ import annotations

import time
import uuid

import jwt
import pytest
from cryptography.hazmat.primitives.asymmetric import rsa
from fastapi.testclient import TestClient

from app import google_login
from app.accounts_models import Account
from app.config import settings
from app.db import SessionLocal, init_db
from app.main import app

init_db()
ID = "123-test.apps.googleusercontent.com"
KEY = rsa.generate_private_key(public_exponent=65537, key_size=2048)
OTHER = rsa.generate_private_key(public_exponent=65537, key_size=2048)
A = "/api/v1/auth/"


@pytest.fixture(autouse=True)
def google(monkeypatch):
    from app import limits
    monkeypatch.setattr(limits, "hit", lambda *_a, **_k: None)
    monkeypatch.setattr(settings, "google_client_id", ID)
    monkeypatch.setattr(google_login, "_signing_key", lambda _c: KEY.public_key())


class Browser:
    def __init__(self) -> None:
        self.http = TestClient(app)
        self.sub, self.mail = uuid.uuid4().hex, f"{uuid.uuid4().hex[:8]}@example.com"

    def token(self, key=KEY, **kw) -> str:
        nonce = self.http.get(A + "google/nonce").json()["nonce"]
        now = int(time.time())
        claims = {"iss": "https://accounts.google.com", "aud": ID, "sub": self.sub, "iat": now, "exp": now + 3600,
                  "email": self.mail, "email_verified": True, "name": "Мила Орлова", "nonce": nonce, **kw}
        return jwt.encode({k: v for k, v in claims.items() if v is not None}, key, algorithm="RS256")

    def enter(self, credential="", **kw):
        return self.http.post(A + "google", json={"credential": credential or self.token(), **kw})

    def info(self) -> dict:
        return self.http.get(A + "info").json()


def nick() -> str:
    return "g" + uuid.uuid4().hex[:8]


def test_first_time_asks_for_a_nick_then_signs_in():
    b, name = Browser(), nick()
    first = b.enter().json()
    assert first["new"] and first["nickname"].startswith("Mila") and first["email"] == b.mail
    assert b.info()["account"] == "", "без ника аккаунт не создаётся"
    assert b.enter(nickname=name).status_code == 200
    i = b.info()
    assert (i["account"], i["google_as"], i["has_password"]) == (name, b.mail, False)
    again = Browser()
    again.sub = b.sub
    assert again.enter().json()["summary"]["account"]["nickname"] == name
    assert TestClient(app).post(A + "login", json={"nickname": name, "password": ""}).status_code == 401


@pytest.mark.parametrize("change", [
    {"aud": "999-other.apps.googleusercontent.com"}, {"iss": "https://evil.example.com"}, {"exp": 1000}, {"nonce": "x" * 32},
    {"nonce": None}, {"sub": None}, {"key": OTHER},
])
def test_wrong_tokens_are_refused(change):
    b = Browser()
    r = b.enter(b.token(**change), nickname=nick())
    assert (r.status_code, r.json()["detail"]["code"]) == (401, "google_bad")


def test_unsigned_token_is_refused():
    b = Browser()
    claims = jwt.decode(b.token(), options={"verify_signature": False})
    assert b.enter(jwt.encode(claims, "x" * 32, algorithm="HS256")).status_code == 401
    assert b.enter(jwt.encode(claims, "", algorithm="none")).status_code == 401


def test_token_from_another_browser_is_refused():
    a, b = Browser(), Browser()
    b.http.get(A + "google/nonce")
    assert b.enter(a.token()).status_code == 401


def test_link_to_an_existing_account_needs_its_password():
    b, name = Browser(), nick()
    b.http.post(A + "register", json={"nickname": name, "password": "lodka12345"})
    assert b.http.post(A + "google/link", json={"credential": b.token(), "password": "nope12345"}).status_code == 403
    assert b.http.post(A + "google/link", json={"credential": b.token(), "password": "lodka12345"}).status_code == 200
    assert b.info()["google_as"] == b.mail and b.info()["has_password"]
    thief = Browser()
    thief.sub = b.sub
    thief.http.post(A + "register", json={"nickname": nick(), "password": "lodka12345"})
    r = thief.http.post(A + "google/link", json={"credential": thief.token(), "password": "lodka12345"})
    assert r.json()["detail"]["code"] == "google_taken"
    assert b.http.post(A + "google/unlink", json={"password": "lodka12345"}).json() == {"google_as": ""}
    assert b.info()["google_as"] == ""


def test_same_mail_does_not_open_someone_elses_account():
    owner = Browser()
    owner.enter(nickname=nick())
    other = Browser()
    other.mail = owner.mail.upper()
    assert other.enter().json()["detail"]["code"] == "google_link_first"
    unproven = Browser()
    unproven.mail = owner.mail
    assert unproven.enter(unproven.token(email_verified=False)).json()["new"]


def test_set_a_password_later():
    b, name = Browser(), nick()
    b.enter(nickname=name)
    assert b.http.post(A + "google/unlink", json={"password": ""}).json()["detail"]["code"] == "need_password"
    assert b.http.post(A + "password", json={"new": "lodka12345"}).status_code == 403, "одной сессии мало"
    stranger = Browser()
    stranger.http = b.http
    assert b.http.post(A + "password", json={"new": "lodka12345", "google": stranger.token()}).status_code == 403
    assert b.http.post(A + "password", json={"new": "lodka12345", "google": b.token()}).status_code == 200
    assert TestClient(app).post(A + "login", json={"nickname": name, "password": "lodka12345"}).status_code == 200
    r = b.http.post(A + "password", json={"new": "drugoy12345", "google": b.token()})
    assert r.status_code == 403, "пароль есть — спрашиваем его"


def test_public_server_asks_for_consent(monkeypatch):
    monkeypatch.setattr(type(settings), "is_public", lambda _s: True)
    b = Browser()
    assert b.enter(nickname=nick()).json()["detail"]["code"] == "consent_required"
    assert b.enter(nickname=nick(), consent="parent").status_code == 200


def test_busy_nick_and_deleted_account():
    b, name = Browser(), nick()
    b.enter(nickname=name)
    c = Browser()
    assert c.enter(nickname=name).json()["detail"]["code"] == "nick_taken"
    from datetime import datetime
    with SessionLocal() as db:
        db.query(Account).filter_by(nickname=name).update({"deleted_at": datetime(2026, 1, 1)})
        db.commit()
    back = Browser()
    back.sub, back.mail = b.sub, b.mail
    assert back.enter().json()["new"]
    assert back.enter(nickname=nick()).status_code == 200


def test_creating_an_account_for_a_pilot_does_not_open_another_one():
    b = Browser()
    b.enter(nickname=nick())
    pilot = Browser()
    pilot.sub = b.sub
    r = pilot.http.post("/api/pilots/register", json={"callsign": nick(), "pin": "4821"})
    assert r.status_code == 200, r.text
    assert pilot.enter(keep_current=True).json()["detail"]["code"] == "google_taken"


def test_switched_off(monkeypatch):
    monkeypatch.setattr(settings, "google_client_id", "")
    b = TestClient(app)
    assert b.get(A + "info").json()["google"] == ""
    assert b.get(A + "google/nonce").status_code == 503
    assert b.post(A + "google", json={"credential": "x" * 30}).json()["detail"]["code"] == "google_off"


def test_google_is_down(monkeypatch):
    def down(_c):
        raise jwt.PyJWKClientConnectionError("нет сети")

    b = Browser()
    credential = b.token()
    monkeypatch.setattr(google_login, "_signing_key", down)
    assert b.enter(credential).json()["detail"]["code"] == "google_down"
