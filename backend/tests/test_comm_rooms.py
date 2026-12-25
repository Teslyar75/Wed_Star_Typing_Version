"""«Эфир»: комнаты, личные диалоги, картинки, перевод, порядок. Главное — чужое не видно."""

from __future__ import annotations

import io
import uuid
from datetime import timedelta

import pytest
from fastapi.testclient import TestClient
from PIL import Image

from app import comm_translate
from app.api_comm import prepare
from app.comm_models import CommEvent, CommFile, CommMember, CommMessage, CommMute, CommRead, CommRoom, now
from app.config import settings
from app.db import SessionLocal, init_db
from app.main import app
from app.pilots import Pilot

init_db()


class P:
    """Пилот со своим входом."""

    def __init__(self, tag: str) -> None:
        self.c = TestClient(app)
        self.name = f"{tag}{uuid.uuid4().hex[:8]}"
        r = self.c.post("/api/pilots/register", json={"callsign": self.name, "pin": "4242"})
        self.id = r.json()["id"]
        self.c.cookies.set("st_token", r.cookies["st_token"])

    def get(self, path, **q):
        return self.c.get(f"/api/comm{path}", params=q)

    def post(self, path, **body):
        return self.c.post(f"/api/comm{path}", json=body)

    def room(self, slug="general") -> int:
        return next(r["id"] for r in self.get("/state").json()["rooms"] if r["slug"] == slug)

    def say(self, room: int, text="", **more) -> dict:
        r = self.post(f"/rooms/{room}/messages", text=text, **more)
        assert r.status_code == 200, r.text
        return r.json()

    def picture(self, room: int, raw: bytes | None = None):
        return self.c.post(f"/api/comm/rooms/{room}/files", content=raw or png())


def png(size=(40, 30), **save) -> bytes:
    out = io.BytesIO()
    Image.new("RGB", size, "red").save(out, save.pop("format", "PNG"), **save)
    return out.getvalue()


def code(r) -> str:
    return r.json()["detail"]["code"]


@pytest.fixture
def two():
    return P("Ra"), P("Rb")


@pytest.fixture
def dialog(two):
    """Принятый диалог с одной картинкой."""
    a, b = two
    rid = a.post("/dm", callsign=b.name).json()["id"]
    a.say(rid, "секрет-один")
    b.post(f"/rooms/{rid}/answer", on=True)
    fid = a.picture(rid).json()["id"]
    m = a.say(rid, "секрет-фото", files=[fid])
    return a, b, rid, fid, m["id"]


# -------------------------------------------------------------------- чужое не видно
def test_stranger_sees_nothing_of_a_dialog(dialog):
    a, b, rid, fid, mid = dialog
    x = P("Rx")
    before = x.get("/state").json()["cursor"]
    a.say(rid, "секрет-два")
    assert x.get(f"/rooms/{rid}/messages").status_code == 404
    assert x.get(f"/rooms/{rid}/search", q="секрет").status_code == 404
    assert x.get("/updates", after=before, room=rid).status_code == 404
    assert x.post(f"/rooms/{rid}/messages", text="я тут").status_code == 404
    assert x.post(f"/rooms/{rid}/read", id=mid).status_code == 404
    assert x.post(f"/rooms/{rid}/translate", ids=[mid], lang="de").status_code == 404
    assert x.post(f"/rooms/{rid}/translation", on=True).status_code == 404
    assert x.post(f"/rooms/{rid}/answer", on=True).status_code == 404
    assert x.picture(rid).status_code == 404
    for kind in ("image", "thumb"):
        assert x.get(f"/files/{fid}/{kind}").status_code == 404
        assert TestClient(app).get(f"/api/comm/files/{fid}/{kind}").status_code == 401
        assert b.get(f"/files/{fid}/{kind}").status_code == 200
    for r in (x.c.patch(f"/api/comm/messages/{mid}", json={"text": "взлом"}), x.c.delete(f"/api/comm/messages/{mid}"),
              x.post(f"/messages/{mid}/react", emoji="👍"), x.post(f"/messages/{mid}/report", reason="?")):
        assert r.status_code == 404
    news = x.get("/updates", after=before).json()
    assert "секрет" not in str(news) and not news.get("dms") and "секрет" not in str(x.get("/state").json())
    # чужую картинку и чужое сообщение не протащить в свою комнату
    g = x.room()
    assert code(x.post(f"/rooms/{g}/messages", text="", files=[fid])) == "no_file"
    assert code(x.post(f"/rooms/{g}/messages", text="цитата", reply_to=mid)) == "no_message"


def test_cached_picture_is_checked_again(dialog):
    a, _b, _rid, fid, _mid = dialog
    r = a.get(f"/files/{fid}/image")
    tag = {"If-None-Match": r.headers["etag"]}
    assert "no-cache" in r.headers["cache-control"]
    assert a.c.get(f"/api/comm/files/{fid}/image", headers=tag).status_code == 304
    assert P("Ry").c.get(f"/api/comm/files/{fid}/image", headers=tag).status_code == 404


def test_unsent_picture_belongs_to_its_author(two):
    a, b = two
    fid = a.picture(a.room()).json()["id"]
    assert a.get(f"/files/{fid}/thumb").status_code == 200
    assert b.get(f"/files/{fid}/thumb").status_code == 404
    b.c.delete(f"/api/comm/files/{fid}")
    assert a.get(f"/files/{fid}/thumb").status_code == 200


def test_names_are_not_listed_by_number(two):
    a, b = two
    assert code(a.post("/dm", pilot_id=b.id)) == "no_pilot" and code(a.post(f"/blocks/{b.id}")) == "no_pilot"
    b.say(b.room(), "теперь меня видно")
    assert a.post("/dm", pilot_id=b.id).status_code == 200


def test_guest_is_not_in_the_crew():
    c = TestClient(app)
    c.cookies.set("st_token", c.post("/api/pilots/guest").cookies["st_token"])
    assert c.get("/api/comm/state").status_code == 401


# --------------------------------------------------------------------------- диалоги
def test_dialog_starts_as_a_request(two):
    a, b = two
    assert code(a.post("/dm", callsign=b.name[:-1])) == "no_pilot"      # только точный позывной
    rid = a.post("/dm", callsign=b.name).json()["id"]
    assert b.get("/state").json()["dms"] == []                           # пустой запрос не беспокоит
    assert code(a.picture(rid)) == "wait_answer"
    a.say(rid, "привет")
    assert code(a.post(f"/rooms/{rid}/messages", text="ау")) == "wait_answer"
    req = b.get("/state").json()["dms"][0]
    assert (req["status"], req["unread"], req["pilot"]["callsign"]) == ("request", 1, a.name)
    assert b.get("/unread").json()["dm"] == 1 and a.get("/unread").json()["dm"] == 0      # кнопка окна «Личные»
    assert code(b.post(f"/rooms/{rid}/messages", text="да")) == "accept_first"
    b.post(f"/rooms/{rid}/answer", on=True)
    b.say(rid, "да")
    a.say(rid, "ура")
    assert b.post("/dm", pilot_id=a.id).json()["id"] == rid              # диалог у пары один


def test_declined_request_stays_quiet(two):
    a, b = two
    rid = a.post("/dm", callsign=b.name).json()["id"]
    a.say(rid, "привет")
    assert b.post(f"/rooms/{rid}/answer", on=False).json()["dms"] == []
    assert a.get("/state").json()["dms"][0]["status"] == "sent"          # об отказе не сообщаем
    assert code(a.post(f"/rooms/{rid}/messages", text="ну")) == "wait_answer"


def test_block_closes_the_dialog_and_hides_public_words(dialog):
    a, b, rid, _fid, _mid = dialog
    g = a.room()
    m = a.say(g, "публично")
    b.post(f"/blocks/{a.id}")
    assert code(a.post(f"/rooms/{rid}/messages", text="эй")) == "dm_closed"
    assert code(b.post(f"/rooms/{rid}/messages", text="эй")) == "dm_closed"
    assert m["id"] not in [x["id"] for x in b.get(f"/rooms/{g}/messages").json()["items"]]
    b.c.delete(f"/api/comm/blocks/{a.id}")
    assert m["id"] in [x["id"] for x in b.get(f"/rooms/{g}/messages").json()["items"]]


def test_children_have_no_private_messages(two):
    from app.accounts_models import Account, AccountPilot

    a, b = two
    with SessionLocal() as db:
        acc = Account(nickname=f"kid{uuid.uuid4().hex[:8]}", age_consent="parent")
        db.add(acc)
        db.flush()
        db.add(AccountPilot(account_id=acc.id, pilot_id=b.id))
        db.commit()
    assert code(a.post("/dm", callsign=b.name)) == "dm_closed"
    assert code(b.post("/dm", callsign=a.name)) == "dm_closed"
    assert b.get("/state").json()["me"]["dm"] is False
    b.say(b.room(), "в общий чат можно")


# ---------------------------------------------------------------------- лента и события
def test_updates_bring_new_edited_and_deleted(two):
    a, b = two
    g = a.room("de")
    cur = b.get("/state").json()["cursor"]
    m = a.say(g, "Hallo <b>Welt</b>\n\n\n\nzwei\u202e")
    assert m["text"] == "Hallo <b>Welt</b>\n\nzwei"                       # текст хранится как есть, без разметки
    news = b.get("/updates", after=cur, room=g).json()
    assert [x["id"] for x in news["messages"]] == [m["id"]] and news["messages"][0]["mine"] is False
    assert b.get("/updates", after=news["cursor"], room=g).json() == {"cursor": news["cursor"]}
    b.say(g, "Antwort", reply_to=m["id"])
    assert b.post(f"/messages/{m['id']}/react", emoji="👍").json()["reactions"] == [{"e": "👍", "n": 1, "mine": True}]
    a.c.patch(f"/api/comm/messages/{m['id']}", json={"text": "neu"})
    got = {x["id"]: x for x in b.get("/updates", after=news["cursor"], room=g).json()["messages"]}
    assert got[m["id"]]["text"] == "neu" and got[m["id"]]["edited"]
    assert b.c.patch(f"/api/comm/messages/{m['id']}", json={"text": "чужое"}).status_code == 403
    assert b.c.delete(f"/api/comm/messages/{m['id']}").status_code == 403
    a.c.delete(f"/api/comm/messages/{m['id']}")
    items = b.get(f"/rooms/{g}/messages").json()["items"]
    gone = next(x for x in items if x["id"] == m["id"])
    assert gone["deleted"] and gone["text"] == "" and gone["reactions"] == []
    assert items[-1]["reply"]["gone"] is True


def test_unread_counts_only_foreign_and_new(two):
    a, b = two
    g = a.room("fr")
    a.say(g, "un")
    row = lambda p: next(r for r in p.get("/state").json()["rooms"] if r["id"] == g)  # noqa: E731
    assert row(b)["unread"] == 0                                          # комнату ещё не открывал
    top = b.get(f"/rooms/{g}/messages").json()["items"][-1]["id"]
    b.post(f"/rooms/{g}/read", id=top)
    a.say(g, "deux")
    assert row(b)["unread"] == 1 and row(a)["unread"] == 0
    b.post(f"/rooms/{g}/read", id=10 ** 9)
    b.post(f"/rooms/{g}/read", id=1)
    assert row(b)["unread"] == 0                                          # отметка назад не едет


def test_history_pages_and_search(two):
    a, _b = two
    g = a.room("it")
    with SessionLocal() as db:
        db.add_all([CommMessage(room_id=g, author_id=a.id, callsign=a.name, text=f"Строка {i}", fold=f"строка {i}")
                    for i in range(120)])
        db.commit()
    p1 = a.get(f"/rooms/{g}/messages").json()
    p2 = a.get(f"/rooms/{g}/messages", before=p1["items"][0]["id"]).json()
    assert len(p1["items"]) == len(p2["items"]) == 50 and p1["older"] and not p1["newer"]
    assert p2["items"][-1]["id"] < p1["items"][0]["id"]
    found = a.get(f"/rooms/{g}/search", q="СТРОКА 7").json()["items"]
    assert any(m["text"] == "Строка 7" for m in found)
    assert a.get(f"/rooms/{g}/search", q="%_").json()["items"] == []      # знаки LIKE — просто знаки
    mid = next(m["id"] for m in found if m["text"] == "Строка 7")
    around = a.get(f"/rooms/{g}/messages", around=mid).json()
    assert mid in [m["id"] for m in around["items"]] and around["newer"]
    nxt = a.get(f"/rooms/{g}/messages", after=around["items"][-1]["id"]).json()
    assert nxt["items"][0]["id"] > around["items"][-1]["id"]


def test_retry_does_not_duplicate(two):
    a, _b = two
    g = a.room()
    key = uuid.uuid4().hex
    assert a.say(g, "раз", client_id=key)["id"] == a.say(g, "раз", client_id=key)["id"]


def test_flood_is_stopped(two):
    a, _b = two
    g = a.room()
    got = [a.post(f"/rooms/{g}/messages", text=f"n{i}").status_code for i in range(8)]
    assert got[:6] == [200] * 6 and got[6:] == [429, 429]


def test_trimmed_journal_makes_the_client_reload(two):
    a, _b = two
    for i in range(3):
        a.say(a.room(), f"событие {i}")
    with SessionLocal() as db:
        top = db.query(CommEvent.id).order_by(CommEvent.id.desc()).first()[0]
        db.query(CommEvent).filter(CommEvent.id < top).delete()
        db.commit()
    assert a.get("/updates", after=1).json()["reset"] is True
    assert a.get("/updates", after=top + 500).json()["reset"] is True


# -------------------------------------------------------------------------- картинки
def test_picture_is_rebuilt_without_metadata(two):
    a, _b = two
    g = a.room()
    exif = Image.Exif()
    exif[0x010F] = "SecretCamera"
    exif.get_ifd(0x8825)[1] = "N"
    raw = png((3000, 2000), format="JPEG", exif=exif, xmp=b"<x:xmpmeta>SecretPlace</x:xmpmeta>")
    assert b"SecretCamera" in raw
    f = a.picture(g, raw).json()
    assert (f["w"], f["h"]) == (1600, 1067)
    for kind, side in (("image", 1600), ("thumb", 360)):
        body = a.get(f"/files/{f['id']}/{kind}").content
        im = Image.open(io.BytesIO(body))
        assert im.format == "WEBP" and max(im.size) == side and not im.getexif()
        assert b"Secret" not in body


@pytest.mark.parametrize("raw, status, want", [
    (b"<svg xmlns='http://www.w3.org/2000/svg'><script>1</script></svg>", 415, "image_bad"),
    (b"\x89PNG\r\n\x1a\n" + b"0" * 100, 415, "image_bad"),
    (b"MZ" + b"0" * 100, 415, "image_bad"),
    (b"0" * (8 * 1024 * 1024 + 1), 413, "image_big"),
], ids=["svg", "broken", "exe", "huge"])
def test_not_a_picture(two, raw, status, want):
    r = two[0].picture(two[0].room(), raw)
    assert (r.status_code, code(r)) == (status, want)


def test_pixel_bomb(two, monkeypatch):
    from app import comm_images

    monkeypatch.setattr(comm_images, "MAX_PIXELS", 1000)
    assert code(two[0].picture(two[0].room(), png((100, 100)))) == "image_big"


def test_deleted_message_takes_its_picture_away(dialog):
    a, b, _rid, fid, mid = dialog
    a.c.delete(f"/api/comm/messages/{mid}")
    assert b.get(f"/files/{fid}/image").status_code == 404
    with SessionLocal() as db:
        assert db.get(CommFile, fid) is None


# --------------------------------------------------------------------------- перевод
@pytest.fixture
def net(monkeypatch):
    calls = []

    def google(text, dst):
        calls.append((text, dst))
        return f"{dst}:{text}", "ru"

    monkeypatch.setattr(comm_translate, "google", google)
    return calls


def test_translation_comes_as_an_event_and_is_kept(two, net):
    a, b = two
    g = a.room()
    m = a.say(g, "привет")
    cur = b.get("/state").json()["cursor"]
    assert b.post(f"/rooms/{g}/translate", ids=[m["id"]], lang="de").json() == {"tr": {}, "wait": [m["id"]]}
    assert comm_translate.wait_idle()
    got = b.get("/updates", after=cur, room=g, lang="de").json()["messages"][0]
    assert got["tr"] == {"state": "ok", "text": "de:привет"} and got["lang"] == "ru" and got["text"] == "привет"
    assert "messages" not in a.get("/updates", after=cur, room=g, lang="fr").json()     # чужой язык не будит
    a.post(f"/rooms/{g}/translate", ids=[m["id"]], lang="de")
    assert len(net) == 1
    a.c.patch(f"/api/comm/messages/{m['id']}", json={"text": "пока"})
    items = b.get(f"/rooms/{g}/messages", lang="de").json()["items"]
    assert next(x for x in items if x["id"] == m["id"])["tr"] is None     # перевод старого текста не показываем


def test_translator_is_down(two, monkeypatch):
    a, b = two
    g = a.room()
    monkeypatch.setattr(comm_translate, "google", lambda *_: (_ for _ in ()).throw(OSError("нет сети")))
    m = a.say(g, "привет")
    b.post(f"/rooms/{g}/translate", ids=[m["id"]], lang="de")
    assert comm_translate.wait_idle()
    r = b.post(f"/rooms/{g}/translate", ids=[m["id"]], lang="de").json()
    assert r == {"tr": {str(m["id"]): {"state": "fail", "text": ""}}, "wait": []}       # минуту не дёргаем


def test_dialog_is_translated_only_when_both_agree(dialog, net):
    a, b, rid, _fid, mid = dialog
    ask = lambda p: p.post(f"/rooms/{rid}/translate", ids=[mid], lang="de")  # noqa: E731
    assert code(ask(b)) == "tr_not_agreed"
    b.post(f"/rooms/{rid}/translation", on=True)
    assert code(ask(b)) == "tr_not_agreed" and net == []
    a.post(f"/rooms/{rid}/translation", on=True)
    assert ask(b).status_code == 200 and comm_translate.wait_idle() and len(net) == 1
    a.post(f"/rooms/{rid}/translation", on=False)
    items = b.get(f"/rooms/{rid}/messages", lang="de").json()["items"]
    assert all(x["tr"] is None for x in items)
    comm_translate.run_one(mid, "fr")                                    # работа ждала, согласие отозвали
    assert len(net) == 1


# --------------------------------------------------------------------------- порядок
@pytest.fixture
def boss(monkeypatch):
    p = P("Rm")
    monkeypatch.setattr(settings, "dev_pilots", str(p.id))
    return p


def test_three_complaints_hide_until_a_decision(two, boss):
    a, b = two
    g = a.room()
    m = a.say(g, "грубость")
    path = f"/messages/{m['id']}/report"
    for p in (b, b, P("Rc")):                                            # повтор того же пилота не считается
        p.post(path, reason="грубо")
    shown = lambda p: next(x for x in p.get(f"/rooms/{g}/messages").json()["items"] if x["id"] == m["id"])  # noqa: E731
    assert not shown(b)["hidden"]
    P("Rd").post(path)
    assert shown(b)["hidden"] and shown(b)["text"] == "" and shown(a)["text"] == "грубость"
    assert b.get("/moderation").status_code == 403
    row = next(x for x in boss.get("/moderation").json()["reports"] if x["id"] == m["id"])
    assert (row["count"], row["text"], row["hidden"]) == (3, "грубость", True)
    boss.post(f"/moderation/messages/{m['id']}", action="keep")
    assert not shown(b)["hidden"]
    boss.post(f"/moderation/messages/{m['id']}", action="delete")
    assert shown(b)["deleted"]


def test_moderator_sees_only_the_reported_private_message(dialog, boss):
    a, b, rid, fid, mid = dialog
    assert boss.get(f"/files/{fid}/image").status_code == 404
    assert boss.post(f"/moderation/messages/{mid}", action="delete").status_code == 404
    b.post(f"/messages/{mid}/report", reason="фото")
    assert boss.get(f"/files/{fid}/image").status_code == 200
    assert boss.get(f"/rooms/{rid}/messages").status_code == 404
    assert "секрет-один" not in boss.get("/moderation").text
    boss.post(f"/moderation/messages/{mid}", action="keep")
    assert boss.get(f"/files/{fid}/image").status_code == 404


def test_mute_and_moderators(two, boss):
    a, b = two
    g = a.room()
    assert a.post("/moderation/mute", pilot_id=b.id, hours=1).status_code == 403
    assert a.post("/moderation/moderators", callsign=a.name, on=True).status_code == 403
    boss.post("/moderation/moderators", callsign=a.name, on=True)
    assert a.post("/moderation/mute", pilot_id=b.id, hours=1).status_code == 200
    assert code(b.post(f"/rooms/{g}/messages", text="а?")) == "muted"
    assert a.post("/moderation/mute", pilot_id=boss.id, hours=1).status_code == 403
    assert a.post("/moderation/moderators", callsign=b.name, on=True).status_code == 403   # назначает только разработчик
    with SessionLocal() as db:
        db.get(CommMute, b.id).until = now() - timedelta(seconds=1)
        db.commit()
    b.say(g, "срок вышел")


# ---------------------------------------------------------------------- старое и стёртое
def test_old_feed_moves_to_the_general_room():
    import base64

    a, b = P("Ro"), P("Rp")
    url = "data:image/png;base64," + base64.b64encode(png()).decode()
    with SessionLocal() as db:
        old = [CommMessage(author_id=a.id, callsign=a.name, text="Старое ПИСЬМО", images_json=f'["{url}"]', created_at=now()),
               CommMessage(author_id=a.id, callsign=a.name, text="ещё", created_at=now() + timedelta(seconds=5))]
        db.add_all(old)
        db.flush()
        ids = [m.id for m in old]
        db.add(CommRead(pilot_id=b.id, last_ts=old[0].created_at.timestamp()))
        db.commit()
    prepare()
    prepare()
    g = b.room()
    items = {m["id"]: m for m in b.get(f"/rooms/{g}/messages").json()["items"]}
    assert items[ids[0]]["text"] == "Старое ПИСЬМО" and len(items[ids[0]]["files"]) == 1
    assert b.get(f"/files/{items[ids[0]]['files'][0]['id']}/image").status_code == 200
    assert b.get(f"/rooms/{g}/search", q="письмо").json()["items"]
    with SessionLocal() as db:
        assert db.get(CommMember, (g, b.id)).last_read_id == ids[0]


def test_erased_pilot_leaves_no_dialog_for_the_next_owner_of_the_number(dialog):
    a, b, rid, fid, mid = dialog
    g = b.room()
    pub = b.say(g, "общее")
    a.post(f"/messages/{pub['id']}/react", emoji="👍")
    assert b.c.delete(f"/api/pilots/{b.id}").status_code == 200
    with SessionLocal() as db:
        assert db.get(Pilot, b.id) is None and db.get(CommRoom, rid) is None
        assert db.get(CommFile, fid) is None and db.get(CommMessage, mid) is None
        assert db.query(CommMember).filter_by(room_id=rid).count() == 0
    assert a.get("/state").json()["dms"] == []
    assert a.get(f"/rooms/{rid}/messages").status_code == 404
