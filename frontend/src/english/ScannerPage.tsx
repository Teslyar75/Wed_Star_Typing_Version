/** СКАНЕР ОБЪЕКТА — порт stamina/english/pages_main.ScannerPage (compact). */
import { useCallback, useEffect, useRef, useState } from "react";
import { t } from "../i18n";
import { isAbortError } from "../shell/requestEpoch";
import MatchReadout from "./MatchReadout";
import MicTransmit, { type MatchInfo } from "./MicTransmit";
import SpeakButton from "./SpeakButton";
import { passed, scheduleAdvance } from "./speechStd";
import type { EnPage, EnWord } from "./types";

type Props = {
  initialQuery?: string;
  onDuck?: (on: boolean) => void;
  ttsRate?: number;
  backPage?: EnPage;
  currentSet?: string;
  onBack?: () => void;
  /** Режим фокуса живёт снаружи: смена слова в списке не должна его сбрасывать. */
  initialFocus?: boolean;
  onFocusChange?: (on: boolean) => void;
  onNeighborWord?: (word: string) => void;
  /** Отметка «знаю» сохранена: список наборов перекладывает слово в другой раздел. */
  onSorted?: (word: string, known: boolean) => void;
  onStartMission?: (mode: "random" | "speaking" | "reading" | "questions", word: string) => void;
};

const MODES = [
  { id: "random" as const, icon: "⤨", key: "en_m_rnd" },
  { id: "speaking" as const, icon: "🎤", key: "en_m_spk" },
  { id: "reading" as const, icon: "▤", key: "en_m_rdg" },
  { id: "questions" as const, icon: "?", key: "en_m_qst" },
];

const POS_SHORT: Record<string, string> = {
  noun: "NOUN",
  verb: "VERB",
  adjective: "ADJ",
  adverb: "ADVERB",
  pronoun: "PRONOUN",
  preposition: "PREP",
  conjunction: "CONJ",
  determiner: "DET",
  interjection: "INTERJ",
};

const DIFF_RU: Record<string, string> = {
  easy: "ЛЁГКОЕ",
  medium: "СРЕДНЕЕ",
  tricky: "ТРУДНОЕ",
};

function highlightWord(sentence: string, word: string) {
  if (!sentence || !word) return sentence;
  const re = new RegExp(`(${word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")})`, "gi");
  const parts = sentence.split(re);
  return parts.map((p, i) =>
    p.toLowerCase() === word.toLowerCase() ? (
      <mark key={i} className="en-sc-hl">
        {p}
      </mark>
    ) : (
      <span key={i}>{p}</span>
    ),
  );
}

export default function ScannerPage({
  initialQuery = "",
  onDuck,
  ttsRate = 1,
  currentSet = "top-1000",
  onBack,
  initialFocus = false,
  onFocusChange,
  onNeighborWord,
  onSorted,
  onStartMission,
}: Props) {
  const [q, setQ] = useState(initialQuery);
  const [word, setWord] = useState<EnWord | null>(null);
  const [myTr, setMyTr] = useState("");
  const [msg, setMsg] = useState("");
  const [lists, setLists] = useState<{ id: number; name: string }[]>([]);
  const [neighbors, setNeighbors] = useState<string[]>([]);
  const [si, setSi] = useState(0);
  const [showTr, setShowTr] = useState(false);
  const [hint, setHint] = useState(false);
  const [ptab, setPtab] = useState<"ipa" | "syl" | "guide" | "notes">("ipa");
  const [focus, setFocus] = useState(initialFocus);
  const [booting, setBooting] = useState(!!initialQuery);
  const [wordScale, setWordScale] = useState(1);
  const [matchState, setMatchState] = useState<MatchInfo | null>(null);
  const wordRef = useRef<HTMLDivElement>(null);
  const wordContainerRef = useRef<HTMLDivElement>(null);
  const sectionRef = useRef<HTMLElement>(null);
  const advanceTimerRef = useRef<number | null>(null);
  const wordIdRef = useRef<number | null>(null);
  const siRef = useRef(0);

  const load = useCallback(
    async (query: string) => {
      setMsg("");
      setBooting(true);
      try {
        const res = await fetch(
          `/api/english/scan?q=${encodeURIComponent(query)}&set=${encodeURIComponent(currentSet)}`,
          { credentials: "include" },
        );
        if (!res.ok) throw new Error(await res.text());
        const data = (await res.json()) as { word: EnWord; neighbors: string[]; lists: { id: number; name: string }[] };
        setWord(data.word);
        setNeighbors(data.neighbors);
        setLists(data.lists);
        setSi(0);
        setMyTr(data.word.my_tr || "");
        setShowTr(false);
        setHint(false);
        setPtab("ipa");
        setMatchState(null);
        wordIdRef.current = data.word.id;
        siRef.current = 0;
      } catch (e) {
        if (isAbortError(e)) return;
        setMsg(e instanceof Error ? e.message : String(e));
        setWord(null);
      } finally {
        setBooting(false);
      }
    },
    [currentSet],
  );

  useEffect(() => {
    if (initialQuery) void load(initialQuery);
  }, [initialQuery, load]);

  const saveTr = useCallback(async () => {
    if (!word) return;
    try {
      await fetch("/api/english/word/my-tr", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ word_id: word.id, my_tr: myTr }),
      });
    } catch {
      // silent
    }
  }, [word, myTr]);

  const markKnown = useCallback(async (known: boolean) => {
    if (!word) return;
    try {
      const r = await fetch("/api/english/known", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ word_id: word.id, known }),
      });
      if (!r.ok) return;
      setWord((w) => (w ? { ...w, known } : null));
      onSorted?.(word.word, known);
    } catch {
      // silent
    }
  }, [word, onSorted]);

  const toList = useCallback(async (listId: number) => {
    if (!word) return;
    try {
      await fetch(`/api/english/lists/${listId}/words`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ word_id: word.id }),
      });
    } catch {
      // silent
    }
  }, [word]);

  const toReview = useCallback(async () => {
    if (!word) return;
    try {
      await fetch("/api/english/word/to-review", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ word_id: word.id }),
      });
      setMsg(t("en_added_to_review"));
    } catch {
      // silent
    }
  }, [word]);

  const neighbor = useCallback(
    (d: number) => {
      if (!word || !neighbors.length) return;
      const i = neighbors.findIndex((w) => w.toLowerCase() === word.word.toLowerCase());
      const next = neighbors[(i < 0 ? 0 : i) + d];
      if (!next) return;
      onNeighborWord?.(next);
      void load(next);
    },
    [word, neighbors, load, onNeighborWord],
  );

  // Word auto-fit scaling (like desktop)
  useEffect(() => {
    if (!wordRef.current || !wordContainerRef.current) return;
    const measure = () => {
      const container = wordContainerRef.current;
      const el = wordRef.current;
      if (!container || !el) return; // слово уже сменилось, а наблюдатель ещё сработал
      const containerWidth = container.clientWidth - 16;
      const textWidth = el.scrollWidth;
      if (textWidth > containerWidth) {
        const scale = Math.max(0.66, containerWidth / textWidth);
        setWordScale(scale);
      } else {
        setWordScale(1);
      }
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(wordContainerRef.current!);
    return () => ro.disconnect();
  }, [word?.word]);

  // Focus mode: Esc exits, O/Щ toggles
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && focus) {
        setFocus(false);
        e.preventDefault();
      }
      if ((e.key === "o" || e.key === "O" || e.key === "щ" || e.key === "Щ") && !e.ctrlKey && !e.metaKey && !e.altKey) {
        const target = e.target as HTMLElement;
        if (target.tagName !== "INPUT" && target.tagName !== "TEXTAREA" && !target.isContentEditable) {
          setFocus((v) => !v);
          e.preventDefault();
        }
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [focus]);

  const focusCb = useRef(onFocusChange);
  focusCb.current = onFocusChange;
  useEffect(() => {
    focusCb.current?.(focus);
  }, [focus]);

  // Toggle body class for focus mode CSS
  useEffect(() => {
    if (focus) {
      document.body.classList.add("en-sc-focus");
    } else {
      document.body.classList.remove("en-sc-focus");
    }
    return () => document.body.classList.remove("en-sc-focus");
  }, [focus]);

  // Early return: loading
  if (booting && !word) {
    return (
      <section ref={sectionRef} className="en-scanner en-sc" style={{ "--sc-k": 1 } as React.CSSProperties}>
        <header className="en-sc-strip">
          <div className="en-sc-strip-bar" aria-hidden />
          <div className="en-sc-strip-main">
            <h2 className="en-sc-title">{t("en_scan_object")}</h2>
          </div>
        </header>
      </section>
    );
  }

  // Early return: empty state (search form)
  if (!word) {
    return (
      <section ref={sectionRef} className="en-scanner en-sc" style={{ "--sc-k": 1 } as React.CSSProperties}>
        <header className="en-sc-strip">
          <div className="en-sc-strip-bar" aria-hidden />
          <div className="en-sc-strip-main">
            <h2 className="en-sc-title">{t("en_scan_object")}</h2>
          </div>
          <div className="en-sc-nav">
            <button type="button" className="en-sm-chip" onClick={onBack}>
              {t("en_back")}
            </button>
            <button type="button" className="en-sm-chip en-sc-focus-btn" onClick={() => setFocus((v) => !v)} disabled aria-pressed={false} title="O">
              ⛶ ФОКУС O
            </button>
          </div>
        </header>
        <form
          className="en-sc-empty"
          onSubmit={(e) => {
            e.preventDefault();
            void load(q);
          }}
        >
          <input
            className="en-sm-search en-sc-empty-input"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder={t("en_scan_ph")}
          />
          <button type="submit" className="en-sm-cta-btn amber">
            {t("en_scan")}
          </button>
          <p className="en-sm-hint">{t("en_scanner_hint")}</p>
        </form>
      </section>
    );
  }

  // Word state computed values
  const sents = word.sentences?.length
    ? word.sentences
    : word.example
      ? [{ en: word.example, ru: word.example_ru }]
      : word
        ? [{ en: word.word, ru: word.translation }]
        : [];
  const sent = sents[si % Math.max(1, sents.length)] || { en: "", ru: null };
  const d = (word.difficulty || "medium").toLowerCase();
  const posLabel = POS_SHORT[(word.pos || "").toLowerCase()] || (word.pos || "—").toUpperCase();

  const ipaFmt = (() => {
    const raw = (word.ipa || "").trim();
    if (!raw) return t("en_no_data");
    return raw.startsWith("/") ? raw : `/${raw}/`;
  })();

  const ptext =
    ptab === "ipa"
      ? ipaFmt
      : ptab === "syl"
        ? word.respelling || t("en_no_data")
        : ptab === "guide"
          ? word.guide || t("en_no_data")
          : (word.notes || []).map((n) => `• ${n}`).join("\n") || t("en_no_data");

  const sentNum = (si % Math.max(1, sents.length)) + 1;
  const sentTotal = Math.max(1, sents.length);
  const sentNumFmt = `${String(sentNum).padStart(2, "0")} / ${String(sentTotal).padStart(2, "0")}`;

  // Main content with word loaded
  return (
    <section ref={sectionRef} className={`en-scanner en-sc ${focus ? "is-focus" : ""}`} style={{ "--sc-k": focus ? 1 : undefined } as React.CSSProperties}>
      <header className="en-sc-strip">
        <div className="en-sc-strip-bar" aria-hidden />
        <div className="en-sc-strip-main">
          <h2 className="en-sc-title">
            {t("en_scan_object")}
            {word ? ` · ${word.word.toUpperCase()}` : ""}
          </h2>
          {word && (
            <p className="en-sc-hint">
              {t("en_scan_meta")
                .replace("{0}", currentSet)
                .replace("{1}", String(word.rank || "—"))}
            </p>
          )}
        </div>
        <div className="en-sc-nav">
          <button type="button" className="en-sm-chip en-sc-arrow" onClick={onBack} title={t("en_back")} aria-label={t("en_back")}>
            ←
          </button>
          <button type="button" className="en-sm-chip en-sc-arrow" onClick={() => neighbor(-1)} disabled={!word} title={t("en_prev")} aria-label={t("en_prev")}>
            ◀
          </button>
          <button type="button" className="en-sm-chip en-sc-arrow" onClick={() => neighbor(1)} disabled={!word} title={t("en_next")} aria-label={t("en_next")}>
            ▶
          </button>
          {MODES.map((m) => (
            <button
              key={m.id}
              type="button"
              className="en-sm-chip en-sc-mode"
              onClick={() => onStartMission?.(m.id, word.word)}
            >
              {m.icon} {t(m.key)}
            </button>
          ))}
          <button
            type="button"
            className={`en-sm-chip en-sc-focus-btn ${focus ? "on" : ""}`}
            onClick={() => setFocus((v) => !v)}
            disabled={!word}
            aria-pressed={focus}
            title={focus ? "Esc" : "O"}
          >
            {focus ? "✕ ФОКУС Esc" : "⛶ ФОКУС O"}
          </button>
        </div>
      </header>

      {msg && <p className="en-sc-msg">{msg}</p>}

      {/* THREE COLUMNS: window (6fr) | pronunciation (7fr) | data (9fr) with separators */}
      <div className="en-sc-body">
        <div className="en-sc-upper">
          {/* COLUMN 0: WINDOW — word, rank, voice buttons */}
          <div className="en-sc-panel en-sc-window">
            <div className="en-sc-freq">
              {t("en_freq")} #{word.rank || "—"}
            </div>
            <div ref={wordContainerRef} className="en-sc-word-wrap">
              <div
                ref={wordRef}
                className="en-sc-word"
                style={{ fontSize: `calc(${wordScale * 1.65}rem * var(--sc-k, 1))` }}
              >
                {word.word}
              </div>
            </div>
            <div className="en-sc-meta">
              <span className="en-sm-tag">{posLabel}</span>
              <span className={`en-sm-tag diff-${d}`}>{DIFF_RU[d] || d}</span>
            </div>
            <div className="en-sc-voice">
              <SpeakButton
                text={word.word}
                lang="en-US"
                rate={ttsRate}
                onDuck={onDuck}
                className="en-sm-chip"
                label={`🔊 ${t("voice")}`}
              />
              <SpeakButton
                text={word.word}
                lang="en-US"
                rate={Math.max(0.55, ttsRate * 0.7)}
                onDuck={onDuck}
                className="en-sm-chip"
                label={`🐢 ${t("en_slow")}`}
              />
            </div>
          </div>

          {/* COLUMN 1: PRONUNCIATION — respelling, tabs, ptext */}
          <div className="en-sc-panel en-sc-pron">
            <div className="en-sc-panel-lab">{t("en_scan_pron")}</div>
            <p className="en-sc-respell">
              {word.respelling
                ? `[ ${word.respelling.toUpperCase()} ]`
                : word.ipa
                  ? word.ipa.trim().startsWith("/")
                    ? word.ipa.trim()
                    : `/${word.ipa.trim()}/`
                  : "—"}
            </p>
            <div className="en-sc-ptabs">
              {(
                [
                  ["ipa", "IPA"],
                  ["syl", t("en_syl")],
                  ["guide", t("en_how")],
                  ["notes", t("en_notes")],
                ] as const
              ).map(([k, label]) => (
                <button
                  key={k}
                  type="button"
                  className={`en-sm-chip ${ptab === k ? "on" : ""}`}
                  onClick={() => setPtab(k)}
                >
                  {label}
                </button>
              ))}
            </div>
            <pre className="en-sc-ptext">{ptext}</pre>
          </div>

          {/* COLUMN 2: DATA — definition, example, my translation, 3 buttons */}
          <div className="en-sc-panel en-sc-panel-data">
            <div className="en-sc-panel-lab">{t("en_scan_data")}</div>
            <div className="en-sc-data-scroll">
              {word.definition && <p className="en-sc-def">{word.definition}</p>}
              {(word.example || word.sentences?.[0]?.en) && (
                <p className="en-sc-ex">{highlightWord(word.example || word.sentences?.[0]?.en || "", word.word)}</p>
              )}
            </div>
            <label className="en-sc-tr">
              <span>{t("en_my_tr")}</span>
              <input value={myTr} onChange={(e) => setMyTr(e.target.value)} onBlur={() => void saveTr()} />
            </label>
            <div className="en-sc-acts">
              <button
                type="button"
                className={`en-sm-chip ${word.known ? "ok-chip" : ""}`}
                onClick={() => void markKnown(!word.known)}
              >
                {word.known ? t("en_know_btn") : t("en_unknown_btn")}
              </button>
              <button
                type="button"
                className="en-sm-chip"
                title={lists[0]?.name || t("en_to_list")}
                onClick={() => {
                  if (lists[0]) void toList(lists[0].id);
                  else setMsg(t("en_no_lists"));
                }}
              >
                {t("en_to_list_short")}
              </button>
              <button type="button" className="en-sm-chip on" onClick={() => void toReview()}>
                {t("en_to_review_btn")}
              </button>
            </div>
          </div>

        </div>

        {/* CHANNEL — above, match readout right under sentence, always in frame */}
        <div className="en-sc-panel en-sc-channel">
          <div className="en-sc-chan-grid">
            <div className="en-sc-chan-left">
              <div className="en-sc-snum">
                {t("en_sent_card").replace("{0}", sentNumFmt)}
              </div>
              <p className="en-sc-sent">{highlightWord(sent.en || "", word.word)}</p>
              {showTr && sent.ru ? <p className="en-sc-sent-ru">{sent.ru}</p> : null}
              {hint ? <p className="en-sc-hint-word">{word.word}</p> : null}
              {/* match readout — immediately under sentence, always in frame */}
              {matchState && (matchState.listening || matchState.score != null || matchState.selfScore || matchState.heard) ? (
                <MatchReadout
                  score={matchState.listening ? null : matchState.score}
                  heard={matchState.heard}
                  selfScore={matchState.selfScore}
                  missed={matchState.missed}
                  counted={matchState.counted}
                  total={matchState.total}
                  listening={!!matchState.listening}
                />
              ) : null}
              <div className="en-sc-chan-btns">
                <button
                  type="button"
                  className="en-sm-chip"
                  onClick={() => {
                    setSi((x) => x - 1);
                    setMatchState(null);
                  }}
                >
                  ◀
                </button>
                <button
                  type="button"
                  className="en-sm-chip"
                  onClick={() => {
                    setSi((x) => x + 1);
                    setMatchState(null);
                  }}
                >
                  ▶
                </button>
                <SpeakButton
                  text={sent.en}
                  lang="en-US"
                  rate={ttsRate}
                  onDuck={onDuck}
                  className="en-sm-chip"
                  label={`🔊 ${t("voice")}`}
                />
                <SpeakButton
                  text={sent.en}
                  lang="en-US"
                  rate={Math.max(0.55, ttsRate * 0.7)}
                  onDuck={onDuck}
                  className="en-sm-chip"
                  label={`🐢 ${t("en_slow")}`}
                />
                <button type="button" className="en-sm-chip" onClick={() => setShowTr((v) => !v)}>
                  {t("en_tr_btn")}
                </button>
                <button type="button" className="en-sm-chip on" onClick={() => setHint((v) => !v)}>
                  {t("en_hint_btn")}
                </button>
              </div>
            </div>
            <div className="en-sc-mic">
              <MicTransmit
                expected={sent.en}
                targetWord={word.word}
                onDuck={onDuck}
                hideMatch
                onMatch={setMatchState}
                onResult={(score) => {
                  if (score == null) return;
                  void fetch("/api/english/attempt", {
                    method: "POST",
                    credentials: "include",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({
                      word_id: word.id,
                      mode: "speaking",
                      score,
                    }),
                  });
                  if (passed(score) && sents.length > 1) {
                    const hereWord = word.id;
                    const hereSi = si;
                    if (advanceTimerRef.current != null) {
                      window.clearTimeout(advanceTimerRef.current);
                    }
                    advanceTimerRef.current = scheduleAdvance(
                      () => {
                        setSi((x) => x + 1);
                        setMatchState(null);
                      },
                      () => wordIdRef.current === hereWord && siRef.current === hereSi,
                    );
                  }
                }}
              />
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}