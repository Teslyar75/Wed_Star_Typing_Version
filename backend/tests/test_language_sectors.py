import os
os.environ["DATABASE_URL"] = "sqlite:///./test_language_sectors.db"

from types import SimpleNamespace
from app.language_overview import build_sectors


class FakeWord:
    def __init__(self, frequency_band: str):
        self.frequency_band = frequency_band


class FakeVocab:
    def __init__(self, slugs_by_band: dict[str, list[str]], words: dict[str, FakeWord | None]):
        self._slugs_by_band = slugs_by_band
        self._words = words

    def get_slugs_by_freq_band(self, freq_id: str) -> list[str]:
        return self._slugs_by_band.get(freq_id, [])

    def get_word(self, slug: str) -> FakeWord | None:
        return self._words.get(slug)


class FakeProgress:
    def __init__(self, cards: dict, words: dict, known_set: set[str], learned_set: set[str]):
        self.data = {"cards": cards, "words": words}
        self._known = known_set
        self._learned = learned_set

    def is_known(self, slug: str) -> bool:
        return slug in self._known

    def is_learned(self, slug: str) -> bool:
        return slug in self._learned


def make_plugin(freq_sets: list[SimpleNamespace]) -> SimpleNamespace:
    return SimpleNamespace(freq_sets=freq_sets)


def test_build_sectors_skips_missing_levels():
    """Levels without a freq set are skipped; order is A1..C2."""
    freq_sets = [
        SimpleNamespace(id="en_a1", size=100, short_code="A1"),
        SimpleNamespace(id="en_b1", size=120, short_code="B1"),
    ]
    plugin = make_plugin(freq_sets)
    vocab = FakeVocab(
        slugs_by_band={"en_a1": ["a1w1", "a1w2"], "en_b1": ["b1w1"]},
        words={
            "a1w1": FakeWord("en_a1"),
            "a1w2": FakeWord("en_a1"),
            "b1w1": FakeWord("en_b1"),
        },
    )
    progress = FakeProgress(cards={}, words={}, known_set=set(), learned_set=set())

    sectors = build_sectors(plugin, vocab, progress)

    assert len(sectors) == 2
    assert sectors[0]["level"] == "A1"
    assert sectors[1]["level"] == "B1"
    assert all(s["level"] in ("A1", "B1") for s in sectors)


def test_build_sectors_total_when_have_gt_zero():
    """total = min(have, size) when slugs exist for the band."""
    freq_sets = [SimpleNamespace(id="en_a1", size=10, short_code="A1")]
    plugin = make_plugin(freq_sets)
    vocab = FakeVocab(
        slugs_by_band={"en_a1": ["w1", "w2", "w3"]},
        words={"w1": FakeWord("en_a1"), "w2": FakeWord("en_a1"), "w3": FakeWord("en_a1")},
    )
    progress = FakeProgress(cards={}, words={}, known_set=set(), learned_set=set())

    sectors = build_sectors(plugin, vocab, progress)

    assert sectors[0]["total"] == 3  # min(3, 10)
    assert sectors[0]["size"] == 10


def test_build_sectors_total_when_have_zero():
    """total = size when have == 0."""
    freq_sets = [SimpleNamespace(id="en_a2", size=25, short_code="A2")]
    plugin = make_plugin(freq_sets)
    vocab = FakeVocab(slugs_by_band={"en_a2": []}, words={})
    progress = FakeProgress(cards={}, words={}, known_set=set(), learned_set=set())

    sectors = build_sectors(plugin, vocab, progress)

    assert sectors[0]["total"] == 25
    assert sectors[0]["size"] == 25


def test_build_sectors_known_counts_cards_and_words():
    """known counts slugs from cards and words where is_known or is_learned, matching band."""
    freq_sets = [SimpleNamespace(id="en_b1", size=50, short_code="B1")]
    plugin = make_plugin(freq_sets)
    vocab = FakeVocab(
        slugs_by_band={"en_b1": ["card1", "word1", "card2", "word2"]},
        words={
            "card1": FakeWord("en_b1"),
            "word1": FakeWord("en_b1"),
            "card2": FakeWord("en_b1"),
            "word2": FakeWord("en_b1"),
        },
    )
    # card1 from cards, word1 from words, both known; card2 learned, word2 unknown
    progress = FakeProgress(
        cards={"card1": {}, "card2": {}},
        words={"word1": {}, "word2": {}},
        known_set={"card1", "word1"},
        learned_set={"card2"},
    )

    sectors = build_sectors(plugin, vocab, progress)

    # known: card1 (known), word1 (known), card2 (learned) = 3; word2 unknown
    assert sectors[0]["known"] == 3


def test_build_sectors_known_excludes_wrong_band_and_missing_word():
    """Word from wrong band and slug with get_word=None are not counted."""
    freq_sets = [SimpleNamespace(id="en_b2", size=30, short_code="B2")]
    plugin = make_plugin(freq_sets)
    vocab = FakeVocab(
        slugs_by_band={"en_b2": ["ok", "wrong_band", "no_word"]},
        words={
            "ok": FakeWord("en_b2"),
            "wrong_band": FakeWord("en_a1"),  # different band
            "no_word": None,  # get_word returns None
        },
    )
    progress = FakeProgress(
        cards={"ok": {}, "wrong_band": {}, "no_word": {}},
        words={},
        known_set={"ok", "wrong_band", "no_word"},
        learned_set=set(),
    )

    sectors = build_sectors(plugin, vocab, progress)

    assert sectors[0]["known"] == 1  # only "ok" matches band and has word


def test_build_sectors_fields_present():
    """Each sector has level, id, code, size, total, known."""
    freq_sets = [SimpleNamespace(id="en_c1", size=200, short_code="C1")]
    plugin = make_plugin(freq_sets)
    vocab = FakeVocab(slugs_by_band={"en_c1": ["w1"]}, words={"w1": FakeWord("en_c1")})
    progress = FakeProgress(cards={}, words={}, known_set=set(), learned_set=set())

    sectors = build_sectors(plugin, vocab, progress)

    s = sectors[0]
    assert set(s.keys()) == {"level", "id", "code", "size", "total", "known"}
    assert s["level"] == "C1"
    assert s["id"] == "en_c1"
    assert s["code"] == "C1"
    assert s["size"] == 200


def test_build_sectors_plugin_without_freq_sets_returns_empty():
    """Plugin without freq_sets attribute returns empty list."""
    plugin = SimpleNamespace()
    vocab = FakeVocab(slugs_by_band={}, words={})
    progress = FakeProgress(cards={}, words={}, known_set=set(), learned_set=set())

    sectors = build_sectors(plugin, vocab, progress)

    assert sectors == []


def test_build_sectors_plugin_with_empty_freq_sets_returns_empty():
    """Plugin with empty freq_sets returns empty list."""
    plugin = make_plugin([])
    vocab = FakeVocab(slugs_by_band={}, words={})
    progress = FakeProgress(cards={}, words={}, known_set=set(), learned_set=set())

    sectors = build_sectors(plugin, vocab, progress)

    assert sectors == []
