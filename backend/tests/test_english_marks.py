"""Быстрая сортировка набора свайпом: main → known / unknown и обратно.

Мобильный клиент держит три плитки («Слова», «Знаю», «Не знаю») и свайпает слова.
Здесь проверяется серверная часть: метка живёт в карточке слова, набор фильтруется
по ней, а счётчики плиток считаются теми же фильтрами.
"""

from fastapi.testclient import TestClient

from app.main import app

client = TestClient(app)

SET = "top-1000"


def _set_page(mark: str, limit: int = 24) -> dict:
    response = client.get(f"/api/english/set/{SET}?offset=0&limit={limit}&mark={mark}")
    assert response.status_code == 200, response.text
    return response.json()


def _mark(word_id: int, mark: str) -> dict:
    response = client.post("/api/english/mark", json={"word_id": word_id, "mark": mark})
    assert response.status_code == 200, response.text
    return response.json()


def _ids(page: dict) -> set[int]:
    return {int(row["id"]) for row in page["items"]}


def test_swipe_moves_word_between_lists() -> None:
    client.post("/api/english/seed?limit=2000")
    main = _set_page("main")
    assert main["marks"]["main"] == main["total"] > 0
    word = main["items"][0]
    wid = int(word["id"])
    try:
        _mark(wid, "known")
        after = _set_page("main")
        assert wid not in _ids(after)
        assert after["marks"]["known"] == main["marks"]["known"] + 1
        assert after["marks"]["main"] == main["marks"]["main"] - 1

        known = _set_page("known")
        assert wid in _ids(known)
        assert known["total"] == after["marks"]["known"]

        _mark(wid, "unknown")
        unknown = _set_page("unknown")
        assert wid in _ids(unknown)
        assert _set_page("known")["total"] == main["marks"]["known"]

        _mark(wid, "")
        back = _set_page("main")
        assert back["marks"] == main["marks"]
        # возвращённое слово встаёт в конец основного списка, а не в начало
        assert wid not in _ids(back)
        tail = client.get(f"/api/english/set/{SET}?offset={back['total'] - 1}&limit=5&mark=main").json()
        assert _ids(tail) == {wid}
    finally:
        _mark(wid, "")


def test_mark_accepts_slug_and_rejects_unknown_values() -> None:
    client.post("/api/english/seed?limit=2000")
    word = _set_page("main")["items"][0]
    try:
        by_slug = client.post(
            "/api/english/mark", json={"slug": word["slug"], "mark": "unknown"}
        )
        assert by_slug.status_code == 200, by_slug.text
        assert by_slug.json()["word_id"] == word["id"]
        assert by_slug.json()["mark"] == "unknown"
    finally:
        _mark(int(word["id"]), "")

    bad = client.post("/api/english/mark", json={"word_id": word["id"], "mark": "later"})
    assert bad.status_code == 422
    missing = client.post("/api/english/mark", json={"word_id": 999999999, "mark": "known"})
    assert missing.status_code == 404


def test_web_request_without_mark_keeps_old_behaviour() -> None:
    """Веб не присылает mark — ответ прежний, без счётчиков плиток."""
    plain = client.get(f"/api/english/set/{SET}?offset=0&limit=5")
    assert plain.status_code == 200
    body = plain.json()
    assert "marks" not in body and "mark" not in body
    assert "items" in body


def test_cefr_level_sorts_and_pages_by_offset() -> None:
    client.post("/api/english/seed?limit=2000")
    main = client.get("/api/english/cefr/A1?offset=0&limit=3&mark=main").json()
    before = main["marks"]
    assert before["main"] == main["total"]
    assert len(main["words"]) == 3
    word = main["words"][0]
    try:
        _mark(int(word["id"]), "known")
        known = client.get("/api/english/cefr/A1?offset=0&limit=50&mark=known").json()
        assert int(word["id"]) in [w["id"] for w in known["words"]]
        assert known["marks"]["main"] == before["main"] - 1
        assert known["marks"]["known"] == before["known"] + 1

        second = client.get("/api/english/cefr/A1?offset=3&limit=3&mark=main").json()
        assert [w["id"] for w in second["words"]] != [w["id"] for w in main["words"]]

        _mark(int(word["id"]), "unknown")
        unknown = client.get("/api/english/cefr/A1?offset=0&limit=50&mark=unknown").json()
        assert int(word["id"]) in [w["id"] for w in unknown["words"]]
        assert unknown["marks"]["main"] == before["main"] - 1
    finally:
        _mark(int(word["id"]), "")


def test_cefr_block_paging_for_web_is_untouched() -> None:
    page = client.get("/api/english/cefr/A1?block=0&page=1&page_size=24").json()
    assert page["page"] == 1
    assert page["pages"] >= 2
    assert len(page["words"]) == 24
    assert "marks" not in page
