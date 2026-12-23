/* Фразовые глаголы: слева ☰ список 20 базовых глаголов, справа карточки связок.
   Данные — общая база (десктоп stamina/english/data/phrasal_verbs.json) через
   GET /api/english/phrasal-verbs. ⛶ — «Экран», как у GrammarPage.
   Карточка с фиксированной высотой: сверху EN фраза + резервная строка перевода,
   снизу RU/UI пример + резервная строка EN оригинала. Удержание 💡 открывает скрытые строки
   без скачка высоты. 🎤 проверяет example.en через MicTransmit. Чекбокс «Знаю» + зелёная рамка. */
import { useEffect, useMemo, useState } from "react";
import { t } from "../i18n";
import MicTransmit from "./MicTransmit";
import SpeakButton from "./SpeakButton";
import Tr from "../i18n/lazyTr";

export type PhrasalExample = { en: string; ru: string };
export type PhrasalEntry = {
  id: string;
  phrase: string;
  particles: string[];
  meaning_ru: string;
  level: string;
  examples: PhrasalExample[];
  source?: string;
};
export type PhrasalVerb = { verb: string; ru: string; entries: PhrasalEntry[] };

const LEVELS = ["A1", "A2", "B1", "B2", "C1", "C2"];
const KNOWN_STORAGE_KEY = "st_phrasal_known_v1";
const REPS_STORAGE_KEY = "st_phrasal_reps_v1";
const REP_TARGET_STORAGE_KEY = "st_phrasal_rep_target_v1";
export const REP_TARGETS = [5, 10, 15, 20] as const;
export const REP_THRESHOLD = 80;

export function shouldCountRep(score: number): boolean {
  return score > REP_THRESHOLD;
}

function readLocalReps(): Record<string, number> {
  try {
    if (typeof window === "undefined" || !window.localStorage) return {};
    const raw = window.localStorage.getItem(REPS_STORAGE_KEY);
    const obj = raw ? JSON.parse(raw) : {};
    return obj && typeof obj === "object" ? obj : {};
  } catch {
    return {};
  }
}

function writeLocalReps(reps: Record<string, number>): void {
  try {
    if (typeof window === "undefined" || !window.localStorage) return;
    window.localStorage.setItem(REPS_STORAGE_KEY, JSON.stringify(reps));
  } catch {}
}

function readLocalRepTarget(): number {
  try {
    if (typeof window === "undefined" || !window.localStorage) return 5;
    const n = Number(window.localStorage.getItem(REP_TARGET_STORAGE_KEY));
    return (REP_TARGETS as readonly number[]).includes(n) ? n : 5;
  } catch {
    return 5;
  }
}

function writeLocalRepTarget(target: number): void {
  try {
    if (typeof window === "undefined" || !window.localStorage) return;
    window.localStorage.setItem(REP_TARGET_STORAGE_KEY, String(target));
  } catch {}
}

function readLocalKnown(): string[] {
  try {
    if (typeof window === "undefined" || !window.localStorage) return [];
    const raw = window.localStorage.getItem(KNOWN_STORAGE_KEY);
    const arr = raw ? JSON.parse(raw) : [];
    return Array.isArray(arr) ? arr.filter((x): x is string => typeof x === "string") : [];
  } catch {
    return [];
  }
}

function writeLocalKnown(ids: Set<string>): void {
  try {
    if (typeof window === "undefined" || !window.localStorage) return;
    window.localStorage.setItem(KNOWN_STORAGE_KEY, JSON.stringify(Array.from(ids).sort()));
  } catch {
    // ignore storage quota/availability errors
  }
}

/** Поиск — по всем глаголам; без поиска — связки выбранного; плюс фильтр уровня. */
export function visibleEntries(verbs: PhrasalVerb[], verb: string | null, query: string, level: string | null): PhrasalEntry[] {
  const q = query.trim().toLowerCase();
  let items: PhrasalEntry[];
  if (q) {
    items = verbs.flatMap((v) => v.entries).filter((e) =>
      e.phrase.toLowerCase().includes(q) ||
      e.meaning_ru.toLowerCase().includes(q) ||
      e.particles.some((p) => p.toLowerCase().includes(q)) ||
      e.examples.some((x) => x.en.toLowerCase().includes(q) || x.ru.toLowerCase().includes(q)));
  } else {
    items = verbs.find((v) => v.verb === verb)?.entries ?? verbs.flatMap((v) => v.entries);
  }
  return level ? items.filter((e) => e.level === level) : items;
}

export function micTargetText(e: PhrasalEntry): string {
  return e.examples[0]?.en || e.phrase.split(" / ")[0];
}

function Phrase({ e }: { e: PhrasalEntry }) {
  const parts = new Set(e.particles);
  return (
    <span className="en-phrasal-phrase">
      {e.phrase.split(" ").map((w, i) => (
        <span key={i} className={parts.has(w) ? "en-phrasal-particle" : undefined}>{i ? " " : ""}{w}</span>
      ))}
    </span>
  );
}

export default function PhrasalVerbsPage() {
  const [verbs, setVerbs] = useState<PhrasalVerb[]>([]);
  const [state, setState] = useState<"loading" | "ok" | "error">("loading");
  const [verb, setVerb] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [level, setLevel] = useState<string | null>(null);
  const [menuOpen, setMenuOpen] = useState(() => typeof window === "undefined" || window.innerWidth > 720);
  const [focusMode, setFocusMode] = useState(false);
  const [hideRu, setHideRu] = useState(true);
  const [holdingId, setHoldingId] = useState<string | null>(null);
  const [activeMicId, setActiveMicId] = useState<string | null>(null);
  const [scores, setScores] = useState<Record<string, number>>({});
  const [knownIds, setKnownIds] = useState<Set<string>>(() => new Set(readLocalKnown()));
  const [reps, setReps] = useState<Record<string, number>>(() => readLocalReps());
  const [repTarget, setRepTarget] = useState<number>(() => readLocalRepTarget());

  useEffect(() => {
    let alive = true;
    fetch("/api/english/phrasal-verbs", { credentials: "include" })
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then((d: { verbs?: PhrasalVerb[]; known_ids?: string[]; reps?: Record<string, number>; rep_target?: number }) => {
        if (!alive) return;
        const list = Array.isArray(d.verbs) ? d.verbs : [];
        setVerbs(list);
        setVerb(list[0]?.verb ?? null);
        if (Array.isArray(d.known_ids)) {
          const merged = new Set([...readLocalKnown(), ...d.known_ids]);
          setKnownIds(merged);
          writeLocalKnown(merged);
        }
        if (d.reps && typeof d.reps === "object") {
          const mergedReps: Record<string, number> = { ...readLocalReps() };
          for (const [k, v] of Object.entries(d.reps)) {
            mergedReps[k] = Math.max(mergedReps[k] ?? 0, Number(v) || 0);
          }
          setReps(mergedReps);
          writeLocalReps(mergedReps);
        }
        if (typeof d.rep_target === "number" && (REP_TARGETS as readonly number[]).includes(d.rep_target)) {
          setRepTarget(d.rep_target);
          writeLocalRepTarget(d.rep_target);
        }
        setState("ok");
      })
      .catch(() => alive && setState("error"));
    return () => { alive = false; };
  }, []);

  /* «ЭКРАН»: как у грамматики — выход кнопкой, Esc или O. */
  useEffect(() => {
    if (!focusMode) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" || e.key.toLowerCase() === "o" || e.key.toLowerCase() === "щ") {
        e.preventDefault();
        e.stopPropagation();
        setFocusMode(false);
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [focusMode]);

  const items = useMemo(() => visibleEntries(verbs, verb, query, level), [verbs, verb, query, level]);
  const cur = verbs.find((v) => v.verb === verb);
  /* Общая нижняя панель микрофона (как на десктопе): работает с активной карточкой.
     По умолчанию активна первая видимая; если выбранная скрыта фильтром — снова первая. */
  const activeEntry = items.find((e) => e.id === activeMicId) ?? items[0] ?? null;
  const activeId = activeEntry?.id ?? null;
  const selectEntry = (id: string) => setActiveMicId(id);

  const selectVerb = (v: string) => {
    setVerb(v);
    setQuery("");
    setHoldingId(null);
    setActiveMicId(null);
  };

  const toggleKnown = (entryId: string, nextKnown: boolean) => {
    setKnownIds((prev) => {
      const next = new Set(prev);
      if (nextKnown) next.add(entryId);
      else next.delete(entryId);
      writeLocalKnown(next);
      return next;
    });
    void fetch("/api/english/phrasal-verbs/known", {
      method: "POST",
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ entry_id: entryId, known: nextKnown }),
    }).catch(() => undefined);
  };

  const changeRepTarget = (nextTarget: number) => {
    setRepTarget(nextTarget);
    writeLocalRepTarget(nextTarget);
    void fetch("/api/english/phrasal-verbs/rep-target", {
      method: "POST",
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ target: nextTarget }),
    }).catch(() => undefined);
  };

  const recordRepAttempt = (entryId: string, score: number) => {
    if (!shouldCountRep(score)) return;
    setReps((prev) => {
      const next = { ...prev, [entryId]: (prev[entryId] ?? 0) + 1 };
      writeLocalReps(next);
      return next;
    });
    void fetch("/api/english/phrasal-verbs/reps", {
      method: "POST",
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ entry_id: entryId, score }),
    }).catch(() => undefined);
  };

  const hideLabel = t("en_phrasal_hide_ru");
  const hideRuText = hideLabel && hideLabel !== "en_phrasal_hide_ru" ? hideLabel : "Скрыть перевод";
  const knownLabel = t("en_phrasal_known");
  const knownText = knownLabel && knownLabel !== "en_phrasal_known" ? knownLabel : "Знаю";

  return (
    <div className={"en-phrasal-verbs" + (focusMode ? " is-focus" : "") + (menuOpen ? "" : " is-menu-closed")} data-testid="phrasal-page">
      <div className="en-phrasal-toolbar">
        <button
          type="button"
          className={"hud-btn" + (menuOpen ? " on" : "")}
          data-phrasal-burger
          aria-pressed={menuOpen}
          onClick={() => setMenuOpen((o) => !o)}
        >
          ☰ {t("en_phrasal_verbs_menu")}
        </button>
        <h3 className="en-phrasal-title">{t("en_phrasal_tab")}</h3>
        <button
          type="button"
          className="hud-btn gram-screen-btn en-phrasal-screen-btn"
          data-phrasal-screen
          aria-pressed={focusMode}
          title={t("en_gram_screen_hint")}
          onClick={() => setFocusMode((on) => !on)}
        >
          {focusMode ? t("en_gram_screen_exit") : "⛶"}
        </button>
        {cur && !query.trim() && <span className="en-phrasal-current">· {cur.verb.toUpperCase()} — {cur.ru}</span>}
        <label className="en-phrasal-hide-ru">
          <input
            type="checkbox"
            data-phrasal-hide-ru
            checked={hideRu}
            onChange={(e) => setHideRu(e.target.checked)}
          />
          <span>{hideRuText}</span>
        </label>
        <div className="en-phrasal-rep-targets" role="group" aria-label="Повторы">
          <span className="muted en-phrasal-rep-label">Повторы:</span>
          {REP_TARGETS.map((n) => (
            <button
              key={n}
              type="button"
              className={"hud-btn" + (repTarget === n ? " amber" : "")}
              data-phrasal-rep-target={n}
              aria-pressed={repTarget === n}
              onClick={() => changeRepTarget(n)}
            >
              {n}
            </button>
          ))}
        </div>
        <div className="en-phrasal-levels">
          {[null, ...LEVELS].map((code) => (
            <button
              key={code ?? "all"}
              type="button"
              className={"hud-btn" + (level === code ? " amber" : "")}
              data-phrasal-level={code ?? "all"}
              onClick={() => setLevel(code)}
            >
              {code ?? t("en_phrasal_all")}
            </button>
          ))}
        </div>
      </div>
      <input
        className="en-sm-search en-phrasal-search"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        placeholder={t("en_phrasal_search")}
        aria-label={t("en_phrasal_search")}
      />
      {state === "loading" && <p className="muted">…</p>}
      {state === "error" && <p className="muted">{t("en_phrasal_error")}</p>}
      {state === "ok" && (
        <div className="en-verbs en-phrasal-grid">
          <aside className="en-verbs-list en-phrasal-sidebar">
            <p className="muted">{t("en_phrasal_base")} ({verbs.length})</p>
            <div className="en-verbs-scroll">
              {verbs.map((v) => {
                const knownCount = v.entries.filter((en) => knownIds.has(en.id)).length;
                const totalCount = v.entries.length;
                const allDone = totalCount > 0 && knownCount >= totalCount;
                return (
                  <button
                    key={v.verb}
                    type="button"
                    className={"en-verbs-item" + (v.verb === verb ? " on" : "") + (allDone ? " is-done" : knownCount > 0 ? " is-partial" : "")}
                    data-phrasal-verb={v.verb}
                    onClick={() => selectVerb(v.verb)}
                  >
                    <span>
                      {v.verb === verb ? "› " : ""}
                      {allDone ? "✓ " : knownCount > 0 ? "• " : ""}
                      {v.verb} · <span className="muted"><Tr text={v.ru} /></span>
                    </span>
                    <span className={knownCount > 0 ? "en-phrasal-verb-progress" : "muted"} data-phrasal-verb-progress={v.verb}>
                      {knownCount > 0 ? knownCount + "/" + totalCount : totalCount}
                    </span>
                  </button>
                );
              })}
            </div>
          </aside>
          <section className="en-verbs-main en-phrasal-main">
            <header className="en-verbs-head">
              <h3>{query.trim() ? "«" + query.trim() + "»" : cur ? <>{cur.verb} — <Tr text={cur.ru} /></> : ""}</h3>
              <span className="muted" data-phrasal-count>{String(t("en_phrasal_count") || "{0}").replace("{0}", String(items.length))}</span>
            </header>
            <div className="en-phrasal-cards">
              {items.length === 0 && <p className="muted">{t("en_phrasal_empty")}</p>}
              {items.map((e) => {
                const isHolding = holdingId === e.id;
                const revealed = !hideRu || isHolding;
                const isActive = activeId === e.id;
                const isKnown = knownIds.has(e.id);
                const best = scores[e.id];
                const repCount = reps[e.id] ?? 0;
                const repDone = repCount >= repTarget;
                const basePhrase = e.phrase.split(" / ")[0];
                
                const releaseHint = () => setHoldingId((curId) => (curId === e.id ? null : curId));
                return (
                  <article
                    key={e.id}
                    className={"en-phrasal-card" + (isActive ? " is-active" : "") + (isKnown ? " is-known" : "")}
                    data-phrasal-entry={e.id}
                    data-phrasal-active={isActive ? "1" : undefined}
                    onClick={() => selectEntry(e.id)}
                  >
                    <div className="en-phrasal-card-head">
                      <Phrase e={e} />
                      <span className="en-phrasal-badge">{e.level}</span>
                      {best != null && (
                        <span
                          className={"en-phrasal-score" + (best >= 80 ? " ok" : best >= 60 ? " mid" : " low")}
                          data-phrasal-score={e.id}
                        >
                          {best}%
                        </span>
                      )}
                      <div className="en-phrasal-card-actions">
                        <span
                          className={"en-phrasal-rep-badge" + (repDone ? " is-done" : repCount > 0 ? " is-progress" : "")}
                          data-phrasal-rep={e.id}
                          title="Качественные повторения (>80%)"
                        >
                          {repDone ? "✓ " : ""}{repCount}/{repTarget}
                        </span>
                        <label className={"en-phrasal-known-cb" + (isKnown ? " is-known" : "")}>
                          <input
                            type="checkbox"
                            data-phrasal-known={e.id}
                            checked={isKnown}
                            onChange={(ev) => toggleKnown(e.id, ev.target.checked)}
                          />
                          <span>{knownText}</span>
                        </label>
                        <button
                          type="button"
                          className={"hud-btn en-sm-chip" + (isActive ? " on" : "")}
                          data-phrasal-mic={e.id}
                          aria-pressed={isActive}
                          title="Проверить произношение (нижняя панель)"
                          onClick={(ev) => { ev.stopPropagation(); selectEntry(e.id); }}
                        >
                          🎤
                        </button>
                        <button
                          type="button"
                          className={"hud-btn en-sm-chip en-phrasal-hint-btn" + (isHolding ? " amber" : "")}
                          data-phrasal-hint={e.id}
                          aria-pressed={isHolding}
                          title="Удерживать для подсказки"
                          onPointerDown={() => setHoldingId(e.id)}
                          onPointerUp={releaseHint}
                          onPointerLeave={releaseHint}
                          onPointerCancel={releaseHint}
                          onKeyDown={(ev) => { if (ev.key === " " || ev.key === "Enter") { ev.preventDefault(); setHoldingId(e.id); } }}
                          onKeyUp={(ev) => { if (ev.key === " " || ev.key === "Enter") { ev.preventDefault(); releaseHint(); } }}
                        >
                          💡
                        </button>
                        <SpeakButton text={basePhrase} lang="en-US" className="en-sm-chip" label="🔊" />
                      </div>
                    </div>

                    {/* Зарезервированная строка под фразовым глаголом: перевод */}
                    <p
                      className={"en-phrasal-meaning en-phrasal-slot" + (revealed ? "" : " is-hidden") + (isHolding ? " is-hinting" : "")}
                      data-phrasal-ru={e.id}
                      aria-hidden={!revealed}
                    >
                      <Tr text={e.meaning_ru} />
                    </p>

                    {/* Нижняя часть: пример на языке интерфейса + резервная строка EN оригинала */}
                    {e.examples.map((x) => (
                      <div key={x.en} className="en-phrasal-example">
                        <div className="en-phrasal-example-body">
                          <div className="en-phrasal-ui-ex" data-phrasal-ex-ru={e.id}><Tr text={x.ru} /></div>
                          <div
                            className={"en-phrasal-en en-phrasal-slot" + (revealed ? "" : " is-hidden") + (isHolding ? " is-hinting" : "")}
                            data-phrasal-ex-en={e.id}
                            aria-hidden={!revealed}
                          >
                            {x.en}
                          </div>
                        </div>
                        <SpeakButton text={x.en} lang="en-US" className="en-sm-chip" label="🔊" />
                      </div>
                    ))}

                  </article>
                );
              })}
            </div>
            {/* Единый блок проверки произношения внизу правой панели — как на десктопе (SpeechCheck) */}
            <div
              className="en-phrasal-bottom-mic"
              data-phrasal-bottom-mic
              data-phrasal-active={activeId ?? ""}
              data-phrasal-expected={activeEntry ? micTargetText(activeEntry) : ""}
            >
              <div className="en-phrasal-bottom-info">
                <span className="en-phrasal-bottom-mic-icon" aria-hidden>🎤</span>
                {activeEntry ? (
                  <>
                    <span className="en-phrasal-bottom-phrase" data-phrasal-bottom-phrase>{activeEntry.phrase}</span>
                    <span className="muted en-phrasal-bottom-target" data-phrasal-bottom-target>
                      Произнесите: {micTargetText(activeEntry)}
                    </span>
                    {scores[activeEntry.id] != null && (
                      <span
                        className={"en-phrasal-score" + (scores[activeEntry.id] >= 80 ? " ok" : scores[activeEntry.id] >= 60 ? " mid" : " low")}
                        data-phrasal-bottom-score
                      >
                        {scores[activeEntry.id]}%
                      </span>
                    )}
                    <span
                      className={"en-phrasal-rep-badge" + ((reps[activeEntry.id] ?? 0) >= repTarget ? " is-done" : "")}
                      data-phrasal-bottom-rep
                    >
                      {(reps[activeEntry.id] ?? 0) >= repTarget ? "✓ " : ""}{reps[activeEntry.id] ?? 0}/{repTarget}
                    </span>
                  </>
                ) : (
                  <span className="muted">Выберите карточку и проверьте произношение.</span>
                )}
              </div>
              {activeEntry && (
                <MicTransmit
                  key={activeEntry.id}
                  expected={micTargetText(activeEntry)}
                  targetWord={activeEntry.phrase.split(" / ")[0]}
                  mode="sentence"
                  onResult={(score) => {
                    const id = activeEntry.id;
                    setScores((prev) => ({ ...prev, [id]: Math.max(prev[id] ?? 0, score) }));
                    recordRepAttempt(id, score);
                  }}
                />
              )}
            </div>
          </section>
        </div>
      )}
    </div>
  );
}
