# Parity Mapping: Desktop → Web (Foreign Languages)

Source of truth: desktop in `_desktop_ref/languages/` (Python/Tk) — web in `frontend/src/languages/` (React/TS) + `backend/app/api_language_learning.py`.

Status codes:
- **1:1** — identical behaviour, same data, same flow
- **адаптация** — functionally equivalent, adapted for web (fetch vs files, tabs vs scroll, browser TTS/mic)
- **пробел** — missing on web, reason noted

---

## 1. Main Entry & Navigation

| Desktop (`screen.py`) | Web | Status | Notes |
|---|---|---|---|
| `LanguagesScreen` class, `SUBPAGES = ["overview", "sets", "practice", "reading", "review", "warehouse", "book", "log", "settings", "grammar"]` | `LanguagesPanel.tsx` — root panel, `page` state routes to same 10 pages | 1:1 | Page list identical; web adds `LanguagesOverview` as landing grid |
| `scan_mode` / `WordScanner` integration | `onOpenScanner` prop passed to pages, opens scanner overlay | адаптация | Desktop: own Tk window; Web: modal overlay (same data via `/api/languages/{code}/words/{slug}`) |
| Keyboard shortcuts (arrows, Space, Esc) | Global `keydown` listeners in each page | адаптация | Same keys; web uses `window.addEventListener` |
| Plugin loading (`stamina.languages.core.get_registry()`) | Backend `_plugin(code)` loads same registry read-only | 1:1 | Server-side plugin, web is thin client |

---

## 2. Language Overview (Landing)

| Desktop (`screen.py` → overview subpage) | Web (`LanguagesOverview.tsx`) | Status | Notes |
|---|---|---|---|
| 5 language cards (DE/EN/FR/ES/IT) with flag, native name, progress ring | Grid of 5 `lang-sector` buttons with flag, code, names | 1:1 | Visual parity; web uses CSS rings; en card opens English section |
| Daily goal ring (XP today / goal) | `AccRingMini` component, same calc | 1:1 | `progress.xp.by_day[today]` / `settings.daily_goal` |
| Due cards count, new-per-day | `lang-today-stats` list | 1:1 | Same data from `progress.cards` |
| "Start lesson" / "Quick mission" buttons | `onStartLesson`, `onQuickMission` props | 1:1 | Wired to practice page with source=`due` / `set` |
| Word-of-day (deterministic by date) | `fetchLanguageWordOfDay` → `/api/languages/{code}/word-of-day` | 1:1 | Backend uses `date.today().toordinal() % len(slugs)` same as desktop |
| TTS "voice" button on WOD | `fetch('/api/tts?text=…&lang=…')` | адаптация | Desktop: `pyttsx3`/`edge-tts`; Web: server TTS endpoint |
| "Scan" button on WOD | `onScanWord(wod.word)` | 1:1 | Opens scanner overlay |

---

## 3. Word Sets (Frequency + CEFR)

| Desktop (`words_page.py` → `WordsPage`) | Web (`LanguagesSetsPage.tsx`) | Status | Notes |
|---|---|---|---|
| Two tabs: Frequency sets, CEFR levels | Two tabs: `freq` / `cefr` | 1:1 | |
| Frequency sets from `plugin.freq_sets` (id, name, size) | `/api/languages/{code}/sets` returns same fields + `known`, `pct` | 1:1 | Backend computes `known` from progress |
| CEFR levels from `plugin.cefr_levels` | `/api/languages/{code}/cefr/levels` | 1:1 | |
| Word grid (24 per page, pagination) | `fetchLanguageSetWords` / `fetchLanguageCefrWords` with `offset`/`limit` or `page`/`page_size` | адаптация | Desktop: Tk grid scroll; Web: pagination controls |
| Search filter (`q` parameter) | Same `q` param on both endpoints | 1:1 | |
| Word card: lemma, POS, translation, example, IPA | `renderWordCard` shows same fields | 1:1 | |
| "Known" toggle (★/☆) | `postLanguageKnown` → `/api/languages/{code}/known` | 1:1 | Updates local state optimistically |
| "Scan" button per word | `onOpenScanner(word)` | 1:1 | |
| TTS per word | `speakText(word, lang)` → `/api/tts` | адаптация | Browser TTS via server proxy |
| Sort: unworked first | Backend `course.unworked_first` | 1:1 | |

---

## 4. Practice (Missions)

| Desktop (`screen.py` → practice subpage, `MissionGenerator`) | Web (`LanguagesPracticePage.tsx`) | Status | Notes |
|---|---|---|---|
| Source selector: set / due / mistakes | `<select>` with same 3 options | 1:1 | |
| Session length selector (5/10/20) | Same dropdown | 1:1 | |
| Mission types: `choice` (4 options), `fill` (type answer) | Renders both types identically | 1:1 | |
| Answer checking: exact for choice, lenient for fill (umlaut expansion) | Frontend does simple compare; backend `/practice/answer` records | адаптация | Desktop: `MissionGenerator` builds missions; Web: backend generates via same `MissionGenerator` |
| XP on correct, mistake trail on wrong | Backend `progress.record_attempt` | 1:1 | |
| Keyboard: 1-4 for choice, Enter for fill, arrows nav | `onKeyDown` handles same keys | 1:1 | |
| "Scan word" after answer | `onOpenWord(slug)` | 1:1 | |
| Auto-advance on answer | `nextMission()` after grade | 1:1 | |

---

## 5. Reading Aloud

| Desktop (`reading_page.py` → `ReadingPage`) | Web (`LanguagesReadingPage.tsx`) | Status | Notes |
|---|---|---|---|
| Queue: known words with sentences + A1 slice | `/api/languages/{code}/reading/queue` → `reading_core.card_slugs` + `queue` | 1:1 | Same algorithm ported to backend |
| Card: word, rank, POS, quality slots (filled/goal) | `qualitySlots` state, visual slots row | 1:1 | |
| Sentences per card with translation | `/api/languages/{code}/reading/sentences/{slug}` | 1:1 | |
| TTS: normal / slow (0.7×) | `speakText(text, lang, rate)` | адаптация | Desktop: `pyttsx3` rate; Web: server TTS with rate param |
| Mic: browser SpeechRecognition (3 alternatives) | `speechRecognitionCtor()` + `recognition.start()` | адаптация | Desktop: `vosk`/`whisper` local; Web: browser API |
| Scoring: desktop `score_sentence` (Levenshtein-like) | Frontend quick estimate; **server re-scores** with `alternatives` via `reading_core.score_passage` (same desktop engine) | адаптация | Critical: server uses same algorithm |
| Pass threshold 80% | `PASS_THRESHOLD = 80` constant | 1:1 | |
| Auto-advance 900 ms after pass | `AUTO_ADVANCE_MS = 900` | 1:1 | |
| Keyboard: arrows (card/sentence), Space (mic), Esc (back) | Global `keydown` listener identical | 1:1 | |
| Translation toggle (👁/👁‍🗨) | `showTranslation` state | 1:1 | |

---

## 6. Review (SM-2)

| Desktop (`screen.py` → review subpage, `SM2Scheduler`) | Web (`LanguagesReviewPage.tsx`) | Status | Notes |
|---|---|---|---|
| Due cards from `progress.get_due_cards` | `/api/languages/{code}/review` → same call | 1:1 | |
| Quality slots A–E (word, phrase, translation, audio, self) | `QUALITY_GROUPS` array, visual slots | 1:1 | |
| Grades: Again(0), Hard(3), Good(4), Easy(5) | `GRADES` array, buttons 1-4 keys | 1:1 | |
| SM-2 interval update: `SM2Scheduler.next_interval` | Backend `/review` POST calls `SM2Scheduler.next_interval` | 1:1 | |
| Card removed from queue after grade | Frontend advances index; backend updates card | 1:1 | |
| TTS per sentence (normal/slow) | `speakText` same as reading | адаптация | |
| Mic not used in review (desktop neither) | — | 1:1 | |
| Keyboard: 1-4 for grades, arrows for sentences, Esc back | Same key map | 1:1 | |

---

## 7. Warehouse (Склад)

| Desktop (`screen.py` → warehouse subpage) | Web (`LanguagesWarehousePage.tsx`) | Status | Notes |
|---|---|---|---|
| Due cards list (same as review queue) | `/api/languages/{code}/warehouse` → `progress.get_due_cards` | 1:1 | |
| Search by slug/lemma | `q` param on same endpoint | 1:1 | |
| Word card with interval display | `LangWordRow` includes `interval` from backend | 1:1 | |
| Known toggle | `postLanguageKnown` | 1:1 | |
| Scan button | `onOpenScanner` | 1:1 | |

---

## 8. Grammar

| Desktop (`grammar_page.py` → `GrammarSpread`) | Web (`LanguagesGrammarPage.tsx`) | Status | Notes |
|---|---|---|---|
| Levels A1–C2 with lesson lists | `/api/languages/{code}/grammar/levels` + `/grammar/lessons` | 1:1 | |
| Lesson detail: theory blocks (text, rule, table, example) | `/api/languages/{code}/grammar/lessons/{id}` returns `theory[]`, `examples[]` | 1:1 | Backend builds from plugin engine |
| Tables lazy-loaded | `fetchGrammarTables` on demand | адаптация | Desktop: all in memory; Web: lazy fetch |
| Exercises: choice / fill / transform / reorder | Renders all 4 types with word-bank for reorder | 1:1 | |
| Answer checking: exact for choice, lenient for fill/reorder | Backend `/grammar/check` uses `_accepted_answers` (umlaut expansion, punctuation strip) | 1:1 | Same logic ported |
| Bridge screen (what you'll learn, RU↔DE, trap) | `lessonTab="bridge"` shows `bridge` object from backend | 1:1 | |
| Self-check: 12 random drills from completed lessons | `startSelfCheck` loads from `progress.cards.known` | 1:1 | |
| Progress: lesson worked → green badge | `progress.cards[lessonId].known` drives `completed` flag | 1:1 | |
| Keyboard: arrows nav, Enter check, Esc back | Global listeners in lesson view | 1:1 | |

---

## 9. Settings

| Desktop (`core/progress.py` → `DEFAULT_SETTINGS`) | Web (`LanguagesSettingsPage.tsx`) | Status | Notes |
|---|---|---|---|
| `daily_goal`, `new_per_day`, `reviews_per_day` | Number inputs, same ranges | 1:1 | |
| `autoplay` | Checkbox | 1:1 | |
| `speech_strictness`, `gloss_lang`, `asr`, `self_assess`, `reverse`, `show_tr`, `xp_to_rank`, `rate`, `session_len` | **Missing from UI** (saved via backend but not exposed) | пробел | Backend accepts all keys; web UI only shows 4 settings |
| Persist: `progress.save()` | `postLanguageSettings` → backend updates `progress.data.settings` | 1:1 | |

---

## 10. Log (Журнал)

| Desktop (`screen.py` → log subpage) | Web (`LanguagesLogPage.tsx`) | Status | Notes |
|---|---|---|---|
| Attempts list (timestamp, mode, slug, correct) | `progress.attempts` rendered as list | 1:1 | |
| Filter mistakes button | `onReviewMistakes` → practice with source=`mistakes` | 1:1 | |
| Scan word from log | `onOpenWord(slug)` | 1:1 | |

---

## 11. Book (Книга)

| Desktop | Web (`LanguagesBookPage.tsx`) | Status | Notes |
|---|---|---|---|
| Personal notes/annotations | Placeholder "Coming soon" | пробел | Desktop has notebook; web not implemented |

---

## 12. Scanner / Word Detail

| Desktop (`scanner.py` → `WordScanner`) | Web (overlay via `onOpenScanner`) | Status | Notes |
|---|---|---|---|
| Full word card: lemma, translation, IPA, respelling, POS, rank, CEFR, examples, sentences | `/api/languages/{code}/words/{slug}` returns all fields | 1:1 | |
| TTS button | `fetch('/api/tts')` | адаптация | |
| Mic button (record & compare) | **Missing** | пробел | Desktop has recorder; web overlay only shows detail |
| "Known" toggle | `postLanguageKnown` | 1:1 | |

---

## 13. Progress & Scheduler (Core)

| Desktop (`core/progress.py`, `core/scheduler.py`) | Web (via backend) | Status | Notes |
|---|---|---|---|
| `LanguageProgress` class: `cards`, `words`, `xp`, `settings`, `mistakes` | Backend `load_progress` returns `to_json()` with same structure | 1:1 | |
| `SM2Scheduler.next_interval` | Called in backend `/review` POST | 1:1 | |
| `DEFAULT_SETTINGS` dict | Backend `_coerce_setting` uses same dict for type coercion | 1:1 | |
| Achievements (`ACHIEVEMENTS` dict) | **Not exposed to web** | пробел | Desktop shows badges; web has no achievement UI |

---

## 14. Vocab Access

| Desktop (`core/sqlite_vocab.py`) | Web (backend) | Status | Notes |
|---|---|---|---|
| `load_vocab()`, `get_word()`, `search()`, `get_all_slugs()`, `get_slugs_by_freq_band()`, `get_slugs_by_cefr()` | Backend `_vocab(code)` caches plugin `load_vocab()`; all endpoints use same methods | 1:1 | |

---

## 15. English (en) Special Handling

| Desktop (`_desktop_ref/english/`) | Web | Status | Notes |
|---|---|---|---|
| Murphy grammar, warehouse, verbs, books, thematic | Backend `_sections('en')` adds these sections | 1:1 | English uses same plugin interface via `stamina.languages` registry |
| English reading (Murphy sentences) | `/api/languages/en/reading/...` same endpoints | 1:1 | |

---

## Summary of Gaps (пробелы)

| Area | Missing on Web | Priority |
|---|---|---|
| Settings UI | Only 4 of 14 settings exposed | Medium |
| Achievements | No badge/UI | Low |
| Book page | Placeholder only | Medium |
| Scanner mic | No recording/compare in overlay | Low |
| Offline support | Web requires network | N/A (architectural) |

---

## Adaptation Notes (адаптация)

1. **Tabs vs Scroll** — Desktop uses vertical scroll for grammar theory; Web uses tabs (Theory/Exercises/Bridge) + sidebar. Functionality identical.
2. **Pagination vs Infinite Scroll** — Desktop Tk grid; Web paginated (24/page). Same data, better UX for web.
3. **TTS** — Desktop: local `pyttsx3`/`edge-tts`; Web: server `/api/tts` proxy (avoids browser voice inconsistency).
4. **Speech Recognition** — Desktop: local Vosk/Whisper; Web: browser `SpeechRecognition` (Chrome/Edge). Server re-scores with desktop engine for parity.
5. **Plugin Loading** — Desktop: in-process; Web: backend loads read-only, serves JSON. Zero logic duplication.
6. **Keyboard Shortcuts** — Identical key maps; web uses global listeners per page.
7. **Optimistic UI** — Web updates known/word states immediately, syncs with server; Desktop is single-process so instant.

---

*S0 audit completed. Steps started: S1=done (en added to grid, header + tabs added). This document is the single source of truth for parity decisions in steps S1–S7.*