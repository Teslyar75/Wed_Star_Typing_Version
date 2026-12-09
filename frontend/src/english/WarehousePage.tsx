/** СКЛАД КАРТОЧЕК — RU → EN вслух (паритет stamina/english/pages_warehouse.py). */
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
type Mode = "quality" | "passes";

type Counts = { today: number; shelf: number; away: number; done: number };

type CardsResponse =
  | EnWord[]
  | {
      cards?: EnWord[];
      counts?: Partial<Counts>;
      cap?: number;
    };

type AttemptOut = {
  score: number;
  ok: boolean;
  need: number;
  xp: number;
  next_key: number;
  scores: Record<string, number>;
  runs: number;
  goal: number;
  result?: { status: string; avg?: number; stars?: number; done?: number; goal?: number };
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

const stars = (n: number) => {
  const k = Math.max(0, Math.min(3, Math.round(n)));
  return "★".repeat(k) + "☆".repeat(3 - k);
};

function isHintKey(e: KeyboardEvent): boolean {
  if (e.ctrlKey || e.metaKey || e.altKey) return false;
  if (e.code === "KeyT") return true;
  const k = e.key.toLowerCase();
  return k === "t" || k === "е";
}

function isEditable(el: EventTarget | null): boolean {
  if (!(el instanceof HTMLElement)) return false;
  const tag = el.tagName;
  return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || el.isContentEditable;
}

type Props = {
  onDuck?: (on: boolean) => void;
  ttsRate?: number;
  defaultGoal?: number;
  onOpenScanner?: () => void;
};

export default function WarehousePage({ onDuck, ttsRate = 1, defaultGoal = 2, onOpenScanner }: Props) {
  const [state, setState] = useState<State>("shelf");
  const [diff, setDiff] = useState<number | null>(null);
  const [mode, setMode] = useState<Mode>("quality");
  const [cards, setCards] = useState<EnWord[]>([]);
  const [counts, setCounts] = useState<Counts>({ today: 0, shelf: 0, away: 0, done: 0 });
  const [cap, setCap] = useState(5);
  const [open, setOpen] = useState<EnWord | null>(null);
  /** удерживаемая подсказка: ключ строки или null (как self._holding на десктопе) */
  const [holding, setHolding] = useState<number | null>(null);
  const [active, setActive] = useState<number>(WORD_KEY);
  const [sel, setSel] = useState<boolean[]>([]);
  const [scores, setScores] = useState<Record<number, number>>({});
  const [goal, setGoal] = useState(defaultGoal);
  const [qGoal, setQGoal] = useState(20);
  const [qFilled, setQFilled] = useState(0);
  const [qHint, setQHint] = useState("");
  const [qDoneKeys, setQDoneKeys] = useState<string[]>([]);
  const [qLeftToday, setQLeftToday] = useState(5);
  const [msg, setMsg] = useState("");
  const [msgTone, setMsgTone] = useState<Tone>("");
  const [fb, setFb] = useState<{ text: string; tone: Tone } | null>(null);

  const holdingRef = useRef<number | null>(null);
  const activeRef = useRef<number>(WORD_KEY);
  holdingRef.current = holding;
  activeRef.current = active;

  const reload = useCallback(async (keepOpenId?: number) => {
    const qs = new URLSearchParams({ state });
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
      const found = rows.find((c) => c.id === keepOpenId) || null;
      setOpen(found);
    } else {
      setOpen(null);
    }
  }, [state, diff]);

  useEffect(() => {
    void reload();
  }, [reload]);

  const sentsOf = (c: EnWord) => (c.sentences || []).slice(0, MAX_DIFF);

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
    setGoal(c.wh_goal || defaultGoal);
    setQGoal(c.q_goal || 20);
    setQFilled(c.q_filled || 0);
    setQHint(c.q_hint || "");
    setQDoneKeys(c.q_done_keys || []);
    setQLeftToday(c.left_today ?? cap);
    setOpen(c);
  }, [cap, defaultGoal]);

  const openNext = useCallback(() => {
    if (!open || cards.length < 2) return;
    const idx = cards.findIndex((c) => c.id === open.id);
    const next = cards[(idx + 1) % cards.length];
    if (next) openCard(next);
  }, [cards, open, openCard]);

  // Горячие клавиши в открытой карточке: T — подсказка удержанием, Esc — назад, → — следующая карточка.
  useEffect(() => {
    if (!open) return;
    const onDown = (e: KeyboardEvent) => {
      if (isEditable(e.target)) return;
      if (e.key === "Escape") {
        e.preventDefault();
        setHolding(null);
        setOpen(null);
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
      }
    };
    const onUp = (e: KeyboardEvent) => {
      if (isHintKey(e)) {
        setHolding(null);
      }
    };
    window.addEventListener("keydown", onDown);
    window.addEventListener("keyup", onUp);
    return () => {
      window.removeEventListener("keydown", onDown);
      window.removeEventListener("keyup", onUp);
    };
  }, [open, openNext]);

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
    void reload();
  };

  const shuffleList = () => {
    setCards((prev) => {
      const next = [...prev];
      for (let i = next.length - 1; i > 0; i -= 1) {
        const j = Math.floor(Math.random() * (i + 1));
        [next[i], next[j]] = [next[j], next[i]];
      }
      return next;
    });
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

  const changeGoal = async (n: number) => {
    if (!open) return;
    setGoal(n);
    await post("/api/english/warehouse/goal", { word_id: open.id, goal: n });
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

  /** Порт pages_warehouse.on_speech: два режима — «Качество (слоты)» и «Прогоны». */
  const onSpeech = async (sc: number, alts: string[]) => {
    if (!open || holdingRef.current !== null) return;
    if (!alts.length) return;
    const key = active;

    if (mode === "quality") {
      const group = key === WORD_KEY ? "A" : "B";
      const j = (await post("/api/english/warehouse/quality", {
        word_id: open.id,
        group,
        score: sc,
        si: key >= 0 ? key : null,
        self_rated: false,
      })) as QualityOut;
      const v = verdict(sc);
      setQFilled(j.filled ?? qFilled);
      setQGoal(j.goal ?? qGoal);
      setQHint(j.hint || "");
      if (j.done_keys) setQDoneKeys(j.done_keys);
      if (typeof j.left_today === "number") setQLeftToday(j.left_today);
      if (typeof j.cap === "number") setCap(j.cap);
      setScores((prev) => ({ ...prev, [key]: Math.max(prev[key] ?? 0, sc) }));

      if (j.result === "low") {
        setFb({ text: `Совпадение ${sc}% · нужно ≥ ${j.need ?? FLIP_OK}%`, tone: v.tone });
        return;
      }
      if (j.result === "cap") {
        setFb({ text: `Дневной лимит по карточке исчерпан (0/${j.cap}) — приходи завтра или открой другую`, tone: "amber" });
        return;
      }
      setFb(null);
      if (j.complete) {
        setMsg(`Карточка отработана · ${stars(j.stars || 0)} · ср. ${Math.round(j.avg || 0)}%`);
        setMsgTone("green");
        window.dispatchEvent(new Event("st-xp"));
        setState("done");
        void reload();
        return;
      }
      // Переходим к следующему элементу карточки
      const sents = sentsOf(open);
      const nextKey = key === WORD_KEY ? (sents.length ? 0 : WORD_KEY) : (key + 1 < sents.length ? key + 1 : WORD_KEY);
      setActive(nextKey);
      setMsg(
        j.result === "ok"
          ? `Слот засчитан (${j.filled}/${j.goal}) · ${sc}% · ${v.text}`
          : `${sc}% · ${v.text} · ${j.hint || ""}`,
      );
      setMsgTone(j.result === "ok" ? "green" : "cyan");
      window.dispatchEvent(new Event("st-xp"));
      return;
    }

    // Режим «Прогоны»
    const j = (await post("/api/english/warehouse/attempt", { word_id: open.id, key, score: sc })) as AttemptOut;
    const v = verdict(j.score);
    setScores(Object.fromEntries(Object.entries(j.scores || {}).map(([k, x]) => [Number(k), Number(x)])));
    if (!j.ok) {
      setFb({ text: `Совпадение ${j.score}% · нужно ≥ ${j.need}%`, tone: v.tone });
      return;
    }
    setFb(null);
    const xp = j.xp ? `  +${j.xp} XP` : "";
    const res = j.result || { status: "incomplete" };
    setActive(j.next_key);
    if (res.status === "weak") {
      setMsg(`Прогон слабый (ср. ${res.avg}%) — нужно ≥ ${PASS_QUALITY}%. Повтори все задания.`);
      setMsgTone("amber");
    } else if (res.status === "pass") {
      setMsg(`Прогон ${res.done}/${res.goal} засчитан · ${stars(res.stars || 0)} · ср. ${res.avg}%${xp}`);
      setMsgTone("cyan");
      setOpen({ ...open, wh_runs: j.runs, wh_goal: j.goal });
      window.dispatchEvent(new Event("st-xp"));
    } else if (res.status === "cleared") {
      setMsg(`Все прогоны готовы → ОТРАБОТАНО · ${stars(res.stars || 0)} · ср. ${res.avg}%${xp}`);
      setMsgTone("green");
      window.dispatchEvent(new Event("st-xp"));
      setState("done");
      void reload();
    } else {
      setMsg(key === WORD_KEY ? `Слово: ${j.score}% · ${v.text}${xp}` : `Предложение ${key + 1}: ${j.score}% · ${v.text}${xp}`);
      setMsgTone("green");
      window.dispatchEvent(new Event("st-xp"));
    }
  };

  if (open) {
    const sents = sentsOf(open);
    const slotCount = Math.max(1, qGoal);
    const line = (key: number, ru: string, en: string) => {
      const sc = scores[key];
      const done =
        mode === "quality"
          ? (key === WORD_KEY
              ? qDoneKeys.some((k) => k.startsWith("A"))
              : qDoneKeys.some((k) => k.startsWith(`B${key + 1}`))) || (sc ?? 0) >= FLIP_OK
          : (sc ?? 0) >= FLIP_OK;
      return (
        <div className="en-wh-line-wrap">
          <button
            type="button"
            className={`en-wh-line ${active === key ? "on" : ""}${done ? " ok" : ""}`}
            onClick={() => setActive(key)}
          >
            <strong>{holding === key ? en : ru || "—"}</strong>
            {sc != null && sc > 0 && (
              <span className={`en-wh-score tone-${verdict(sc).tone}`}>
                {done ? "✓ " : ""}
                {sc}%
              </span>
            )}
          </button>
          <button
            type="button"
            className="hud-btn en-wh-hint"
            title={t("en_hint_hold")}
            onPointerDown={() => setHolding(key)}
            onPointerUp={() => setHolding(null)}
            onPointerLeave={() => setHolding((h) => (h === key ? null : h))}
            onPointerCancel={() => setHolding(null)}
          >
            {t("en_hint_hold")}
          </button>
        </div>
      );
    };
    return (
      <section className="en-wh-card">
        <div className="bridge-actions">
          <button type="button" className="hud-btn" onClick={() => setOpen(null)}>
            ← {t("en_wh_list")}
          </button>
          {cards.length > 1 && (
            <button type="button" className="hud-btn" onClick={openNext}>
              → Следующая
            </button>
          )}
          <button
            type="button"
            className={`hud-btn ${mode === "quality" ? "amber" : ""}`}
            onClick={() => setMode("quality")}
          >
            Качество ({qFilled}/{qGoal})
          </button>
          <button
            type="button"
            className={`hud-btn ${mode === "passes" ? "amber" : ""}`}
            onClick={() => setMode("passes")}
          >
            Прогоны ({open.wh_runs || 0}/{goal})
          </button>
          {mode === "quality" ? (
            <label className="en-wh-qrow">
              Слотов:{" "}
              <select
                className="en-wh-goal"
                value={qGoal}
                onChange={(e) => void changeQualityGoal(Number(e.target.value))}
              >
                {QUALITY_CHOICES.map((n) => (
                  <option key={n} value={n}>
                    {n}
                  </option>
                ))}
              </select>
            </label>
          ) : (
            <label className="en-wh-qrow">
              {t("en_wh_goal")}{" "}
              <select
                className="en-wh-goal"
                value={goal}
                onChange={(e) => void changeGoal(Number(e.target.value))}
              >
                {PASS_CHOICES.map((n) => (
                  <option key={n} value={n}>
                    {n}
                  </option>
                ))}
              </select>
            </label>
          )}
        </div>

        {mode === "quality" ? (
          <div className="en-wh-qblock">
            <div className="en-wh-qrow">
              <span className="en-wh-qfrac">
                Слоты: {qFilled} / {qGoal}
              </span>
              <span className="muted">
                Сегодня осталось: {qLeftToday}/{cap}
              </span>
              {qHint && <span className="muted">· {qHint}</span>}
            </div>
            <div className="en-wh-slots" aria-label={`${qFilled}/${qGoal}`}>
              {Array.from({ length: slotCount }, (_, idx) => (
                <span
                  key={idx}
                  className={`en-wh-slot${idx < qFilled ? " on" : idx === qFilled ? " nxt" : ""}`}
                />
              ))}
            </div>
          </div>
        ) : (
          <p className="muted en-wh-rule">
            Прогон: слово и отмеченные предложения ≥ {FLIP_OK}% · средняя ≥ {PASS_QUALITY}%
          </p>
        )}

        {open.wh_state === "done" && (
          <div className="en-wh-banner">
            <div className="en-wh-stars">{stars(open.wh_stars || 0)}</div>
            <p className="muted">Отработано · ср. {Math.round(open.wh_avg || 0)}%</p>
          </div>
        )}

        <div className="inst-panel en-wh-face">
          {line(WORD_KEY, open.translation || open.my_tr || "", open.word)}
          {sents.map((s, idx) => (
            <div key={idx} className={`en-wh-sent-row${active === idx ? " on" : ""}`}>
              {mode === "passes" && (
                <input
                  type="checkbox"
                  checked={sel[idx] ?? false}
                  onChange={(e) => void toggleSel(idx, e.target.checked)}
                />
              )}
              {line(idx, s.ru || s.en, s.en)}
            </div>
          ))}
        </div>
        <div className="bridge-actions">
          <SpeakButton text={expectedFor(active)} rate={ttsRate} onDuck={onDuck} label={t("en_speak_en")} />
          <span className="muted">T — подсказка · Esc — список · → — следующая</span>
        </div>
        <MicTransmit
          key={`${open.id}:${active}:${mode}`}
          expected={expectedFor(active)}
          targetWord={open.word}
          mode={active === WORD_KEY ? "word" : "sentence"}
          wordId={open.id}
          soundsLike={open.sounds_like}
          enabled={holding === null && (mode === "quality" || active === WORD_KEY || !!sel[active])}
          onDuck={onDuck}
          onResult={(sc, _tr, alts) => void onSpeech(sc, alts)}
        />
        {fb && <p className={`en-wh-fb tone-${fb.tone}`}>{fb.text}</p>}
        {msg && <p className={`muted tone-${msgTone}`}>{msg}</p>}
      </section>
    );
  }

  const stripTitle =
    state === "away"
      ? `${t("en_wh_away")} · ${cards.length}`
      : state === "done"
        ? `${t("en_wh_done")} · ${cards.length}`
        : state === "today"
          ? t("en_wh_today").replace("{0}", String(cards.length))
          : `СКЛАД КАРТОЧЕК · ${cards.length}`;
  const stripHint =
    state === "away" ? t("en_wh_away_hint") : state === "done" ? t("en_wh_done_hint") : state === "today" ? t("en_wh_today_hint") : t("en_wh_strip_hint");
  const stripMeta =
    state === "away"
      ? t("en_wh_shelf_done").replace("{0}", String(counts.shelf)).replace("{1}", String(counts.done))
      : state === "done"
        ? t("en_wh_shelf_work").replace("{0}", String(counts.shelf)).replace("{1}", String(counts.away))
        : t("en_wh_in_work").replace("{0}", String(counts.away)).replace("{1}", String(counts.done));
  const emptyText =
    state === "away" ? t("en_wh_empty_away") : state === "done" ? t("en_wh_empty_done") : state === "today" ? t("en_wh_empty_today") : t("en_wh_empty");

  return (
    <section className="en-warehouse">
      <div className="en-wh-strip">
        <strong>{stripTitle}</strong>
        <span className="muted">{stripHint}</span>
        <span className="en-wh-frac">{stripMeta}</span>
      </div>

      <div className="bridge-actions en-wh-tabs">
        {(
          [
            ["shelf", t("en_wh_shelf")],
            ["away", t("en_wh_away")],
            ["done", t("en_wh_done")],
            ["today", t("en_wh_today").replace("{0}", String(counts.today))],
          ] as const
        ).map(([st, label]) => (
          <button
            key={st}
            type="button"
            className={`hud-btn ${state === st ? "amber" : ""}`}
            onClick={() => setState(st)}
          >
            {label}
          </button>
        ))}

        <span className="muted">{t("en_wh_diff")}</span>
        {([null, 1, 2, 3] as const).map((d) => (
          <button
            key={String(d)}
            type="button"
            className={`en-sm-chip ${diff === d ? "on" : ""}`}
            onClick={() => setDiff(d)}
          >
            {d === null ? t("en_all") : "★".repeat(d)}
          </button>
        ))}
      </div>

      <ul className="en-wh-list">
        {cards.map((c) => (
          <li key={c.id} className="en-wh-row">
            <button type="button" className="en-wh-row-main" onClick={() => openCard(c)}>
              <strong>{c.translation || c.word}</strong>
              <span className="muted">
                #{c.rank || "—"} · {(c.pos || "").toUpperCase()}
                {c.n_sents != null ? ` · ${t("en_wh_sents").replace("{0}", String(c.n_sents))}` : ""}
                {state !== "done" && c.q_goal ? ` · ${t("en_wh_qfrac").replace("{0}", String(c.q_filled ?? 0)).replace("{1}", String(c.q_goal))}` : ""}
                {c.wh_stars ? t("en_wh_passed").replace("{0}", String(Math.round(c.wh_avg || 0))) : ""}
              </span>
            </button>
            <div className="en-wh-row-act">
              <span className={c.wh_stars ? "en-wh-stars" : "muted"}>
                {c.wh_stars ? stars(c.wh_stars) : t("en_wh_not_done")}
              </span>
              {state === "shelf" || state === "today" ? (
                <button type="button" className="hud-btn" onClick={() => void move(c.id, "away")}>
                  {t("en_wh_to_work")}
                </button>
              ) : (
                <button type="button" className="hud-btn" onClick={() => void move(c.id, "shelf")}>
                  {t("en_wh_to_shelf")}
                </button>
              )}
              <button type="button" className="hud-btn amber" onClick={() => openCard(c)}>
                {t("en_wh_open")}
              </button>
            </div>
          </li>
        ))}
        {!cards.length && <li className="muted en-wh-empty">{emptyText}</li>}
      </ul>
      <div className="bridge-actions en-wh-foot">
        {cards.length > 1 && (
          <button type="button" className="hud-btn" onClick={shuffleList}>
            {t("en_wh_shuffle")}
          </button>
        )}
        {!cards.length && onOpenScanner && (
          <button type="button" className="hud-btn" onClick={onOpenScanner}>
            {t("en_open_scanner")}
          </button>
        )}
        {state !== "shelf" && (
          <button type="button" className="hud-btn" onClick={() => setState("shelf")}>
            {t("en_wh_shelf")}
          </button>
        )}
        {state === "shelf" && counts.away > 0 && (
          <button type="button" className="hud-btn" onClick={() => setState("away")}>
            {t("en_wh_away")} ({counts.away})
          </button>
        )}
        {state === "shelf" && counts.done > 0 && (
          <button type="button" className="hud-btn" onClick={() => setState("done")}>
            {t("en_wh_done")} ({counts.done})
          </button>
        )}
      </div>
      {msg && <p className={`muted tone-${msgTone}`}>{msg}</p>}
    </section>
  );
}
