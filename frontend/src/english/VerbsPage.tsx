/** Вкладка ГЛАГОЛЫ: 12 времён, Справочник (F2), Портал спряжения (O), сохранение баллов и свайп-сортировка. */
import { useCallback, useEffect, useRef, useState } from "react";
import { t } from "../i18n";
import MicTransmit from "./MicTransmit";
import SpeakButton from "./SpeakButton";
import { passed, scheduleAdvance } from "./speechStd";
import VerbPortalOverlay, { isPortalKey } from "./VerbPortalOverlay";
import VerbReferenceView, { type ConjugationData } from "./VerbReferenceView";
import "./verbsSwipe.css";

export type VerbMark = "" | "known" | "unknown";
type MarkFilter = "all" | "known" | "unknown";

export const VERB_SWIPE_THRESHOLD = 72;
const VERB_MARKS_STORAGE_KEY = "st_verb_marks_v1";

type Verb = {
  lemma: string;
  ru: string;
  v2: string;
  v3: string;
  s: string;
  ing: string;
  ipa: string;
  cefr: string;
  worked?: boolean;
  mark?: VerbMark;
};

type TenseRow = {
  key: string;
  tense: string;
  tense_ru: string;
  hint: string;
  en: string;
  ru: string;
};

function isEditable(el: EventTarget | null): boolean {
  if (!(el instanceof HTMLElement)) return false;
  return ["INPUT", "TEXTAREA", "SELECT"].includes(el.tagName) || el.isContentEditable;
}

function readStoredMarks(): Record<string, "known" | "unknown"> {
  try {
    const raw = localStorage.getItem(VERB_MARKS_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, string>;
    const out: Record<string, "known" | "unknown"> = {};
    for (const [k, v] of Object.entries(parsed)) {
      if (v === "known" || v === "unknown") out[k.toLowerCase()] = v;
    }
    return out;
  } catch {
    return {};
  }
}

function writeStoredMarks(marks: Record<string, "known" | "unknown">): void {
  try {
    localStorage.setItem(VERB_MARKS_STORAGE_KEY, JSON.stringify(marks));
  } catch {
    /* ignore storage errors */
  }
}

type Props = { onDuck?: (on: boolean) => void; ttsRate?: number };

export default function VerbsPage({ onDuck, ttsRate = 1 }: Props) {
  const [q, setQ] = useState("");
  const [list, setList] = useState<Verb[]>([]);
  const [lemma, setLemma] = useState("");
  const [verb, setVerb] = useState<Verb | null>(null);
  const [tenses, setTenses] = useState<TenseRow[]>([]);
  const [si, setSi] = useState(0);
  const [showTr, setShowTr] = useState(true);
  const [holdTr, setHoldTr] = useState(false);
  const [scores, setScores] = useState<Record<string, number>>({});
  const [marks, setMarks] = useState<Record<string, "known" | "unknown">>(() => readStoredMarks());
  const [markFilter, setMarkFilter] = useState<MarkFilter>("all");
  const [dragDx, setDragDx] = useState(0);
  const [dragging, setDragging] = useState(false);
  const [conj, setConj] = useState<ConjugationData | null>(null);
  const [refOpen, setRefOpen] = useState(false);
  const [portalOpen, setPortalOpen] = useState(false);

  const siRef = useRef(0);
  const lemmaRef = useRef("");
  const swipeStartRef = useRef<{ x: number; y: number; locked: boolean; pointerId: number } | null>(null);
  siRef.current = si;
  lemmaRef.current = lemma;

  const loadScores = useCallback(async () => {
    try {
      const r = await fetch("/api/english/verbs/scores", { credentials: "include" });
      if (r.ok) {
        const j = (await r.json()) as { scores?: Record<string, number> };
        if (j.scores) setScores(j.scores);
      }
    } catch {
      /* offline */
    }
  }, []);

  const loadMarks = useCallback(async () => {
    try {
      const r = await fetch("/api/english/verbs/marks", { credentials: "include" });
      if (r.ok) {
        const j = (await r.json()) as { marks?: Record<string, "known" | "unknown"> };
        if (j.marks) {
          setMarks(j.marks);
          writeStoredMarks(j.marks);
        }
      }
    } catch {
      /* offline */
    }
  }, []);

  const loadList = useCallback(
    async (query: string) => {
      const r = await fetch("/api/english/verbs?q=" + encodeURIComponent(query) + "&limit=80", {
        credentials: "include",
      });
      if (!r.ok) return;
      const j = (await r.json()) as { items?: Verb[]; marks?: Record<string, "known" | "unknown"> };
      const items = j.items || [];
      setList(items);
      if (j.marks) {
        setMarks(j.marks);
        writeStoredMarks(j.marks);
      }
      if (!lemma && items[0]) setLemma(items[0].lemma);
    },
    [lemma],
  );

  const loadVerb = useCallback(async (lm: string) => {
    if (!lm) return;
    const r = await fetch("/api/english/verbs/" + encodeURIComponent(lm), { credentials: "include" });
    if (!r.ok) return;
    const j = (await r.json()) as { verb: Verb; tenses: TenseRow[] };
    setVerb(j.verb);
    setTenses(j.tenses || []);
    setSi(0);
    setConj(null);
  }, []);

  const ensureConjugation = useCallback(
    async (lm: string): Promise<ConjugationData | null> => {
      if (!lm) return null;
      if (conj && conj.verb.lemma.toLowerCase() === lm.toLowerCase()) return conj;
      const r = await fetch("/api/english/verbs/" + encodeURIComponent(lm) + "/conjugation", {
        credentials: "include",
      });
      if (!r.ok) return null;
      const j = (await r.json()) as ConjugationData;
      setConj(j);
      return j;
    },
    [conj],
  );

  const saveScore = useCallback(async (lm: string, tenseKey: string, score: number) => {
    const key = `${lm.toLowerCase()}:${tenseKey.toLowerCase()}`;
    setScores((prev) => ({ ...prev, [key]: Math.max(prev[key] ?? 0, Math.round(score)) }));
    try {
      const r = await fetch("/api/english/verbs/score", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ lemma: lm, tense: tenseKey, score: Math.round(score) }),
      });
      if (r.ok) {
        const j = (await r.json()) as { score_key?: string; best_score?: number; passed?: boolean };
        if (j.score_key && typeof j.best_score === "number") {
          setScores((prev) => ({ ...prev, [j.score_key!]: j.best_score! }));
        }
        if (j.passed) window.dispatchEvent(new Event("st-xp"));
      }
    } catch {
      /* offline */
    }
  }, []);

  const visibleList = list.filter((v) => {
    const m = marks[v.lemma.toLowerCase()] ?? v.mark ?? "";
    if (markFilter === "known") return m === "known";
    if (markFilter === "unknown") return m === "unknown";
    return true;
  });

  const knownCount = list.filter((v) => (marks[v.lemma.toLowerCase()] ?? v.mark) === "known").length;
  const unknownCount = list.filter((v) => (marks[v.lemma.toLowerCase()] ?? v.mark) === "unknown").length;

  const setVerbMark = useCallback(
    async (lm: string, mark: VerbMark, advance = false) => {
      const key = lm.toLowerCase();
      setMarks((prev) => {
        const next = { ...prev };
        if (mark === "known" || mark === "unknown") next[key] = mark;
        else delete next[key];
        writeStoredMarks(next);
        return next;
      });
      if (advance && list.length > 1) {
        const pool = visibleList.length > 1 ? visibleList : list;
        const idx = pool.findIndex((v) => v.lemma.toLowerCase() === key);
        const nextItem = pool[(idx + 1) % pool.length];
        if (nextItem && nextItem.lemma !== lm) {
          setLemma(nextItem.lemma);
          setRefOpen(false);
          setPortalOpen(false);
        }
      }
      try {
        const r = await fetch("/api/english/verbs/mark", {
          method: "POST",
          credentials: "include",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ lemma: lm, mark }),
        });
        if (r.ok) {
          const j = (await r.json()) as { marks?: Record<string, "known" | "unknown"> };
          if (j.marks) {
            setMarks(j.marks);
            writeStoredMarks(j.marks);
          }
        }
      } catch {
        /* offline fallback already stored in localStorage */
      }
    },
    [list, visibleList],
  );

  const openRef = useCallback(async () => {
    const lm = lemmaRef.current;
    if (!lm) return;
    const data = await ensureConjugation(lm);
    if (data) {
      setPortalOpen(false);
      setRefOpen(true);
    }
  }, [ensureConjugation]);

  const openPortal = useCallback(async () => {
    const lm = lemmaRef.current;
    if (!lm) return;
    const data = await ensureConjugation(lm);
    if (data) {
      setRefOpen(false);
      setPortalOpen(true);
    }
  }, [ensureConjugation]);

  useEffect(() => {
    void loadScores();
    void loadMarks();
  }, [loadScores, loadMarks]);
  useEffect(() => {
    void loadList(q);
  }, [q, loadList]);
  useEffect(() => {
    if (lemma) void loadVerb(lemma);
  }, [lemma, loadVerb]);

  // Хоткеи: F2 — Справочник, O / Щ — Портал 12 времён, T — удержание перевода, ↑/↓ — времена.
  useEffect(() => {
    if (refOpen || portalOpen) return;
    const onDown = (e: KeyboardEvent) => {
      if (isEditable(e.target)) return;
      if (e.key === "F2") {
        e.preventDefault();
        void openRef();
        return;
      }
      if (isPortalKey(e)) {
        e.preventDefault();
        void openPortal();
        return;
      }
      if (e.code === "KeyT" && !e.ctrlKey && !e.metaKey && !e.altKey) {
        e.preventDefault();
        setHoldTr(true);
        return;
      }
      if (e.key === "ArrowDown" && tenses.length) {
        e.preventDefault();
        setSi((x) => (x + 1) % tenses.length);
      } else if (e.key === "ArrowUp" && tenses.length) {
        e.preventDefault();
        setSi((x) => (x - 1 + tenses.length) % tenses.length);
      }
    };
    const onUp = (e: KeyboardEvent) => {
      if (e.code === "KeyT") setHoldTr(false);
    };
    window.addEventListener("keydown", onDown);
    window.addEventListener("keyup", onUp);
    return () => {
      window.removeEventListener("keydown", onDown);
      window.removeEventListener("keyup", onUp);
    };
  }, [openPortal, openRef, portalOpen, refOpen, tenses.length]);

  const handleSwipeDown = (e: React.PointerEvent<HTMLElement>) => {
    if ((e.target as HTMLElement | null)?.closest("button, input, a, select, textarea")) return;
    swipeStartRef.current = { x: e.clientX, y: e.clientY, locked: false, pointerId: e.pointerId };
    setDragging(true);
  };

  const handleSwipeMove = (e: React.PointerEvent<HTMLElement>) => {
    const st = swipeStartRef.current;
    if (!st || st.pointerId !== e.pointerId) return;
    const dx = e.clientX - st.x;
    const dy = e.clientY - st.y;
    if (!st.locked) {
      if (Math.abs(dx) > 10 && Math.abs(dx) > Math.abs(dy)) {
        st.locked = true;
      } else if (Math.abs(dy) > 10) {
        swipeStartRef.current = null;
        setDragging(false);
        setDragDx(0);
        return;
      }
    }
    if (st.locked) {
      setDragDx(Math.max(-120, Math.min(120, dx)));
    }
  };

  const finishSwipe = (e: React.PointerEvent<HTMLElement>, cancelled = false) => {
    const st = swipeStartRef.current;
    swipeStartRef.current = null;
    setDragging(false);
    if (!st || cancelled || !verb) {
      setDragDx(0);
      return;
    }
    const dx = e.clientX - st.x;
    const dy = e.clientY - st.y;
    setDragDx(0);
    if (Math.abs(dx) > Math.abs(dy)) {
      if (dx > VERB_SWIPE_THRESHOLD) {
        void setVerbMark(verb.lemma, "known", true);
      } else if (dx < -VERB_SWIPE_THRESHOLD) {
        void setVerbMark(verb.lemma, "unknown", true);
      }
    }
  };

  const row = tenses[si];
  const trVisible = showTr || holdTr;
  const doneForVerb = verb
    ? tenses.filter((tn) => (scores[`${verb.lemma.toLowerCase()}:${tn.key}`] ?? 0) >= 80).length
    : 0;
  const currentMark: VerbMark = verb ? (marks[verb.lemma.toLowerCase()] ?? verb.mark ?? "") : "";
  const swipeDirClass = dragDx > 20 ? " swipe-right" : dragDx < -20 ? " swipe-left" : "";

  return (
    <div className="en-verbs">
      <aside className="en-verbs-list">
        <input
          className="en-sm-search"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder={t("en_scan_ph")}
        />
        <div className="en-verbs-filters" role="tablist" aria-label="Сортировка глаголов">
          <button
            type="button"
            className={"en-verbs-filter" + (markFilter === "all" ? " on" : "")}
            onClick={() => setMarkFilter("all")}
          >
            Все ({list.length})
          </button>
          <button
            type="button"
            className={"en-verbs-filter" + (markFilter === "known" ? " on" : "")}
            onClick={() => setMarkFilter("known")}
          >
            ✓ {knownCount}
          </button>
          <button
            type="button"
            className={"en-verbs-filter" + (markFilter === "unknown" ? " on" : "")}
            onClick={() => setMarkFilter("unknown")}
          >
            ✗ {unknownCount}
          </button>
        </div>
        <div className="en-verbs-scroll">
          {visibleList.map((v) => {
            const vm = marks[v.lemma.toLowerCase()] ?? v.mark ?? "";
            return (
              <button
                key={v.lemma}
                type="button"
                className={
                  "en-verbs-item" +
                  (v.lemma === lemma ? " on" : "") +
                  (v.worked ? " ok" : "") +
                  (vm === "known" ? " is-known" : vm === "unknown" ? " is-unknown" : "")
                }
                onClick={() => {
                  setLemma(v.lemma);
                  setRefOpen(false);
                  setPortalOpen(false);
                }}
              >
                <b>
                  {vm === "known" ? <span className="en-verbs-mark-tag known">✓</span> : null}
                  {vm === "unknown" ? <span className="en-verbs-mark-tag unknown">✗</span> : null}
                  {v.lemma}
                </b>
                <span className="muted">{v.ru}</span>
              </button>
            );
          })}
        </div>
      </aside>
      <div className="en-verbs-main">
        {refOpen && conj ? (
          <VerbReferenceView
            data={conj}
            scores={scores}
            ttsRate={ttsRate}
            onDuck={onDuck}
            onScore={(lm, tk, sc) => void saveScore(lm, tk, sc)}
            onClose={() => setRefOpen(false)}
          />
        ) : verb ? (
          <>
            <header
              data-testid="verb-swipe-card"
              className={
                "en-verbs-head en-verbs-swipe" +
                (dragging ? " dragging" : "") +
                (currentMark === "known" ? " is-known" : currentMark === "unknown" ? " is-unknown" : "") +
                swipeDirClass
              }
              style={dragDx ? { transform: `translateX(${dragDx}px)` } : undefined}
              onPointerDown={handleSwipeDown}
              onPointerMove={handleSwipeMove}
              onPointerUp={(e) => finishSwipe(e, false)}
              onPointerCancel={(e) => finishSwipe(e, true)}
              title="Свайп вправо — Знаю, свайп влево — Не знаю"
            >
              {dragDx > 20 ? <span className="en-verbs-swipe-hint known">ЗНАЮ →</span> : null}
              {dragDx < -20 ? <span className="en-verbs-swipe-hint unknown">← НЕ ЗНАЮ</span> : null}
              <div>
                <h3>
                  {verb.lemma} {verb.ipa}
                </h3>
                <p className="muted">
                  {verb.ru} · {verb.v2} · {verb.v3} · {verb.ing} · пройдено {doneForVerb}/{tenses.length || 12}
                </p>
              </div>
              <div className="bridge-actions">
                <button
                  type="button"
                  data-testid="verb-mark-known"
                  className={"en-sm-chip" + (currentMark === "known" ? " on is-known-btn" : "")}
                  onClick={() => void setVerbMark(verb.lemma, currentMark === "known" ? "" : "known", false)}
                >
                  ✓ Знаю
                </button>
                <button
                  type="button"
                  data-testid="verb-mark-unknown"
                  className={"en-sm-chip" + (currentMark === "unknown" ? " on is-unknown-btn" : "")}
                  onClick={() => void setVerbMark(verb.lemma, currentMark === "unknown" ? "" : "unknown", false)}
                >
                  ✗ Не знаю
                </button>
                <SpeakButton text={verb.lemma} lang="en-US" rate={ttsRate} onDuck={onDuck} className="en-sm-chip" label="🔊 Слово" />
                <button
                  type="button"
                  className="en-sm-chip"
                  onClick={() => list.length && setLemma(list[Math.floor(Math.random() * list.length)].lemma)}
                >
                  {t("en_verbs_random")}
                </button>
                <button
                  type="button"
                  className={"en-sm-chip" + (showTr ? " on" : "")}
                  onClick={() => setShowTr((x) => !x)}
                >
                  {t("en_verbs_tr")}
                </button>
                <button type="button" className="en-sm-chip" onClick={() => void openRef()}>
                  Справочник (F2)
                </button>
                <button type="button" className="en-sm-chip on" onClick={() => void openPortal()}>
                  Портал 12 времён (O)
                </button>
              </div>
            </header>
            <div className="en-verbs-tenses">
              {tenses.map((tn, idx) => {
                const sc = scores[`${verb.lemma.toLowerCase()}:${tn.key}`];
                const ok = sc != null && sc >= 80;
                return (
                  <button
                    key={tn.key}
                    type="button"
                    className={"en-verbs-tense" + (idx === si ? " on" : "") + (ok ? " ok" : "")}
                    onClick={() => setSi(idx)}
                  >
                    <span className="ens-code">
                      {String(idx + 1).padStart(2, "0")}
                      {sc != null ? ` · ${ok ? "✓ " : ""}${sc}%` : ""}
                    </span>
                    <b>{tn.tense}</b>
                    <span>{tn.en}</span>
                    {trVisible && tn.ru ? <span className="muted">{tn.ru}</span> : null}
                  </button>
                );
              })}
            </div>
            {row ? (
              <div className="en-verbs-check">
                <p className="en-sc-sent">{row.en}</p>
                {trVisible && row.ru ? <p className="muted">{row.ru}</p> : null}
                <div className="bridge-actions">
                  <SpeakButton
                    text={row.en}
                    lang="en-US"
                    rate={ttsRate}
                    onDuck={onDuck}
                    className="en-sm-chip"
                    label={"🔊 " + t("voice")}
                  />
                  <span className="muted">F2 справочник · O портал · ↑/↓ время · T перевод · свайп ←/→</span>
                </div>
                <MicTransmit
                  expected={row.en}
                  targetWord={verb.lemma}
                  onDuck={onDuck}
                  onResult={(score) => {
                    void saveScore(verb.lemma, row.key, score);
                    if (!passed(score) || tenses.length < 2) return;
                    const hereL = lemma;
                    const hereSi = si;
                    scheduleAdvance(
                      () => setSi((x) => (x + 1) % tenses.length),
                      () => lemmaRef.current === hereL && siRef.current === hereSi,
                    );
                  }}
                />
              </div>
            ) : null}
          </>
        ) : (
          <p className="muted">{t("en_cefr_preparing")}</p>
        )}
      </div>

      {portalOpen && conj && (
        <VerbPortalOverlay
          data={conj}
          scores={scores}
          ttsRate={ttsRate}
          onDuck={onDuck}
          onScore={(lm, tk, sc) => void saveScore(lm, tk, sc)}
          onClose={() => setPortalOpen(false)}
        />
      )}
    </div>
  );
}
