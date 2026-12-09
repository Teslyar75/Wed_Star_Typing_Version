/** СКЛАД КАРТОЧЕК — список и «Карточка · Качество» (stamina/english/pages_warehouse.py). */
import { useCallback, useEffect, useRef, useState } from "react";
import { t } from "../i18n";
import MicTransmit from "./MicTransmit";
import SpeakButton from "./SpeakButton";
import { verdict } from "./textutil";
import type { EnWord } from "./types";

/** Константы warehouse.py и quality.py десктопа. */
export const FLIP_OK = 80;
export const PASS_QUALITY = 85;
export const MAX_DIFF = 3;
export const PASS_CHOICES = [1, 2, 3, 5] as const;
export const QUALITY_CHOICES = [5, 10, 15, 20] as const;
export const WORD_KEY = -1;

type Tone = "" | "green" | "amber" | "red" | "cyan";
type State = "today" | "shelf" | "away" | "done";
type SentMode = "C" | "B" | "D";

type Counts = { today: number; shelf: number; away: number; done: number };

type CardsResponse =
  | EnWord[]
  | {
      cards?: EnWord[];
      counts?: Partial<Counts>;
      cap?: number;
    };

type QualityOut = {
  ok: boolean;
  result: string;
  key?: string | null;
  need?: number | null;
  filled: number;
  goal: number;
  hint: string;
  by?: Record<string, number[]>;
  done_keys?: string[];
  left_today: number;
  complete: boolean;
  stars: number;
  avg: number;
  state: string;
  cap: number;
};

const POS_SHORT: Record<string, string> = {
  noun: "NOUN",
  verb: "VERB",
  adjective: "ADJ",
  adverb: "ADVERB",
  pronoun: "PRONOUN",
  preposition: "PREP",
  conjunction: "CONJ",
  interjection: "INTERJ",
  determiner: "DET",
};

const stars = (n: number) => {
  const k = Math.max(0, Math.min(3, Math.round(n)));
  return "★".repeat(k) + "☆".repeat(3 - k);
};

function fmt(key: string, ...args: Array<string | number>): string {
  const raw = t(key) || key;
  return args.reduce<string>((text, value, i) => text.replaceAll(`{${i}}`, String(value)), raw);
}

function isHintKey(e: KeyboardEvent): boolean {
  if (e.ctrlKey || e.metaKey || e.altKey) return false;
  if (e.code === "KeyT") return true;
  const k = e.key.toLowerCase();
  return k === "t" || k === "е";
}

function isFocusKey(e: KeyboardEvent): boolean {
  if (e.ctrlKey || e.metaKey || e.altKey || e.repeat) return false;
  if (e.code === "KeyO") return true;
  const k = e.key.toLowerCase();
  return k === "o" || k === "щ";
}

function isEditable(el: EventTarget | null): boolean {
  if (!(el instanceof HTMLElement)) return false;
  const tag = el.tagName;
  return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || el.isContentEditable;
}

/** Подпись сложности как DIFF_LABEL: для 4–5 предложений — запасной ярлык «1 предложение». */
function diffText(n: number): string {
  if (n === 2) return t("en_wh_d2");
  if (n === 3) return t("en_wh_d3");
  return t("en_wh_d1");
}

function posShort(pos: string | undefined): string {
  const raw = (pos || "").toLowerCase();
  return POS_SHORT[raw] || (pos || "").toUpperCase();
}

function legend(by: Record<string, number[]> | undefined): string {
  const bit = (k: string, titleKey: string) => {
    const pair = by?.[k];
    return `${t(titleKey)} ${pair?.[0] ?? 0}/${pair?.[1] ?? 0}`;
  };
  return [bit("A", "en_wh_grp_a"), bit("B", "en_wh_grp_b"), bit("C", "en_wh_grp_c"), bit("D", "en_wh_grp_d"), bit("E", "en_wh_grp_e")].join(" · ");
}

type Props = {
  onDuck?: (on: boolean) => void;
  ttsRate?: number;
  defaultGoal?: number;
  onOpenScanner?: () => void;
};

export default function WarehousePage({ onDuck, ttsRate = 1, defaultGoal: _defaultGoal = 2, onOpenScanner }: Props) {
  void _defaultGoal;
  const [state, setState] = useState<State>("shelf");
  const [diff, setDiff] = useState<number | null>(null);
  const [sentMode, setSentMode] = useState<SentMode>("C");
  const [cards, setCards] = useState<EnWord[]>([]);
  const [counts, setCounts] = useState<Counts>({ today: 0, shelf: 0, away: 0, done: 0 });
  const [cap, setCap] = useState(4);
  const [open, setOpen] = useState<EnWord | null>(null);
  const [holding, setHolding] = useState<number | null>(null);
  const [active, setActive] = useState<number>(WORD_KEY);
  const [sel, setSel] = useState<boolean[]>([]);
  const [scores, setScores] = useState<Record<number, number>>({});
  const [qGoal, setQGoal] = useState(20);
  const [qFilled, setQFilled] = useState(0);
  const [qHint, setQHint] = useState("");
  const [qBy, setQBy] = useState<Record<string, number[]>>({});
  const [qDoneKeys, setQDoneKeys] = useState<string[]>([]);
  const [qLeftToday, setQLeftToday] = useState(4);
  const [focus, setFocus] = useState(false);
  const [msg, setMsg] = useState("");
  const [msgTone, setMsgTone] = useState<Tone>("");
  const [fb, setFb] = useState<{ text: string; tone: Tone } | null>(null);

  const holdingRef = useRef<number | null>(null);
  const activeRef = useRef<number>(WORD_KEY);
  const focusRef = useRef(false);
  const openRef = useRef<EnWord | null>(null);
  const stateRef = useRef<State>("shelf");
  const keepOpenRef = useRef<number | null>(null);
  holdingRef.current = holding;
  activeRef.current = active;
  focusRef.current = focus;
  openRef.current = open;
  stateRef.current = state;

  const reload = useCallback(async (keepOpenId?: number, stateOverride?: State) => {
    const st = stateOverride ?? state;
    const qs = new URLSearchParams({ state: st });
    if (diff !== null) qs.set("diff", String(diff));
    const r = await fetch(`/api/english/warehouse/cards?${qs.toString()}`, { credentials: "include" });
    if (!r.ok) return;
    const data = (await r.json()) as CardsResponse;
    const rows = Array.isArray(data) ? data : Array.isArray(data.cards) ? data.cards : [];
    setCards(rows);
    if (!Array.isArray(data)) {
      if (data.counts) {
        setCounts({
          today: data.counts.today ?? 0,
          shelf: data.counts.shelf ?? 0,
          away: data.counts.away ?? 0,
          done: data.counts.done ?? 0,
        });
      }
      if (typeof data.cap === "number") setCap(data.cap);
    }
    if (keepOpenId != null) {
      setOpen(rows.find((c) => c.id === keepOpenId) || null);
    } else {
      setOpen(null);
    }
  }, [state, diff]);

  useEffect(() => {
    const keep = keepOpenRef.current;
    keepOpenRef.current = null;
    void reload(keep ?? undefined);
  }, [reload]);

  useEffect(() => {
    document.body.classList.toggle("en-wh-focus", focus);
    return () => document.body.classList.remove("en-wh-focus");
  }, [focus]);

  const sentsOf = (c: EnWord) => c.sentences || [];

  const openCard = useCallback((c: EnWord) => {
    const n = sentsOf(c).length;
    const sv = c.wh_sel && c.wh_sel.length === n ? c.wh_sel : Array.from({ length: n }, () => true);
    const cur: Record<number, number> = {};
    for (const [k, v] of Object.entries(c.wh_current || {})) cur[Number(k)] = Number(v) || 0;
    setSel(sv);
    setScores(cur);
    setActive(WORD_KEY);
    setHolding(null);
    setFb(null);
    setSentMode("C");
    setQGoal(c.q_goal || 20);
    setQFilled(c.q_filled || 0);
    setQHint(c.q_hint || "");
    setQBy(c.q_by || {});
    setQDoneKeys(c.q_done_keys || []);
    setQLeftToday(c.left_today ?? cap);
    setOpen(c);
  }, [cap]);

  const openNext = useCallback(() => {
    const cur = openRef.current;
    if (!cur || cards.length < 2) return;
    const idx = cards.findIndex((c) => c.id === cur.id);
    const next = cards[(idx + 1) % cards.length];
    if (next) openCard(next);
  }, [cards, openCard]);

  const shuffleList = useCallback(() => {
    setCards((prev) => {
      const next = [...prev];
      for (let i = next.length - 1; i > 0; i -= 1) {
        const j = Math.floor(Math.random() * (i + 1));
        [next[i], next[j]] = [next[j], next[i]];
      }
      return next;
    });
  }, []);

  useEffect(() => {
    const onDown = (e: KeyboardEvent) => {
      if (isEditable(e.target)) return;
      if (isFocusKey(e)) {
        e.preventDefault();
        setFocus((v) => !v);
        return;
      }
      if (e.key === "Escape") {
        if (focusRef.current) {
          e.preventDefault();
          setFocus(false);
          return;
        }
        if (openRef.current) {
          e.preventDefault();
          setHolding(null);
          setOpen(null);
        }
        return;
      }
      if (!openRef.current) {
        if (!e.ctrlKey && !e.metaKey && !e.altKey && (e.key === "r" || e.key === "R" || e.key === "к" || e.key === "К")) {
          e.preventDefault();
          shuffleList();
        }
        return;
      }
      if (e.key === "ArrowRight" && !e.ctrlKey && !e.metaKey && !e.altKey) {
        e.preventDefault();
        openNext();
        return;
      }
      if (isHintKey(e)) {
        e.preventDefault();
        setHolding(activeRef.current);
        return;
      }
      if (!e.ctrlKey && !e.metaKey && !e.altKey && (e.key === "m" || e.key === "M" || e.key === "ь" || e.key === "Ь")) {
        const btn = document.querySelector<HTMLButtonElement>(".en-wh-card .en-mic-row button");
        if (btn && !btn.disabled) {
          e.preventDefault();
          btn.click();
        }
      }
    };
    const onUp = (e: KeyboardEvent) => {
      if (isHintKey(e)) setHolding(null);
    };
    window.addEventListener("keydown", onDown);
    window.addEventListener("keyup", onUp);
    return () => {
      window.removeEventListener("keydown", onDown);
      window.removeEventListener("keyup", onUp);
    };
  }, [openNext, shuffleList]);

  const post = async (url: string, body: unknown) => {
    const r = await fetch(url, {
      method: "POST",
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    return r.json();
  };

  const move = async (wordId: number, st: "shelf" | "away" | "done") => {
    await post("/api/english/warehouse/move", { word_id: wordId, state: st });
    setOpen(null);
    void reload();
  };

  const returnToSet = async (wordId: number) => {
    await post("/api/english/warehouse/move", { word_id: wordId, state: "set" });
    setMsg(t("en_wh_back_set"));
    setMsgTone("cyan");
    setOpen(null);
    void reload();
  };

  const expectedFor = (key: number): string => {
    if (!open) return "";
    if (key === WORD_KEY) return open.word;
    return sentsOf(open)[key]?.en || open.word;
  };

  const toggleSel = async (idx: number, on: boolean) => {
    if (!open) return;
    const next = [...sel];
    next[idx] = on;
    if (!next.some(Boolean)) return;
    setSel(next);
    const j = (await post("/api/english/warehouse/select", { word_id: open.id, sel: next })) as { sel?: boolean[] };
    if (j.sel) setSel(j.sel);
  };

  const changeQualityGoal = async (n: number) => {
    if (!open) return;
    setQGoal(n);
    const j = (await post("/api/english/warehouse/quality/goal", { word_id: open.id, goal: n })) as {
      goal?: number;
      filled?: number;
      hint?: string;
    };
    if (typeof j.goal === "number") setQGoal(j.goal);
    if (typeof j.filled === "number") setQFilled(j.filled);
    if (typeof j.hint === "string") setQHint(j.hint);
  };

  const onSpeech = async (sc: number, alts: string[]) => {
    if (!open || holdingRef.current !== null) return;
    if (!alts.length) return;
    const key = active;
    const group = key === WORD_KEY ? "A" : sentMode === "B" ? "B" : sentMode === "D" ? "D" : "C";
    const si = group === "B" ? key : null;
    const j = (await post("/api/english/warehouse/quality", {
      word_id: open.id,
      group,
      score: sc,
      si,
      self_rated: false,
    })) as QualityOut;
    const v = verdict(sc);
    setQFilled(j.filled ?? qFilled);
    setQGoal(j.goal ?? qGoal);
    setQHint(j.hint || "");
    if (j.by) setQBy(j.by);
    if (j.done_keys) setQDoneKeys(j.done_keys);
    if (typeof j.left_today === "number") setQLeftToday(j.left_today);
    if (typeof j.cap === "number") setCap(j.cap);
    setScores((prev) => ({ ...prev, [key]: Math.max(prev[key] ?? 0, sc) }));

    if (j.result === "low") {
      setFb({ text: fmt("en_wh_need", sc, j.need ?? FLIP_OK), tone: v.tone });
      return;
    }
    if (j.result === "cap") {
      setFb({ text: fmt("en_wh_cap", j.cap ?? cap), tone: "amber" });
      return;
    }
    setFb(null);
    if (j.complete) {
      setMsg(fmt("en_wh_cleared", stars(j.stars || 0), Math.round(j.avg || 0)));
      setMsgTone("green");
      window.dispatchEvent(new Event("st-xp"));
      if (stateRef.current === "done") void reload(open.id);
      else {
        keepOpenRef.current = open.id;
        setState("done");
      }
      return;
    }
    if (j.result === "ok") {
      const sents = sentsOf(open);
      const done = j.done_keys || qDoneKeys;
      const prefix = group === "A" ? "" : group;
      let nextKey = WORD_KEY;
      const start = key === WORD_KEY ? 0 : key + 1;
      for (let i = start; i < sents.length; i += 1) {
        if (!sel[i]) continue;
        const mark = `${prefix}${i + 1}`;
        if (prefix && done.some((d) => d.startsWith(mark))) continue;
        nextKey = i;
        break;
      }
      setActive(nextKey);
      setMsg(fmt("en_wh_qfrac", j.filled, j.goal) + ` · ${sc}% · ${v.text}`);
      setMsgTone("green");
      window.dispatchEvent(new Event("st-xp"));
    }
  };

  const focusBtn = (
    <button
      type="button"
      className={`en-sm-chip en-sc-focus-btn${focus ? " on" : ""}`}
      aria-pressed={focus}
      title={focus ? "Esc" : "O"}
      onClick={() => setFocus((v) => !v)}
    >
      {focus ? t("en_wh_focus_exit") : t("en_wh_focus")}
    </button>
  );

  if (open) {
    const sents = sentsOf(open);
    const slotCount = Math.max(1, qGoal);
    const doneCard = open.wh_state === "done" || state === "done";
    const goalDone = qFilled >= qGoal && qGoal > 0;
    const marked = sel.filter(Boolean).length;
    const modeHint = sentMode === "B" ? t("en_wh_mode_b_h") : sentMode === "D" ? t("en_wh_mode_d_h") : t("en_wh_mode_c_h");
    const activeEn = active === WORD_KEY ? open.word : sents[active]?.en || open.word;
    const activeRu = active === WORD_KEY ? (open.translation || open.my_tr || "") : (sents[active]?.ru || sents[active]?.en || "");
    const showEn = holding === active || (active >= 0 && (sentMode === "B" || goalDone));
    const activeLab = active === WORD_KEY
      ? t("en_wh_active")
      : sentMode === "B"
        ? t("en_wh_active_read")
        : sentMode === "D"
          ? t("en_wh_active_audio")
          : t("en_wh_active");
    const lineDone = (key: number) => {
      const sc = scores[key] ?? 0;
      if (sc >= FLIP_OK) return true;
      if (key === WORD_KEY) return qDoneKeys.some((k) => k.startsWith("A"));
      const prefix = sentMode === "B" ? "B" : sentMode === "D" ? "D" : "C";
      return qDoneKeys.some((k) => k.startsWith(`${prefix}${key + 1}`));
    };
    return (
      <section className="en-wh-card">
        <header className="en-wh-card-head">
          <div>
            <h2 className="en-sm-title">{t("en_wh_quality")}</h2>
            <p className="en-sm-hint">{t("en_wh_quality_hint")}</p>
          </div>
          {focusBtn}
        </header>
        <div className="bridge-actions">
          <button type="button" className="hud-btn" onClick={() => setOpen(null)}>
            {t("en_wh_list_btn")}
          </button>
          {doneCard ? (
            <button type="button" className="hud-btn" onClick={() => void move(open.id, "shelf")}>
              {t("en_wh_to_shelf")}
            </button>
          ) : state === "away" ? (
            <button type="button" className="hud-btn" onClick={() => void move(open.id, "shelf")}>
              {t("en_wh_to_shelf")}
            </button>
          ) : (
            <button type="button" className="hud-btn amber" onClick={() => void move(open.id, "away")}>
              {t("en_wh_to_work")}
            </button>
          )}
          <button type="button" className="hud-btn" onClick={() => void returnToSet(open.id)}>
            {t("en_wh_to_set")}
          </button>
          <span className="muted">
            #{open.rank || "—"} · {posShort(open.pos)} · {fmt("en_wh_marked", marked)} · {fmt("en_wh_sents", sents.length)}
          </span>
        </div>

        {doneCard ? (
          <div className="en-wh-banner">
            <strong>{t("en_wh_done_banner")}</strong>
            <div className="en-wh-stars">{stars(open.wh_stars || 0)}</div>
          </div>
        ) : (
          <>
            <div className="en-wh-qblock">
              <div className="en-wh-qrow">
                <span>{t("en_wh_q_label")}</span>
                {QUALITY_CHOICES.map((n) => (
                  <button
                    key={n}
                    type="button"
                    className={`en-sm-chip${qGoal === n ? " on" : ""}`}
                    onClick={() => void changeQualityGoal(n)}
                  >
                    {n}
                  </button>
                ))}
                <span className="en-wh-qfrac">{qFilled} / {qGoal}</span>
                <span className="muted">{qLeftToday}/{cap}</span>
              </div>
              <p className="muted en-wh-legend">{legend(qBy)}</p>
              <div className="en-wh-slots" aria-label={`${qFilled}/${qGoal}`}>
                {Array.from({ length: slotCount }, (_, idx) => (
                  <span key={idx} className={`en-wh-slot${idx < qFilled ? " on" : idx === qFilled ? " nxt" : ""}`} />
                ))}
              </div>
            </div>
            <div className="bridge-actions en-wh-modes">
              <span className="muted">{t("en_wh_mode")}</span>
              {(["C", "B", "D"] as const).map((m) => (
                <button
                  key={m}
                  type="button"
                  className={`en-sm-chip${sentMode === m ? " on" : ""}`}
                  onClick={() => setSentMode(m)}
                >
                  {t(m === "C" ? "en_wh_mode_c" : m === "B" ? "en_wh_mode_b" : "en_wh_mode_d")}
                </button>
              ))}
              <span className="muted">{modeHint}</span>
            </div>
          </>
        )}

        <div className="en-wh-work">
          <div className="en-wh-col inst-panel">
            <div className={`en-wh-line-wrap${active === WORD_KEY ? " on" : ""}`}>
              <button type="button" className={`en-wh-line${active === WORD_KEY ? " on" : ""}${lineDone(WORD_KEY) ? " ok" : ""}`} onClick={() => setActive(WORD_KEY)}>
                <span>
                  <strong>{holding === WORD_KEY ? open.word : (open.translation || open.my_tr || "—")}</strong>
                  <span className="en-wh-en">{open.word}</span>
                </span>
                {(scores[WORD_KEY] ?? 0) > 0 && (
                  <span className={`en-wh-score tone-${verdict(scores[WORD_KEY]).tone}`}>{scores[WORD_KEY]}%</span>
                )}
              </button>
            </div>
            {sents.map((s, idx) => {
              const reveal = holding === idx || sentMode === "B" || goalDone;
              return (
                <div key={idx} className={`en-wh-sent-row${active === idx ? " on" : ""}`}>
                  <input
                    type="checkbox"
                    aria-label={t("en_wh_check")}
                    checked={sel[idx] ?? false}
                    onChange={(e) => void toggleSel(idx, e.target.checked)}
                  />
                  <button type="button" className={`en-wh-line${active === idx ? " on" : ""}${lineDone(idx) ? " ok" : ""}`} onClick={() => setActive(idx)}>
                    <span>
                      <strong>{reveal ? s.en : (s.ru || s.en)}</strong>
                      {reveal && s.ru ? <span className="en-wh-en">{s.en}</span> : null}
                    </span>
                    {(scores[idx] ?? 0) > 0 && (
                      <span className={`en-wh-score tone-${verdict(scores[idx]).tone}`}>{scores[idx]}%</span>
                    )}
                  </button>
                </div>
              );
            })}
          </div>
          <div className="en-wh-side inst-panel">
            <div className="en-wh-active-lab">{activeLab}</div>
            <p className="en-wh-active-text">{showEn ? activeEn : (activeRu || "—")}</p>
            <div className="bridge-actions">
              <button
                type="button"
                className="hud-btn en-wh-hint"
                title={t("en_hint_hold")}
                onPointerDown={() => setHolding(active)}
                onPointerUp={() => setHolding(null)}
                onPointerLeave={() => setHolding((h) => (h === active ? null : h))}
                onPointerCancel={() => setHolding(null)}
              >
                {t("en_hint_hold")}
              </button>
              <SpeakButton text={expectedFor(active)} rate={ttsRate} onDuck={onDuck} label={t("en_wh_voice")} />
            </div>
            <MicTransmit
              key={`${open.id}:${active}:${sentMode}`}
              expected={expectedFor(active)}
              targetWord={open.word}
              mode={active === WORD_KEY ? "word" : "sentence"}
              wordId={open.id}
              soundsLike={open.sounds_like}
              enabled={holding === null && (active === WORD_KEY || !!sel[active])}
              onDuck={onDuck}
              onResult={(sc, _tr, alts) => void onSpeech(sc, alts)}
            />
            {fb && <p className={`en-wh-fb tone-${fb.tone}`}>{fb.text}</p>}
          </div>
        </div>
        <footer className="en-wh-card-foot">
          <p className="muted">{fmt("en_wh_remain", Math.max(0, qGoal - qFilled), qGoal, qHint || modeHint)}</p>
          <div className="bridge-actions">
            <button type="button" className="hud-btn" onClick={() => setOpen(null)}>
              {t("en_wh_list_btn")}
            </button>
            {cards.length > 1 && (
              <button type="button" className="hud-btn" onClick={openNext}>
                {t("en_wh_next")}
              </button>
            )}
          </div>
        </footer>
        {msg && <p className={`muted tone-${msgTone}`}>{msg}</p>}
      </section>
    );
  }

  const stripCount = state === "today" ? counts.today : state === "away" ? counts.away : state === "done" ? counts.done : counts.shelf;
  const stripTitle = state === "away"
    ? `${t("en_wh_away")} · ${stripCount}`
    : state === "done"
      ? `${t("en_wh_done")} · ${stripCount}`
      : fmt("en_wh_strip_title", stripCount);
  const stripHint = state === "away" ? t("en_wh_away_hint") : state === "done" ? t("en_wh_done_hint") : t("en_wh_strip_hint");
  const empty = state === "today" ? t("en_wh_empty_today") : state === "away" ? t("en_wh_empty_away") : state === "done" ? t("en_wh_empty_done") : t("en_wh_empty");
  const frac = counts.shelf + counts.done > 0 ? counts.done / (counts.shelf + counts.done) : 0;

  return (
    <section className="en-warehouse">
      <header className="en-sm-strip en-wh-stripbar">
        <div className="en-sm-strip-bar" aria-hidden />
        <div className="en-sm-strip-main">
          <h2 className="en-sm-title">{stripTitle}</h2>
          <p className="en-sm-hint">{stripHint}</p>
        </div>
        <div className="en-sm-prog">
          <div className="en-sm-prog-lab">
            <span>{t("en_route_progress")}</span>
            <span className="mono">{fmt("en_wh_in_work", counts.away, counts.done)}</span>
          </div>
          <div className="en-sm-prog-bar"><div style={{ width: `${Math.round(Math.min(1, frac) * 100)}%` }} /></div>
        </div>
        {focusBtn}
      </header>

      <div className="bridge-actions en-wh-tabs">
        {(
          [
            ["shelf", `${t("en_wh_shelf")} (${counts.shelf})`],
            ["away", `${t("en_wh_away")} (${counts.away})`],
            ["done", `${t("en_wh_done")} (${counts.done})`],
            ["today", fmt("en_wh_today", counts.today)],
          ] as const
        ).map(([st, label]) => (
          <button key={st} type="button" className={`hud-btn ${state === st ? "amber" : ""}`} onClick={() => setState(st)}>
            {label}
          </button>
        ))}
        <span className="muted">{t("en_wh_diff")}</span>
        {([null, 1, 2, 3] as const).map((d) => (
          <button key={String(d)} type="button" className={`en-sm-chip ${diff === d ? "on" : ""}`} onClick={() => setDiff(d)}>
            {d === null ? t("en_wh_all") : "★".repeat(d)}
          </button>
        ))}
      </div>

      <ul className="en-wh-list en-wh-scroll">
        {cards.map((c) => {
          const n = c.n_sents || (c.sentences || []).length;
          const dn = c.difficulty_n || Math.max(1, n);
          return (
            <li key={c.id} className="en-wh-row">
              <button type="button" className="en-wh-row-main" onClick={() => openCard(c)}>
                <strong>{c.translation || c.word}</strong>
                <span className="muted">
                  {c.rank ? `#${c.rank} · ` : ""}
                  {posShort(c.pos)}
                  {" · "}
                  {diffText(dn)}
                  {" · "}
                  {fmt("en_wh_sents", n)}
                  {" · "}
                  {fmt("en_wh_qfrac", c.q_filled ?? 0, c.q_goal ?? 20)}
                </span>
              </button>
              <div className="en-wh-row-act">
                <span className={c.wh_stars ? "en-wh-stars-sm" : "muted"}>{c.wh_stars ? "★".repeat(c.wh_stars) : t("en_wh_not_done")}</span>
                {state === "away" || state === "done" ? (
                  <button type="button" className="hud-btn" onClick={() => void move(c.id, "shelf")}>
                    {t("en_wh_to_shelf")}
                  </button>
                ) : (
                  <button type="button" className="hud-btn amber" onClick={() => void move(c.id, "away")}>
                    {t("en_wh_to_work")}
                  </button>
                )}
                <button type="button" className="hud-btn" onClick={() => openCard(c)}>
                  {t("en_wh_open")}
                </button>
                <button type="button" className="hud-btn" onClick={() => void returnToSet(c.id)}>
                  {t("en_wh_to_set")}
                </button>
              </div>
            </li>
          );
        })}
        {!cards.length && (
          <li className="muted en-wh-empty">
            {empty}{" "}
            {onOpenScanner && state !== "done" && (
              <button type="button" className="hud-btn" onClick={onOpenScanner}>
                {t("en_open_scanner")}
              </button>
            )}
          </li>
        )}
      </ul>
      <footer className="bridge-actions">
        {cards.length > 1 && (
          <button type="button" className="hud-btn" onClick={shuffleList}>
            {t("en_wh_shuffle")}
          </button>
        )}
        {state === "shelf" && (
          <>
            <button type="button" className="hud-btn" onClick={() => setState("away")}>
              {t("en_wh_away")} ({counts.away})
            </button>
            <button type="button" className="hud-btn" onClick={() => setState("done")}>
              {t("en_wh_done")} ({counts.done})
            </button>
          </>
        )}
      </footer>
      {msg && <p className={`muted tone-${msgTone}`}>{msg}</p>}
    </section>
  );
}
