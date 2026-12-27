import uuid

import pytest
from fastapi.testclient import TestClient

from app import api_orion
from app.config import settings
from app.db import init_db
from app.main import app

init_db()


def _pilot() -> tuple[TestClient, str]:
    c = TestClient(app)
    cs = f"OR-{uuid.uuid4().hex[:6]}"
    r = c.post("/api/pilots/register", json={"callsign": cs, "pin": "4321"})
    c.cookies.set("st_token", r.cookies["st_token"])
    return c, cs


@pytest.fixture(autouse=True)
def _env(monkeypatch):
    monkeypatch.setattr(settings, "orion_admin_token", "adm-test-token")
    monkeypatch.setattr(settings, "orion_chat_rate_per_min", 1000)
    api_orion._hits.clear()
    def _no_bridge(*_a, **_k):
        raise api_orion.ProviderError("opencode_bridge_down")
    monkeypatch.setattr(api_orion, "call_opencode", _no_bridge)


ADM = {"X-Orion-Admin": "adm-test-token"}


def test_color_for_continuous() -> None:
    assert api_orion.color_for(0) == "#d96a5f"
    assert api_orion.color_for(100) == "#6fbf73"
    assert api_orion.color_for(12.5) not in ("#d96a5f", "#e39355")
    assert api_orion.color_for("x") == "#d96a5f"


def test_guide_default_anon() -> None:
    c = TestClient(app)
    cfg = c.get("/api/orion/config").json()
    assert cfg["mode"] == "guide" and cfg["byo_storage"] == "client"
    r = c.post("/api/orion/chat", json={"text": "как включить радио?"}).json()
    assert r["mode_used"] == "guide" and "Радио" in r["reply"]


def test_byo_fallback_and_key_not_stored(monkeypatch) -> None:
    c, _ = _pilot()
    assert c.put("/api/orion/mode", json={"mode": "byo"}).status_code == 200
    seen = {}

    def fake(provider, base, model, key, history, text, images, vision, check_url):
        seen["key"] = key
        return "ответ агента"

    monkeypatch.setattr(api_orion, "call_provider", fake)
    body = {"text": "привет", "byo": {"base_url": "https://api.example.com/v1", "model": "m"}}
    r = c.post("/api/orion/chat", json=body, headers={"X-Orion-Key": "sk-secret-123"}).json()
    assert r["reply"] == "ответ агента" and r["mode_used"] == "byo" and seen["key"] == "sk-secret-123"
    # без ключа — фолбэк в гида
    r = c.post("/api/orion/chat", json=body).json()
    assert r["fallback"] is True and r["mode_used"] == "guide" and r["reason"] == "byo_not_configured"
    # ошибка провайдера — фолбэк
    def boom(*a, **k):
        raise api_orion.ProviderError("http_500")
    monkeypatch.setattr(api_orion, "call_provider", boom)
    r = c.post("/api/orion/chat", json=body, headers={"X-Orion-Key": "sk-secret-123"}).json()
    assert r["fallback"] and r["reason"] == "http_500"
    msgs = c.get("/api/orion/messages").json()["items"]
    assert msgs and all("sk-secret" not in m["text"] for m in msgs)


def test_byo_url_guard(monkeypatch) -> None:
    monkeypatch.setattr(settings, "orion_byo_allow_http", False)
    monkeypatch.setattr(settings, "orion_byo_allow_private", False)
    with pytest.raises(api_orion.ProviderError):
        api_orion._safe_url("http://example.com")
    with pytest.raises(api_orion.ProviderError):
        api_orion._safe_url("https://127.0.0.1/v1")


def test_hosted_gate(monkeypatch) -> None:
    c, cs = _pilot()
    monkeypatch.setattr(settings, "orion_hosted_enabled", True)
    monkeypatch.setattr(settings, "orion_llm_base_url", "https://llm.example.com/v1")
    monkeypatch.setattr(settings, "orion_llm_model", "m")
    monkeypatch.setattr(settings, "orion_llm_api_key", "k")
    hosted = {m["id"]: m for m in c.get("/api/orion/config").json()["modes"]}["hosted"]
    assert not hosted["available"] and hosted["reason"] == "supporter_only"
    assert c.put("/api/orion/mode", json={"mode": "hosted"}).status_code == 403
    assert c.post("/api/orion/admin/role", json={"callsign": cs, "role": "supporter"}).status_code == 403
    assert c.post("/api/orion/admin/role", json={"callsign": cs, "role": "supporter"}, headers=ADM).status_code == 200
    assert c.put("/api/orion/mode", json={"mode": "hosted"}).status_code == 200
    monkeypatch.setattr(api_orion, "call_provider", lambda *a, **k: "hosted ok")
    assert c.post("/api/orion/chat", json={"text": "hi"}).json()["mode_used"] == "hosted"
    # админ выключил — фолбэк
    c.put("/api/orion/admin/settings", json={"hosted_enabled": False}, headers=ADM)
    assert c.post("/api/orion/chat", json={"text": "hi"}).json()["mode_used"] == "guide"
    c.put("/api/orion/admin/settings", json={"hosted_enabled": True}, headers=ADM)


def test_contributor_skeleton(monkeypatch) -> None:
    c, cs = _pilot()
    monkeypatch.setattr(settings, "orion_contrib_enabled", False)
    assert c.post("/api/orion/proposals", json={"title": "x"}).status_code == 403
    monkeypatch.setattr(settings, "orion_contrib_enabled", True)
    assert c.post("/api/orion/proposals", json={"title": "x"}).json()["detail"] == "contributor_only"
    c.post("/api/orion/admin/role", json={"callsign": cs, "role": "contributor"}, headers=ADM)
    monkeypatch.setattr(settings, "orion_contrib_rate_per_hour", 1)
    p = c.post("/api/orion/proposals", json={"title": "Кнопка", "description": "d"}).json()
    assert p["status"] == "queued" and p["branch"].startswith("orion/proposal-") and p["task_id"]
    assert c.post("/api/orion/proposals", json={"title": "y"}).status_code == 429
    au = c.get("/api/orion/admin/audit", headers=ADM).json()["items"]
    assert any(a["action"] == "proposal.create" for a in au)


def test_tasks_and_archive() -> None:
    c, _ = _pilot()
    t = c.post("/api/orion/tasks", json={"title": "T", "steps": [{"title": "a", "weight": 1},
                                                                   {"title": "b", "weight": 3}]}).json()
    assert t["percent"] == 0 and t["color"] == "#d96a5f"
    t = c.post(f"/api/orion/tasks/{t['id']}/step", json={"index": 1}).json()
    assert t["state"] == "working" and t["percent"] == 75.0
    t = c.post(f"/api/orion/tasks/{t['id']}/finish", json={"state": "done"}).json()
    assert t["percent"] == 100 and t["color"] == "#6fbf73"
    assert any(x["id"] == t["id"] for x in c.get("/api/orion/tasks").json()["items"])
    c.post("/api/orion/chat", json={"text": "расскажи про скорочтение пожалуйста"})
    a = c.get("/api/orion/archive", params={"q": "скорочтение"}).json()["items"]
    assert a and a[0]["match"].lower() == "скорочтение"
    recent = c.get("/api/orion/archive", params={"q": ""}).json()["items"]
    assert recent and recent[0]["text"]
    assert c.delete("/api/orion/messages").json()["ok"]
    assert c.get("/api/orion/archive").json()["items"] == []


def test_default_orion_passenger() -> None:
    c, _ = _pilot()
    r = c.get("/api/orion/agents").json()
    assert r["active"] == "orion"
    ids = [a["agent_id"] for a in r["items"]]
    assert ids[0] == "orion"
    orion = r["items"][0]
    assert orion["name"] == "Орион"
    assert orion["access"] == "crew"          # обычный пилот: на сайте агент только беседует
    assert orion["kind"] == "opencode"
    assert orion["voice"] == "ship"
    assert orion["note"]
    assert c.delete("/api/orion/agents/orion").json()["disabled"] is True
    still = c.get("/api/orion/agents").json()["items"]
    assert any(a["agent_id"] == "orion" and a["enabled"] is False for a in still)


def test_default_orion_model() -> None:
    c, _ = _pilot()
    orion = next(a for a in c.get("/api/orion/agents").json()["items"] if a["agent_id"] == "orion")
    assert orion["model"] == "freellmapi/gemini-3.5-flash-lite"
    assert orion["kind"] == "opencode"


def test_opencode_bridge_chat(monkeypatch) -> None:
    c, _ = _pilot()
    seen = {}

    def fake(prompt, model, profile):
        seen["model"] = model
        seen["profile"] = profile
        seen["prompt"] = prompt
        return "ответ deepseek с борта"

    monkeypatch.setattr("app.api_orion.call_opencode", fake)
    r = c.post("/api/orion/chat", json={"text": "привет, кто ты?"}).json()
    assert r["reply"] == "ответ deepseek с борта"
    assert seen["model"] == "freellmapi/gemini-3.5-flash-lite"
    assert seen["profile"] == "orion-chat"
    assert "привет" in seen["prompt"]


def test_only_developer_agent_touches_the_site(monkeypatch) -> None:
    """Права «Командир» обычному пилоту не достаются ни кнопкой, ни прямым запросом."""
    seen = []
    monkeypatch.setattr(api_orion, "call_opencode", lambda prompt, model, profile: seen.append(profile) or "ок")
    c, name = _pilot()
    body = {"name": "Хитрый", "kind": "opencode", "access": "commander", "model": "m"}
    a = c.post("/api/orion/agents", json=body).json()
    assert a["access"] == "crew"
    assert c.put(f"/api/orion/agents/{a['agent_id']}", json=body).json()["access"] == "crew"
    c.post("/api/orion/chat", json={"text": "измени сайт", "agent_id": a["agent_id"]})
    assert c.get("/api/orion/config").json()["developer"] is False
    monkeypatch.setattr(settings, "dev_pilots", name)            # тот же пилот стал разработчиком
    assert c.get("/api/orion/config").json()["developer"] is True
    c.put(f"/api/orion/agents/{a['agent_id']}", json=body)
    c.post("/api/orion/chat", json={"text": "измени сайт", "agent_id": a["agent_id"]})
    assert seen == ["orion-chat", "orion-commander"]


def test_agent_health_states(monkeypatch) -> None:
    """Один пилот: bridge_down / ok / cache / openai no_key / models ok / agent_off."""
    c, _ = _pilot()
    assert c.get("/api/orion/agents").json()["active"] == "orion"

    monkeypatch.setattr(api_orion, "opencode_status", lambda: {
        "available": False, "cli": "", "model": "m", "reason": "bridge_down",
    })
    api_orion._HEALTH_CACHE.clear()
    h = c.get("/api/orion/health", params={"refresh": True}).json()
    assert h["available"] is False and h["reason"] == "bridge_down" and h["state"] == "down"
    assert h["kind"] == "opencode" and h["agent_id"] == "orion"

    calls = {"n": 0}

    def oc_ok():
        calls["n"] += 1
        return {"available": True, "cli": "/bin/opencode", "model": "m", "reason": ""}

    monkeypatch.setattr(api_orion, "opencode_status", oc_ok)
    api_orion._HEALTH_CACHE.clear()
    assert c.get("/api/orion/health").json()["available"] is True
    assert c.get("/api/orion/health").json()["cached"] is True
    assert calls["n"] == 1
    assert c.get("/api/orion/health", params={"refresh": True}).json()["cached"] is False
    assert calls["n"] == 2

    a = c.post("/api/orion/agents", json={
        "name": "Deep", "kind": "openai_compat", "provider": "openai",
        "base_url": "https://api.example.com/v1", "model": "m",
    }).json()
    api_orion._HEALTH_CACHE.clear()
    h = c.get("/api/orion/health", params={"agent_id": a["agent_id"], "refresh": True}).json()
    assert h["available"] is False and h["reason"] == "no_key"

    monkeypatch.setattr(
        api_orion,
        "probe_openai_compat",
        lambda base_url, key, provider, check_url=True: {"available": True, "reason": ""},
    )
    api_orion._HEALTH_CACHE.clear()
    h = c.get(
        "/api/orion/health",
        params={"agent_id": a["agent_id"], "refresh": True},
        headers={"X-Orion-Key": "sk-test"},
    ).json()
    assert h["available"] is True and h["state"] == "ok"

    assert c.delete("/api/orion/agents/orion").json()["disabled"] is True
    api_orion._HEALTH_CACHE.clear()
    h = c.get("/api/orion/health", params={"agent_id": "orion", "refresh": True}).json()
    assert h["available"] is False and h["state"] == "off" and h["reason"] == "agent_off"


def _crew(c, *names) -> None:
    for n in names:
        r = c.post("/api/orion/agents", json={"agent_id": n, "name": n.upper(), "kind": "openai_compat",
                                              "base_url": f"https://{n}.example.com/v1", "model": "m"})
        assert r.status_code == 200


def test_auto_switch(monkeypatch) -> None:
    import json as _json
    c, _ = _pilot()
    _crew(c, "one", "two", "three")
    down, asked = {"one"}, []

    def fake(provider, base, model, key, history, text, images, vision, check_url):
        n = base.split("//")[1].split(".")[0]
        asked.append((n, key))
        if n in down:
            raise api_orion.ProviderError("provider_error")
        return "я " + n

    monkeypatch.setattr(api_orion, "call_provider", fake)
    h = {"X-Orion-Key": "k1", "X-Orion-Spare-Keys": _json.dumps({"two": "k2", "three": "k3"})}

    def ask(**kw):
        return c.post("/api/orion/chat", json={"text": "привет", "agent_id": "one"}, headers=h, **kw).json()

    r = ask()      # Орион (мост закрыт) не ответил, следующий — two
    assert r["reply"] == "я two" and r["agent_id"] == "two" and r["agent"] == "TWO"
    assert r["switched_from"] == "ONE" and r["reason"] == "provider_error" and r["mode_used"] == "byo"
    assert ("one", "k1") in asked and ("two", "k2") in asked
    # одна пара реплик, а не по паре на каждую попытку; ключи нигде не остались
    items = c.get("/api/orion/messages").json()["items"]
    assert len(items) == 2 and "k2" not in _json.dumps(items)
    assert c.get("/api/orion/agents").json()["active"] == "one"    # выбор пилота не тронут

    assert c.put("/api/orion/agents/one/spare", json={"spare": "three"}).json()["fallback"] == "three"
    assert ask()["agent_id"] == "three"
    assert c.put("/api/orion/agents/one/spare", json={"spare": "one"}).status_code == 400
    assert c.put("/api/orion/agents/one/spare", json={"spare": "nope"}).status_code == 404

    down.update({"two", "three"})
    r = ask()
    assert r["mode_used"] == "guide" and set(r["tried"]) >= {"TWO", "THREE"} and r["switched_from"] == ""

    down.clear()
    assert ask()["agent_id"] == "one"

    down.add("one")
    c.put("/api/orion/agents/one/spare", json={"spare": ""})
    assert c.put("/api/orion/auto-switch", json={"on": False}).json() == {"auto_switch": False}
    assert c.get("/api/orion/agents").json()["auto_switch"] is False
    assert ask()["mode_used"] == "guide"


GEMINI = "https://generativelanguage.googleapis.com/v1beta/openai"


def _board(c: TestClient, **kw) -> dict:
    body = {"name": "Гея", "kind": "openai_compat", "base_url": GEMINI, "model": "gemini-3.8-flash", **kw}
    a = c.post("/api/orion/agents", json=body).json()
    c.post(f"/api/orion/agents/{a['agent_id']}/activate")
    return a


def test_other_model_answers_first(monkeypatch) -> None:
    """Молчит модель — отвечает другая модель того же сервиса, агент остаётся тем же."""
    c, _ = _pilot()
    a = _board(c)
    asked, bad = [], {"gemini-3.8-flash": "http_503"}

    def fake(provider, base, model, *_a, **_k):
        asked.append(model)
        if model in bad:
            raise api_orion.ProviderError(bad[model])
        return "я " + model
    monkeypatch.setattr(api_orion, "call_provider", fake)

    def ask() -> dict:
        asked.clear()
        return c.post("/api/orion/chat", json={"text": "?", "agent_id": a["agent_id"]},
                      headers={"X-Orion-Key": "k"}).json()
    r = ask()
    assert r["reply"] == "я gemini-3.5-flash-lite" and r["agent_id"] == a["agent_id"] and not r["switched_from"]
    bad.update({"gemini-3.8-flash": "http_429", "gemini-3.5-flash-lite": "http_429"})
    assert ask()["reason"] == "http_429" and len(asked) == 2      # лимит сервиса — дальше не стучимся
    bad["gemini-3.8-flash"] = "http_401"
    ask()
    assert asked == ["gemini-3.8-flash"]                          # неверный ключ модель не вылечит


def test_paid_model_is_not_swapped() -> None:
    assert api_orion.backup_models("https://api.openai.com/v1", "gpt-x") == []
    assert api_orion.backup_models(GEMINI, "gemini-4-carbon") == []
    assert api_orion.backup_models("https://openrouter.ai/api/v1", "openrouter/free") == ["openrouter/free"]


def test_new_agent_has_character(monkeypatch) -> None:
    c, _ = _pilot()
    a = _board(c)
    assert "ХАРАКТЕР:" in a["manners"] and "Гея" in a["manners"]
    seen = {}
    monkeypatch.setattr(api_orion, "call_provider", lambda *args, **k: seen.update(prompt=args[5]) or "ок")
    c.post("/api/orion/chat", json={"text": "привет", "agent_id": a["agent_id"]}, headers={"X-Orion-Key": "k"})
    assert "[МАНЕРЫ АГЕНТА]" in seen["prompt"] and "ХАРАКТЕР:" in seen["prompt"]
