/* Фразовые глаголы: слева ☰ список 20 базовых глаголов, справа карточки связок.
   Данные — общая база (десктоп stamina/english/data/phrasal_verbs.json) через
   GET /api/english/phrasal-verbs. ⛶ — «Экран», как у GrammarPage.
   На карточках — сканер произношения (MicTransmit), подсказка 💡 и чекбокс «Скрыть перевод». */
import { useEffect, useMemo, useState } from "react";
import { t } from "../i18n";
import MicTransmit from "./MicTransmit";
import SpeakButton from "./SpeakButton";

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
  const [peekedIds, setPeekedIds] = useState<Set<string>>(() => new Set());
  const [activeMicId, setActiveMicId] = useState<string | null>(null);
  const [scores, setScores] = useState<Record<string, number>>({});

  useEffect(() => {
    let alive = true;
    fetch("/api/english/phrasal-verbs", { credentials: "include" })
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then((d: { verbs?: PhrasalVerb[] }) => {
        if (!alive) return;
        const list = Array.isArray(d.verbs) ? d.verbs : [];
        setVerbs(list);
        setVerb(list[0]?.verb ?? null);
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

  const togglePeek = (id: string) => {
    setPeekedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const selectVerb = (v: string) => {
    setVerb(v);
    setQuery("");
    setPeekedIds(new Set());
    setActiveMicId(null);
  };

  const hideLabel = t("en_phrasal_hide_ru");
  const hideRuText = hideLabel && hideLabel !== "en_phrasal_hide_ru" ? hideLabel : "Скрыть перевод";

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
              {verbs.map((v) => (
                <button
                  key={v.verb}
                  type="button"
                  className={"en-verbs-item" + (v.verb === verb ? " on" : "")}
                  data-phrasal-verb={v.verb}
                  onClick={() => selectVerb(v.verb)}
                >
                  <span>{v.verb === verb ? "› " : ""}{v.verb} · <span className="muted">{v.ru}</span></span>
                  <span className="muted">{v.entries.length}</span>
                </button>
              ))}
            </div>
          </aside>
          <section className="en-verbs-main en-phrasal-main">
            <header className="en-verbs-head">
              <h3>{query.trim() ? "«" + query.trim() + "»" : cur ? cur.verb + " — " + cur.ru : ""}</h3>
              <span className="muted" data-phrasal-count>{String(t("en_phrasal_count") || "{0}").replace("{0}", String(items.length))}</span>
            </header>
            <div className="en-phrasal-cards">
              {items.length === 0 && <p className="muted">{t("en_phrasal_empty")}</p>}
              {items.map((e) => {
                const isPeeked = peekedIds.has(e.id);
                const showRu = !hideRu || isPeeked;
                const isMicOpen = activeMicId === e.id;
                const best = scores[e.id];
                const basePhrase = e.phrase.split(" / ")[0];
                const targetText = e.examples[0]?.en || basePhrase;
                return (
                  <article key={e.id} className={"en-phrasal-card" + (isMicOpen ? " is-active" : "")} data-phrasal-entry={e.id}>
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
                        <button
                          type="button"
                          className={"hud-btn en-sm-chip" + (isMicOpen ? " on" : "")}
                          data-phrasal-mic={e.id}
                          aria-pressed={isMicOpen}
                          title="Проверить произношение"
                          onClick={() => setActiveMicId((curId) => (curId === e.id ? null : e.id))}
                        >
                          🎤
                        </button>
                        <button
                          type="button"
                          className={"hud-btn en-sm-chip" + (isPeeked ? " amber" : "")}
                          data-phrasal-hint={e.id}
                          aria-pressed={isPeeked}
                          title="Подсказка"
                          onClick={() => togglePeek(e.id)}
                        >
                          💡
                        </button>
                        <SpeakButton text={basePhrase} lang="en-US" className="en-sm-chip" label="🔊" />
                      </div>
                    </div>
                    {isPeeked && (
                      <div className="en-phrasal-hint-box" data-phrasal-hint-box={e.id}>
                        <strong>💡 {e.phrase}</strong>
                        {e.examples[0]?.en ? <span> · {e.examples[0].en}</span> : null}
                      </div>
                    )}
                    {showRu && <p className="en-phrasal-meaning" data-phrasal-ru={e.id}>{e.meaning_ru}</p>}
                    {e.examples.map((x) => (
                      <div key={x.en} className="en-phrasal-example">
                        <div>
                          <div className="en-phrasal-en">{x.en}</div>
                          {showRu && x.ru && <div className="muted" data-phrasal-ex-ru={e.id}>{x.ru}</div>}
                        </div>
                        <SpeakButton text={x.en} lang="en-US" className="en-sm-chip" label="🔊" />
                      </div>
                    ))}
                    {isMicOpen && (
                      <div className="en-phrasal-scanner" data-phrasal-scanner={e.id}>
                        <MicTransmit
                          expected={targetText}
                          targetWord={basePhrase}
                          mode="sentence"
                          onResult={(score) =>
                            setScores((prev) => ({
                              ...prev,
                              [e.id]: Math.max(prev[e.id] ?? 0, score),
                            }))
                          }
                        />
                      </div>
                    )}
                  </article>
                );
              })}
            </div>
          </section>
        </div>
      )}
    </div>
  );
}
