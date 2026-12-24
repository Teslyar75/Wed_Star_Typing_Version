/**
 * «Путь» A1–C2: слева ☰ уровни и уроки, справа урок — наборы, карточки, проверка речи.
 * Те же уроки и тот же прогресс, что в «Мобильном модуле» (десктоп — stamina/languages/path_page.py).
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { t } from "../i18n";
import Tr from "../i18n/lazyTr";
import MicTransmit from "../english/MicTransmit";
import SpeakButton from "../english/SpeakButton";
import { PROGRESS_EVENT } from "../mobileModule/moduleBridge";
import { isAbortError } from "../shell/requestEpoch";
import {
  fetchCard, fetchLesson, fetchLevel, PathError, postResult,
  type PathBlock, type PathCard, type PathInfo, type PathItem, type PathKind, type PathLesson, type PathLevel,
  type PathResult, type PathStatus, type PathTitle,
} from "./pathApi";
import type { DrillLaunch } from "./DrillsPage";
import "./path.css";

const LOCALE: Record<string, string> = { en: "en-US", de: "de-DE", fr: "fr-FR", es: "es-ES", it: "it-IT" };
const STATUSES: PathStatus[] = ["not_started", "in_progress", "mastered", "needs_review"];
/** Карточек в маленьком блоке — как в модуле. */
const MINI = 6;

type Place = { level: string; n: number };
const placeKey = (code: string) => `st_path:${code}`;

function readPlace(code: string): Place {
  try {
    const v = JSON.parse(localStorage.getItem(placeKey(code)) || "null") as Place | null;
    if (v && typeof v.level === "string" && Number.isInteger(v.n) && v.n > 0) return v;
  } catch {
    /* битое значение или приватный режим */
  }
  return { level: "", n: 0 };
}

const fill = (key: string, ...args: (string | number)[]) =>
  args.reduce<string>((s, a, i) => s.replace(`{${i}}`, String(a)), t(key));

function Title({ x }: { x: PathTitle }) {
  return (
    <>
      <Tr text={x.topic.ru} />
      {x.part ? ` · ${x.style === "part" ? fill("path_part", x.part) : x.part}` : ""}
    </>
  );
}

function Dot({ info }: { info: PathInfo }) {
  return <i className="path-dot" data-status={info.status} title={t(`path_${info.status}`)} />;
}

type Props = {
  code: string;
  /** открыть тренажёр со словами урока */
  onDrill?: (x: DrillLaunch) => void;
  onDuck?: (on: boolean) => void;
};

export default function PathPage({ code, onDrill, onDuck }: Props) {
  const [place, setPlace] = useState<Place>(() => readPlace(code));
  const [level, setLevel] = useState<PathLevel | null>(null);
  const [lesson, setLesson] = useState<PathLesson | null>(null);
  const [kind, setKind] = useState<PathKind>("words");
  const [cardKey, setCardKey] = useState<string | null>(null);
  const [menuOpen, setMenuOpen] = useState(() => window.innerWidth > 720);
  const [focus, setFocus] = useState(false);
  const [error, setError] = useState("");
  const [stamp, setStamp] = useState(0);
  /** что уже загружено: ответ сам уточняет уровень, второй раз его не спрашиваем */
  const got = useRef("");
  const refresh = useCallback(() => setStamp((x) => x + 1), []);

  useEffect(() => {
    if (got.current === `${place.level}:${stamp}`) return;
    const ac = new AbortController();
    setError("");
    fetchLevel(code, place.level, ac.signal)
      .then((d) => {
        if (!Array.isArray(d.lessons)) throw new PathError(502);
        got.current = `${d.level}:${stamp}`;
        setLevel(d);
        // Первый вход и новый уровень: сразу урок, на котором пилот остановился.
        setPlace((p) => {
          const n = p.level === d.level && p.n >= 1 && p.n <= d.lessons.length ? p.n : Math.max(0, d.next) + 1;
          return p.level === d.level && p.n === n ? p : { level: d.level, n };
        });
      })
      .catch((e) => {
        if (!isAbortError(e)) setError(t("path_error"));
      });
    return () => ac.abort();
  }, [code, place.level, stamp]);

  const open = level?.level === place.level && level.unlocked && place.n > 0;
  useEffect(() => {
    if (!open) return;
    const ac = new AbortController();
    fetchLesson(code, place.level, place.n, ac.signal)
      .then((d) => {
        setLesson(d);
        setKind((k) => (d.blocks.some((b) => b.kind === k) ? k : d.blocks[0]?.kind ?? "words"));
        try {
          localStorage.setItem(placeKey(code), JSON.stringify(place));
        } catch {
          /* приватный режим */
        }
      })
      .catch((e) => {
        if (!isAbortError(e)) setError(t("path_error"));
      });
    return () => ac.abort();
  }, [code, place, open, stamp]);

  useEffect(() => {
    window.addEventListener(PROGRESS_EVENT, refresh);
    return () => window.removeEventListener(PROGRESS_EVENT, refresh);
  }, [refresh]);

  useEffect(() => {
    if (!focus) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.preventDefault();
      e.stopPropagation();
      setFocus(false);
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [focus]);

  const go = (n: number, lv = place.level) => {
    setCardKey(null);
    if (lv !== place.level) setLesson(null);
    setKind("words");
    setPlace({ level: lv, n });
    if (window.innerWidth <= 720 && n) setMenuOpen(false);
  };

  const shown = open && lesson?.level === place.level && lesson.index === place.n ? lesson : null;
  const block = shown?.blocks.find((b) => b.kind === kind) ?? null;

  /** «Продолжить»: следующая карточка урока, а если урок пройден — следующий урок уровня. */
  const carryOn = () => {
    if (!level) return;
    if (shown && shown.next >= 0) {
      const b = shown.blocks[shown.next];
      setKind(b.kind);
      setCardKey(b.items[Math.max(0, b.next)].key);
    } else if (level.next >= 0) go(level.next + 1);
  };

  const cls = `path-page${focus ? " is-focus" : ""}${menuOpen ? "" : " is-menu-closed"}`;
  return (
    <div className={cls} data-testid="path-page">
      <div className="path-bar">
        <button
          type="button" className={`hud-btn${menuOpen ? " on" : ""}`} data-path-burger aria-pressed={menuOpen}
          title={t("path_lessons")} aria-label={t("path_lessons")} onClick={() => setMenuOpen((v) => !v)}
        >
          ☰
        </button>
        <h2>{t("path_title")}</h2>
        <button
          type="button" className="hud-btn" data-path-focus aria-pressed={focus} title={t("en_gram_screen_hint")}
          onClick={() => setFocus((v) => !v)}
        >
          {focus ? t("en_gram_screen_exit") : t("en_gram_screen")}
        </button>
        {level?.unlocked && (
          <span className="muted">
            {fill("path_level_progress", level.info.pct, level.info.done, level.info.total)}
          </span>
        )}
        {open && (
          <button
            type="button" className="hud-btn amber path-next" data-path-continue onClick={carryOn}
            disabled={level.next < 0 && (!shown || shown.next < 0)}
          >
            {level.next < 0 ? t("path_level_done") : `▶ ${t("path_continue")}`}
          </button>
        )}
      </div>
      {error && <p className="path-error" role="alert">{error}</p>}
      <div className="path-grid">
        <aside className="path-side inst-panel">
          <div className="path-levels">
            {(level?.levels ?? []).map((lv) => (
              <button
                key={lv} type="button" data-path-level={lv} className={`hud-btn ${lv === place.level ? "amber" : ""}`}
                onClick={() => lv !== place.level && go(0, lv)}
              >
                {lv}
              </button>
            ))}
          </div>
          <div className="path-lessons">
            {(level?.level === place.level ? level.lessons : []).map((x) => (
              <button
                key={x.id} type="button" data-path-lesson={x.index} aria-current={x.index === place.n || undefined}
                className={`path-row${x.index === place.n ? " on" : ""}`} onClick={() => go(x.index)}
              >
                <Dot info={x.info} />
                <b>{x.index}</b>
                <span><Title x={x} /></span>
                <small>{x.info.pct}%</small>
              </button>
            ))}
          </div>
        </aside>
        <section className="path-main">
          {level?.level === place.level && !level.unlocked && (
            <p className="inst-panel path-locked" data-path-locked>🔒 {level.hint ? <Tr text={level.hint.ru} /> : null}</p>
          )}
          {open && !shown && !error && <p className="muted">…</p>}
          {shown && (
            <>
              <header className="path-head">
                <h3>{fill("path_lesson_n", shown.index)} · <Title x={shown} /></h3>
                <span className="muted">
                  {fill("path_lesson_progress", shown.info.pct, shown.info.done, shown.info.total)}
                </span>
              </header>
              <div className="path-blocks" role="tablist">
                {shown.blocks.map((b) => (
                  <button
                    key={b.kind} type="button" role="tab" aria-selected={b.kind === kind} data-path-block={b.kind}
                    className={`hud-btn ${b.kind === kind ? "on active" : ""}`}
                    onClick={() => {
                      setKind(b.kind);
                      setCardKey(null);
                    }}
                  >
                    <Dot info={b.info} /> {t(`path_kind_${b.kind}`)} · {b.items.length}
                  </button>
                ))}
                {onDrill && !cardKey && (
                  <span className="path-drills" data-path-drills>
                    <span className="muted">{t("drill_lesson")}</span>
                    {(code === "en" ? (["dictation", "shadow"] as const) : (["dictation", "shadow", "gender"] as const)).map((name) => (
                      <button
                        key={name} type="button" className="hud-btn amber" data-path-drill={name}
                        onClick={() => onDrill({ name, level: place.level, lesson: place.n })}
                      >
                        {t(`drill_${name}`)}
                      </button>
                    ))}
                  </span>
                )}
              </div>
              {block && !cardKey && <SetView key={block.kind + shown.id} block={block} onOpen={setCardKey} />}
              {block && cardKey && (
                <CardView
                  key={cardKey} code={code} place={place} items={block.items} itemKey={cardKey} onDuck={onDuck}
                  onOpen={setCardKey} onSaved={refresh}
                />
              )}
            </>
          )}
        </section>
      </div>
    </div>
  );
}

function SetView({ block, onOpen }: { block: PathBlock; onOpen: (key: string) => void }) {
  const [only, setOnly] = useState<PathStatus | null>(null);
  const items = only ? block.items.filter((x) => x.info.status === only) : block.items;
  const parts: PathItem[][] = [];
  for (let i = 0; i < items.length; i += MINI) parts.push(items.slice(i, i + MINI));
  return (
    <>
      <div className="path-filter">
        <button type="button" className={`hud-btn ${only ? "" : "on active"}`} onClick={() => setOnly(null)}>
          {t("path_all")} · {block.items.length}
        </button>
        {STATUSES.map((s) => (
          <button
            key={s} type="button" data-path-filter={s} className={`hud-btn ${only === s ? "on active" : ""}`}
            onClick={() => setOnly(only === s ? null : s)}
          >
            <i className="path-dot" data-status={s} /> {t(`path_${s}`)} ·{" "}
            {block.items.filter((x) => x.info.status === s).length}
          </button>
        ))}
      </div>
      <div className="path-scroll" data-path-set>
        {parts.map((part, i) => (
          <section key={part[0].key}>
            {parts.length > 1 && <h4 className="muted">{fill("path_mini", i + 1)}</h4>}
            <div className="path-tiles">
              {part.map((x) => (
                <button
                  key={x.key} type="button" className="path-tile" data-path-item={x.key} data-status={x.info.status}
                  onClick={() => onOpen(x.key)}
                >
                  <span className="path-tile-top">
                    <strong>{x.num ? `${x.num} · ` : ""}{x.kind === "grammar" ? <Tr text={x.label} /> : x.label}</strong>
                    <small>{x.info.pct}%</small>
                  </span>
                  <span className="muted"><Tr text={x.ru || x.detail} /></span>
                </button>
              ))}
            </div>
          </section>
        ))}
        {!items.length && <p className="muted">{t("path_empty")}</p>}
      </div>
    </>
  );
}

type CardProps = {
  code: string;
  place: Place;
  items: PathItem[];
  itemKey: string;
  onOpen: (key: string | null) => void;
  onSaved: () => void;
  onDuck?: (on: boolean) => void;
};

function CardView({ code, place, items, itemKey, onOpen, onSaved, onDuck }: CardProps) {
  const [card, setCard] = useState<PathCard | null>(null);
  /** что проверяет микрофон: −1 — само слово, иначе номер примера или времени */
  const [step, setStep] = useState(-1);
  const [error, setError] = useState("");
  const alive = useRef(true);
  const lang = LOCALE[code] ?? "en-US";
  const at = items.findIndex((x) => x.key === itemKey);

  useEffect(() => {
    alive.current = true;
    const ac = new AbortController();
    fetchCard(code, place.level, place.n, itemKey, ac.signal)
      .then((c) => {
        setCard(c);
        if (c.kind === "verb" || c.kind === "grammar") setStep(c.steps.length ? 0 : -1);
      })
      .catch((e) => {
        if (!isAbortError(e)) setError(t("path_error"));
      });
    return () => {
      alive.current = false;
      ac.abort();
    };
  }, [code, place, itemKey]);

  const save = async (body: Omit<PathResult, "key">) => {
    try {
      const c = await postResult(code, place.level, place.n, { key: itemKey, ...body });
      onSaved();
      if (alive.current) {
        setCard(c);
        setError("");
      }
    } catch (e) {
      if (alive.current) setError(t(e instanceof PathError && e.status === 401 ? "path_login" : "path_save_error"));
    }
  };

  const cur = card && step >= 0 ? card.steps[step] : null;
  const known = card?.info.status === "mastered";
  return (
    <>
      <div className="path-card-nav">
        <button type="button" className="hud-btn" data-path-back onClick={() => onOpen(null)}>← {t("path_to_set")}</button>
        <span className="muted">{at + 1} / {items.length}</span>
        <button type="button" className="hud-btn" disabled={at <= 0} onClick={() => onOpen(items[at - 1].key)}>
          ‹ {t("path_prev_card")}
        </button>
        <button
          type="button" className="hud-btn amber" data-path-next-card disabled={at < 0 || at >= items.length - 1}
          onClick={() => onOpen(items[at + 1].key)}
        >
          {t("path_next_card")} ›
        </button>
      </div>
      {error && <p className="path-error" role="alert">{error}</p>}
      {!card && !error && <p className="muted">…</p>}
      {card && (
        <>
          <div className="path-scroll path-card" data-path-card={card.key}>
            <header className="path-word">
              <strong lang={code}>{card.kind === "grammar" ? <Tr text={card.label} /> : card.label}</strong>
              {card.kind !== "grammar" && <SpeakButton text={card.say} lang={lang} label="🔊" onDuck={onDuck} />}
              {card.ipa && <span className="muted">{card.ipa}</span>}
              {(card.num || card.affix || card.tag) && <span className="path-tag">{card.num || card.affix || card.tag}</span>}
              <span className="path-status" data-status={card.info.status}>
                {t(`path_${card.info.status}`)} · {card.info.pct}%
              </span>
              <button
                type="button" className={`hud-btn ${known ? "" : "amber"}`} data-path-known
                onClick={() => void save({ mark: "known" })} disabled={known}
              >
                ✓ {t("path_know")}
              </button>
              <button type="button" className="hud-btn" data-path-review onClick={() => void save({ mark: "review" })}>
                ↻ {t("path_repeat")}
              </button>
            </header>
            {card.ru && <p className="path-ru"><Tr text={card.ru} /></p>}
            {card.forms && (
              <p className="path-forms">
                {card.forms.filter(Boolean).join(" · ")}
                {card.irregular && <span className="path-tag">{t("path_irregular")}</span>}
              </p>
            )}
            {card.detail && <p className="muted"><Tr text={card.detail} /></p>}
            {card.theory.map((x, i) => (
              <section key={i} className="path-theory">
                {x.h && <h4><Tr text={x.h} /></h4>}
                {x.p && <p><Tr text={x.p} /></p>}
                {x.formula && <code>{x.formula}</code>}
              </section>
            ))}
            {card.steps.length > 0 && (
              <h4>
                {t(card.kind === "verb" ? "path_tenses" : "path_examples")} · {card.steps.length}{" "}
                <small className="muted">{t("path_pass_hint")}</small>
              </h4>
            )}
            {card.steps.map((s, i) => (
              <div
                key={i} className={`path-step${i === step ? " on" : ""}`} data-path-step={i} data-status={s.info.status}
                onClick={() => setStep(i)}
              >
                <button
                  type="button" className="hud-btn" aria-pressed={i === step} title={t("path_say_step")}
                  aria-label={t("path_say_step")} onClick={() => setStep(i)}
                >
                  🎤
                </button>
                <div>
                  {s.tense && <b>{s.tense} <small className="muted"><Tr text={s.tense_ru} /></small></b>}
                  <p lang={code}>{s.en}</p>
                  <p className="muted"><Tr text={s.ru} /></p>
                  {s.forms && i === step && (
                    <dl>
                      {s.forms.map(([mode, text]) => (
                        <div key={mode}><dt>{t(`path_${mode}`)}</dt><dd>{text}</dd></div>
                      ))}
                    </dl>
                  )}
                </div>
                <span className="path-step-side" onClick={(e) => e.stopPropagation()}>
                  <small>{s.info.pct}%</small>
                  <SpeakButton text={s.en} lang={lang} label="🔊" onDuck={onDuck} />
                  {card.kind === "verb" && (
                    <>
                      <button
                        type="button" className="hud-btn" title={t("path_know")} aria-label={t("path_know")}
                        onClick={() => void save({ step: i, mark: "known" })}
                      >
                        ✓
                      </button>
                      <button
                        type="button" className="hud-btn" title={t("path_repeat")} aria-label={t("path_repeat")}
                        onClick={() => void save({ step: i, mark: "review" })}
                      >
                        ↻
                      </button>
                    </>
                  )}
                </span>
              </div>
            ))}
          </div>
          {(cur || card.kind !== "grammar") && (
            <div className="path-mic" data-path-mic={step}>
              <p>
                {card.kind !== "grammar" && card.kind !== "verb" && step >= 0 && (
                  <button type="button" className="hud-btn" onClick={() => setStep(-1)}>{t("path_say_word")}</button>
                )}{" "}
                {t("path_say")}: <b lang={code}>{cur ? cur.en : card.say}</b>
              </p>
              <MicTransmit
                key={step}
                expected={cur ? cur.en : card.say}
                targetWord={cur && card.kind === "word" ? card.label : undefined}
                mode={cur || card.say.includes(" ") ? "sentence" : "word"}
                lang={code === "en" ? undefined : lang}
                onDuck={onDuck}
                onResult={(score) => void save(step >= 0 ? { step, score } : { score })}
              />
            </div>
          )}
        </>
      )}
    </>
  );
}
