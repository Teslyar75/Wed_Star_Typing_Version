from fastapi.testclient import TestClient

from app.main import app

client = TestClient(app)


def test_phrasal_verbs_endpoints() -> None:
    """Test /phrasal-verbs, /phrasal-verbs/{verb}, /phrasal-verbs/search endpoints."""
    r = client.get("/api/english/phrasal-verbs")
    assert r.status_code == 200
    data = r.json()
    assert "verbs" in data
    assert len(data["verbs"]) > 0

    # Test /phrasal-verbs/give
    r2 = client.get("/api/english/phrasal-verbs/give")
    assert r2.status_code == 200
    data2 = r2.json()
    assert "verbs" in data2
    assert len(data2["verbs"]) > 0
    # Check first item has required fields
    verb_obj = data2["verbs"][0]
    assert "verb" in verb_obj
    assert "ru" in verb_obj
    assert "entries" in verb_obj
    entries = verb_obj["entries"]
    assert len(entries) > 0
    item = entries[0]
    assert "id" in item
    assert "phrase" in item
    assert "particles" in item
    assert "meaning_ru" in item
    assert "level" in item
    assert "examples" in item

    # Test /phrasal-verbs/search
    r3 = client.get("/api/english/phrasal-verbs/search?q=hold")
    assert r3.status_code == 200
    data3 = r3.json()
    assert "results" in data3

    # Test search with no results
    r4 = client.get("/api/english/phrasal-verbs/search?q=zzz_nonexistent")
    assert r4.status_code == 200
    data4 = r4.json()
    assert "results" in data4
    assert len(data4["results"]) == 0


def test_phrasal_verbs_give_verb() -> None:
    """Test /phrasal-verbs/{verb} for 'give'."""
    r = client.get("/api/english/phrasal-verbs/give")
    assert r.status_code == 200
    data = r.json()
    assert "verbs" in data
    verbs = data["verbs"]
    # All items should have verb="give"
    for verb_obj in verbs:
        assert verb_obj.get("verb") == "give", f"Expected verb=give, got {verb_obj.get('verb')}"
        # Check entries
        for entry in verb_obj.get("entries", []):
            assert "id" in entry
            assert "phrase" in entry
            assert "particles" in entry
            assert "meaning_ru" in entry
            assert "level" in entry
            assert "examples" in entry


def test_phrasal_verbs_search_by_phrase() -> None:
    """Test search by phrase."""
    r = client.get("/api/english/phrasal-verbs/search?q=call back")
    assert r.status_code == 200
    data = r.json()
    assert "results" in data
    assert len(data["results"]) > 0
    # All results should contain "call back" in phrase
    for item in data["results"]:
        phrase = item.get("phrase", "").lower()
        assert "call back" in phrase, \
            f"Expected phrase to contain 'call back', got '{item.get('phrase')}')"


def test_phrasal_verbs_search_by_particles() -> None:
    """Test search by particles - search for 'out' should find entries with 'out' in particles."""
    r = client.get("/api/english/phrasal-verbs/search?q=out")
    assert r.status_code == 200
    data = r.json()
    assert "results" in data
    assert len(data["results"]) > 0
    # At least some results should have "out" in particles (search matches multiple fields)
    has_out_in_particles = any("out" in item.get("particles", []) for item in data["results"])
    assert has_out_in_particles, \
        f"Expected at least one result with 'out' in particles, got {[item.get('particles') for item in data['results']]}"


def test_phrasal_verbs_search_by_meaning() -> None:
    """Test search by meaning (Russian)."""
    r = client.get("/api/english/phrasal-verbs/search?q=отмен")
    assert r.status_code == 200
    data = r.json()
    assert "results" in data
    assert len(data["results"]) > 0
    # All results should have meaning containing "отмен"
    for item in data["results"]:
        meaning = item.get("meaning_ru", "").lower()
        assert "отмен" in meaning, \
            f"Expected meaning to contain 'отмен', got '{meaning}' for {item.get('phrase')})"


def test_phrasal_verbs_empty_search() -> None:
    """Test search with empty query returns empty results."""
    r = client.get("/api/english/phrasal-verbs/search?q=")
    assert r.status_code == 200
    data = r.json()
    assert "results" in data
    assert len(data["results"]) == 0

def test_phrasal_verbs_shared_dataset() -> None:
    """Общая база: 20 глаголов, 152 связки, 34 со скриншотов; ?verb=give — 9."""
    data = client.get("/api/english/phrasal-verbs").json()
    verbs = data["verbs"]
    assert len(verbs) == 20
    assert sum(len(v["entries"]) for v in verbs) == 152
    shots = sum(e.get("source") == "easy_english_academmy" for v in verbs for e in v["entries"])
    assert shots == 34
    give = client.get("/api/english/phrasal-verbs?verb=give").json()["verbs"]
    assert [v["verb"] for v in give] == ["give"] and len(give[0]["entries"]) == 9
