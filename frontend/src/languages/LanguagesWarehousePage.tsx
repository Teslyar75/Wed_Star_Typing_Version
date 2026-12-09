/** Склад карточек языка: полка, работа и качество — как в английском отсеке. */
import { useEffect, useState } from "react";
import { t } from "../i18n";
import MicTransmit from "../english/MicTransmit";
import SpeakButton from "../english/SpeakButton";
import type { LangCode, LanguageProfile, LanguageProgress } from "./types";
import {
  fetchLanguageWarehouseCards,
  postLanguageWarehouseAttempt,
  postLanguageWarehouseMove,
} from "./api";
import type { LangWordRow } from "./api";

type Props = {
  lang: LangCode;
  profile: LanguageProfile;
  progress: LanguageProgress;
  settings: LanguageProgress["settings"] | null;
  onDuck: (on: boolean) => void;
  onOpenScanner: (word: string) => void;
  onBack: () => void;
};

type WhState = "today" | "shelf" | "away" | "done";
type SentMode = "C" | "B" | "D";
type Tone = "" | "green" | "amber" | "red" | "cyan";
type Counts = { today: number; shelf: number; away: number; done: number };
type Sentence = NonNullable<LangWordRow["sentences"]>[number];

const QUALITY = [5, 10, 15, 20] as const;
const WORD_KEY = -1;
const VOICES: Record<string, string> = { de: "de-DE", fr: "fr-FR", es: "es-ES", it: "it-IT" };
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

function fmt(key: string, ...args: Array<string | number>): string {
  const raw = t(key) || key;
  return args.reduce<string>((text, value, i) => text.replaceAll(`{${i}}`, String(value)), raw);
}

function posShort(pos: string): string {
  const key = (pos || "").toLowerCase();
  return POS_SHORT[key] || (pos || "").toUpperCase() || "—";
}

function diffText(n: number): string {
  if (n >= 3) return t("en_wh_d3");
  if (n === 2) return t("en_wh_d2");
  return t("en_wh_d1");
}

function sentEn(s: Sentence | undefined): string {
  return s?.text || s?.en || "";
}

function sentRu(s: Sentence | undefined): string {
  return s?.ru || s?.translation || "";
}

export default function LanguagesWarehousePage({ lang, onDuck, onOpenScanner, onBack }: Props) {
  const [state, setState] = useState<WhState>("shelf");
  const [diff, setDiff] = useState<number | null>(null);
  const [q, setQ] = useState("");
  const [appliedQ, setAppliedQ] = useState("");
  const [rev, setRev] = useState(0);
  const [cards, setCards] = useState<LangWordRow[]>([]);
  const [counts, setCounts] = useState<Counts>({ today: 0, shelf: 0, away: 0, done: 0 });
  const [loading, setLoading] = useState(false);
  const [open, setOpen] = useState<LangWordRow | null>(null);
  const [sentMode, setSentMode] = useState<SentMode>("C");
  const [active, setActive] = useState<number>(WORD_KEY);
  const [holding, setHolding] = useState<number | null>(null);
  const [sel, setSel] = useState<Record<number, boolean>>({});
  const [fb, setFb] = useState<{ tone: Tone; text: string } | null>(null);
  const [msg, setMsg] = useState("");
  const [msgTone, setMsgTone] = useState<Tone>("");

  useEffect(() => {
    let cancel = false;
    setCards([]);
    setOpen(null);
    setLoading(true);
    fetchLanguageWarehouseCards(lang, {
      state,
      diff: diff || undefined,
      q: appliedQ || undefined,
    })
      .then((data) => {
        if (cancel) return;
        setCards(data.cards.filter((card) => !card.lang || card.lang === lang));
        setCounts(data.counts);
      })
      .catch(() => {
        if (!cancel) setCards([]);
      })
      .finally(() => {
        if (!cancel) setLoading(false);
      });
    return () => {
      cancel = true;
    };
  }, [lang, state, diff, appliedQ, rev]);

  useEffect(() => {
    if (!open) return;
    const down = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA") return;
      if (e.code === "KeyT" && !e.repeat && !e.ctrlKey && !e.metaKey && !e.altKey) setHolding(active);
    };
    const up = (e: KeyboardEvent) => {
      if (e.code === "KeyT") setHolding(null);
    };
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    return () => {
      window.removeEventListener("keydown", down);
      window.removeEventListener("keyup", up);
    };
  }, [open, active]);

  const reload = () => setRev((n) => n + 1);

  const openCard = (row: LangWordRow) => {
    setOpen(row);
    setActive(WORD_KEY);
    setHolding(null);
    setSel({});
    setFb(null);
    setSentMode("C");
  };

  const move = async (slug: string, next: "shelf" | "away" | "set" | "done") => {
    try {
      const res = await postLanguageWarehouseMove(lang, slug, next);
      setMsg(next === "set" ? t("en_wh_back_set") : "");
      setMsgTone("cyan");
      if (next === "set") setOpen(null);
      else setOpen((c) => (c && c.slug === slug ? { ...c, wh_state: res.state, known: res.known } : c));
      reload();
    } catch (e) {
      console.error(e);
    }
  };

  const changeGoal = async (n: number) => {
    if (!open) return;
    try {
      const res = await postLanguageWarehouseAttempt(lang, { slug: open.slug, score: 0, goal: n });
      setOpen((c) => (c ? { ...c, q_filled: res.filled, q_goal: res.goal, wh_state: res.state, wh_stars: res.stars } : c));
      if (res.complete) reload();
    } catch (e) {
      console.error(e);
    }
  };

  const onSpeech = async (score: number) => {
    if (!open) return;
    try {
      const res = await postLanguageWarehouseAttempt(lang, { slug: open.slug, score });
      setOpen((c) => (c ? { ...c, q_filled: res.filled, q_goal: res.goal, wh_state: res.state, wh_stars: res.stars } : c));
      if (score >= 80) setFb({ tone: "green", text: fmt("en_wh_slot_ok", res.filled, res.goal) });
      else setFb({ tone: "amber", text: fmt("en_wh_need", score, 80) });
      if (res.complete) {
        setMsg(fmt("en_wh_cleared", "★".repeat(Math.max(1, res.stars)), score));
        setMsgTone("green");
        reload();
      }
    } catch (e) {
      console.error(e);
    }
  };

  if (open) {
    const sents = open.sentences || [];
    const qFilled = open.q_filled ?? 0;
    const qGoal = open.q_goal ?? 20;
    const doneCard = open.wh_state === "done";
    const marked = sents.filter((_, idx) => sel[idx]).length;
    const modeHint = sentMode === "B" ? t("en_wh_mode_b") : sentMode === "D" ? t("en_wh_mode_d") : t("en_wh_mode_c");
    const activeLab = active === WORD_KEY ? t("en_wh_grp_a") : modeHint;
    const expectedFor = (key: number) => (key === WORD_KEY ? open.word : sentEn(sents[key]) || open.word);
    const activeEn = expectedFor(active);
    const activeRu = active === WORD_KEY ? open.translation || "—" : sentRu(sents[active]) || "—";
    const showEn = holding === active || sentMode === "B" || doneCard;
    const slotCount = Math.max(1, Math.min(qGoal, 20));
    return (
      <section className="en-warehouse lang-warehouse" data-testid="lang-warehouse">
        <header className="en-sm-strip en-wh-stripbar">
          <div className="en-sm-strip-bar" aria-hidden />
          <div className="en-sm-strip-main">
            <h2 className="en-sm-title">{t("en_wh_quality")}</h2>
            <p className="en-sm-hint">
              <strong>{open.word}</strong>
              {" · "}
              <span className="muted">
                #{open.rank || "—"} · {posShort(open.pos)} · {fmt("en_wh_marked", marked)} · {fmt("en_wh_sents", sents.length)}
              </span>
            </p>
          </div>
          <div className="bridge-actions">
            <button type="button" className="hud-btn" onClick={() => setOpen(null)}>
              {t("en_wh_list_btn")}
            </button>
            {open.wh_state === "away" || open.wh_state === "done" ? (
              <button type="button" className="hud-btn" onClick={() => void move(open.slug, "shelf")}>
                {t("en_wh_to_shelf")}
              </button>
            ) : (
              <button type="button" className="hud-btn amber" onClick={() => void move(open.slug, "away")}>
                {t("en_wh_to_work")}
              </button>
            )}
            <button type="button" className="hud-btn" onClick={() => void move(open.slug, "set")}>
              {t("en_wh_to_set")}
            </button>
          </div>
        </header>

        {doneCard ? (
          <div className="en-wh-banner">
            <strong>{t("en_wh_done_banner")}</strong>
            <div className="en-wh-stars">{"★".repeat(open.wh_stars || 0)}{"☆".repeat(Math.max(0, 3 - (open.wh_stars || 0)))}</div>
          </div>
        ) : (
          <>
            <div className="en-wh-qblock">
              <div className="en-wh-qrow">
                <span>{t("en_wh_q_label")}</span>
                {QUALITY.map((n) => (
                  <button key={n} type="button" className={`en-sm-chip${qGoal === n ? " on" : ""}`} onClick={() => void changeGoal(n)}>
                    {n}
                  </button>
                ))}
                <span className="en-wh-qfrac">{qFilled} / {qGoal}</span>
              </div>
              <p className="muted en-wh-legend">{t("en_wh_quality_hint")}</p>
              <div className="en-wh-slots" aria-label={`${qFilled}/${qGoal}`}>
                {Array.from({ length: slotCount }, (_, idx) => (
                  <span key={idx} className={`en-wh-slot${idx < qFilled ? " on" : idx === qFilled ? " nxt" : ""}`} />
                ))}
              </div>
            </div>
            <div className="bridge-actions en-wh-modes">
              <span className="muted">{t("en_wh_mode")}</span>
              {(["C", "B", "D"] as const).map((m) => (
                <button key={m} type="button" className={`en-sm-chip${sentMode === m ? " on" : ""}`} onClick={() => setSentMode(m)}>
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
              <button type="button" className={`en-wh-line${active === WORD_KEY ? " on" : ""}`} onClick={() => setActive(WORD_KEY)}>
                <span>
                  <strong>{holding === WORD_KEY ? open.word : open.translation || "—"}</strong>
                  <span className="en-wh-en">{open.word}</span>
                </span>
              </button>
            </div>
            {sents.map((s, idx) => {
              const reveal = holding === idx || sentMode === "B" || doneCard;
              return (
                <div key={idx} className={`en-wh-sent-row${active === idx ? " on" : ""}`}>
                  <input
                    type="checkbox"
                    aria-label={t("en_wh_check")}
                    checked={sel[idx] ?? false}
                    onChange={(e) => setSel((prev) => ({ ...prev, [idx]: e.target.checked }))}
                  />
                  <button type="button" className={`en-wh-line${active === idx ? " on" : ""}`} onClick={() => setActive(idx)}>
                    <span>
                      <strong>{reveal ? sentEn(s) || sentRu(s) : sentRu(s) || sentEn(s)}</strong>
                      {reveal && sentRu(s) ? <span className="en-wh-en">{sentEn(s)}</span> : null}
                    </span>
                  </button>
                </div>
              );
            })}
          </div>
          <div className="en-wh-side inst-panel">
            <div className="en-wh-active-lab">{activeLab}</div>
            <p className="en-wh-active-text">{showEn ? activeEn : activeRu}</p>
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
              <SpeakButton text={activeEn} rate={1} lang={VOICES[lang] || "en-US"} onDuck={onDuck} label={t("en_wh_voice")} />
            </div>
            <MicTransmit
              key={`${open.slug}:${active}:${sentMode}`}
              expected={activeEn}
              targetWord={open.word}
              lang={VOICES[lang] || "en-US"}
              mode={active === WORD_KEY ? "word" : "sentence"}
              enabled={holding === null && (active === WORD_KEY || !!sel[active])}
              onDuck={onDuck}
              onResult={(score) => void onSpeech(score)}
            />
            {fb && <p className={`en-wh-fb tone-${fb.tone}`}>{fb.text}</p>}
          </div>
        </div>
        <footer className="en-wh-card-foot">
          <p className="muted">{fmt("en_wh_remain", Math.max(0, qGoal - qFilled), qGoal, modeHint)}</p>
          <div className="bridge-actions">
            <button type="button" className="hud-btn" onClick={() => setOpen(null)}>
              {t("en_wh_list_btn")}
            </button>
            {cards.length > 1 && (
              <button
                type="button"
                className="hud-btn"
                onClick={() => {
                  const i = cards.findIndex((c) => c.slug === open.slug);
                  const next = cards[(i + 1) % cards.length];
                  if (next) openCard(next);
                }}
              >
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
    <section className="en-warehouse lang-warehouse" data-testid="lang-warehouse">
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
        <button type="button" className="hud-btn" onClick={onBack}>
          ← {t("back")}
        </button>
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
        <form
          className="en-sets-split-search"
          onSubmit={(e) => {
            e.preventDefault();
            setAppliedQ(q.trim());
          }}
        >
          <input className="en-scan-input" value={q} onChange={(e) => setQ(e.target.value)} placeholder={t("search_placeholder")} />
          <button type="submit" className="hud-btn">{t("docs_search")}</button>
        </form>
      </div>

      <ul className="en-wh-list en-wh-scroll">
        {loading && !cards.length && <li className="muted en-wh-empty">{t("loading")}…</li>}
        {cards.map((c) => {
          const n = c.n_sents || (c.sentences || []).length;
          const dn = c.difficulty_n || c.diff || 1;
          return (
            <li key={c.slug} className="en-wh-row">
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
                  <button type="button" className="hud-btn" onClick={() => void move(c.slug, "shelf")}>{t("en_wh_to_shelf")}</button>
                ) : (
                  <button type="button" className="hud-btn amber" onClick={() => void move(c.slug, "away")}>{t("en_wh_to_work")}</button>
                )}
                <button type="button" className="hud-btn" onClick={() => openCard(c)}>{t("en_wh_open")}</button>
                <button type="button" className="hud-btn" onClick={() => void move(c.slug, "set")}>{t("en_wh_to_set")}</button>
              </div>
            </li>
          );
        })}
        {!loading && !cards.length && (
          <li className="muted en-wh-empty">
            {empty}{" "}
            <button type="button" className="hud-btn" onClick={() => onOpenScanner("")}>{t("en_open_scanner")}</button>
          </li>
        )}
      </ul>
      <footer className="bridge-actions">
        {cards.length > 1 && (
          <button
            type="button"
            className="hud-btn"
            onClick={() => setCards((prev) => {
              const next = [...prev];
              for (let i = next.length - 1; i > 0; i -= 1) {
                const j = Math.floor(Math.random() * (i + 1));
                const tmp = next[i];
                next[i] = next[j];
                next[j] = tmp;
              }
              return next;
            })}
          >
            {t("en_wh_shuffle")}
          </button>
        )}
        {state === "shelf" && (
          <>
            <button type="button" className="hud-btn" onClick={() => setState("away")}>{t("en_wh_away")} ({counts.away})</button>
            <button type="button" className="hud-btn" onClick={() => setState("done")}>{t("en_wh_done")} ({counts.done})</button>
          </>
        )}
      </footer>
      {msg && <p className={`muted tone-${msgTone}`}>{msg}</p>}
    </section>
  );
}
