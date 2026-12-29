/**
 * «Тренажёры» языка: диктант, повтор за диктором, род, звуки, смысл фразы (десктоп — stamina/languages/drills_page.py).
 * Задания даёт и ответы проверяет сервер: backend/app/api_drills.py.
 */
import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { usePlace } from "../shell/place";
import { t } from "../i18n";
import Tr from "../i18n/lazyTr";
import MicTransmit from "../english/MicTransmit";
import SpeakButton from "../english/SpeakButton";
import { speakUtterance, stopSpeaking } from "../english/speak";
import { CAST, loadPrefs } from "../english/voices";
import { isAbortError } from "../shell/requestEpoch";
import { PathError } from "./pathApi";
import {
  CHOICE, fetchDrills, fetchSession, postAnswer,
  type DrillAnswer, type DrillCard, type DrillName, type DrillResult, type DrillsHome, type DrillSession,
  type DrillStats,
} from "./drillsApi";
import "./drills.css";

const LOCALE: Record<string, string> = { en: "en-US", de: "de-DE", fr: "fr-FR", es: "es-ES", it: "it-IT" };

export type DrillLaunch = { name: DrillName; level: string; lesson: number };
type Mode = "full" | "gaps";
type Run = { name: DrillName; mode: Mode; data: DrillSession; queue: DrillCard[] };
type Props = { code: string; launch?: DrillLaunch | null; onDuck?: (on: boolean) => void };

const levelKey = (code: string) => `st_drills:${code}`;
const fill = (key: string, ...args: (string | number)[]) =>
  args.reduce<string>((s, a, i) => s.replace(`{${i}}`, String(a)), t(key));

function savedLevel(code: string): string {
  try {
    return localStorage.getItem(levelKey(code)) || "";
  } catch {
    return ""; // приватный режим
  }
}

const errorText = (e: unknown) => t(e instanceof PathError && e.status === 401 ? "path_login" : "drill_error");

function Stats({ s }: { s: DrillStats }) {
  return <p className="muted">{s.total ? fill("drill_stats", s.total, s.started, s.known, s.again) : t("path_empty")}</p>;
}

export default function DrillsPage({ code, launch, onDuck }: Props) {
  const [place, setPlace] = useState(() => ({ level: launch?.level ?? savedLevel(code), lesson: launch?.lesson ?? 0 }));
  const [home, setHome] = useState<DrillsHome | null>(null);
  const [run, setRun] = useState<Run | null>(null);
  const [error, setError] = useState("");
  const [focus, setFocus] = useState(false);
  const [stamp, setStamp] = useState(0);

  useEffect(() => {
    const ac = new AbortController();
    fetchDrills(code, place.level, place.lesson, ac.signal)
      .then((d) => {
        if (!Array.isArray(d.drills)) throw new PathError(502);
        setHome(d);
        setError("");
      })
      .catch((e) => {
        if (!isAbortError(e)) setError(t("drill_error"));
      });
    return () => ac.abort();
  }, [code, place, stamp]);

  const start = useCallback(async (name: DrillName, mode: Mode, level: string, lesson: number) => {
    try {
      const data = await fetchSession(code, name, level, lesson);
      if (data.cards.length) setRun({ name, mode, data, queue: data.cards });
      setError("");
    } catch (e) {
      setError(errorText(e));
    }
  }, [code]);

  usePlace("drills", ([name]) => void start(name as DrillName, "full", place.level, place.lesson));

  // Из урока «Пути» — сразу к заданиям.
  useEffect(() => {
    if (launch) void start(launch.name, "full", launch.level, launch.lesson);
  }, [launch, start]);

  const leave = useCallback(() => {
    stopSpeaking();
    setRun(null);
    setStamp((x) => x + 1);
  }, []);

  useEffect(() => stopSpeaking, []);

  useEffect(() => {
    if (!focus && !run) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.preventDefault();
      e.stopPropagation();
      if (focus) setFocus(false);
      else leave();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [focus, run, leave]);

  const goLevel = (level: string) => {
    try {
      localStorage.setItem(levelKey(code), level);
    } catch {
      /* приватный режим */
    }
    setPlace({ level, lesson: 0 });
  };

  const level = home?.level ?? place.level;
  return (
    <div className={`drills-page${focus ? " is-focus" : ""}`} data-testid="drills-page">
      <div className="drills-bar">
        <h2>{run ? t(`drill_${run.name}`) : t("lang_group_drills")}</h2>
        <button
          type="button" className="hud-btn" data-drill-focus aria-pressed={focus} title={t("en_gram_screen_hint")}
          onClick={() => setFocus((v) => !v)}
        >
          {focus ? t("en_gram_screen_exit") : t("en_gram_screen")}
        </button>
        {run && <button type="button" className="hud-btn" data-drill-home onClick={leave}>← {t("drill_back")}</button>}
      </div>
      {error && <p className="drills-error" role="alert">{error}</p>}
      {!run && (
        <>
          <div className="drills-bar">
            {(home?.levels ?? []).map((lv) => (
              <button
                key={lv} type="button" data-drill-level={lv} className={`hud-btn ${lv === level ? "amber" : ""}`}
                onClick={() => goLevel(lv)}
              >
                {lv}
              </button>
            ))}
            {place.lesson > 0 && (
              <button
                type="button" className="hud-btn amber" data-drill-lesson title={t("drill_whole_level")}
                onClick={() => goLevel(level)}
              >
                {fill("path_lesson_n", place.lesson)} ✕
              </button>
            )}
          </div>
          {!home && !error && <p className="muted">…</p>}
          {home && !home.unlocked && <p className="inst-panel drills-card">🔒 {home.hint && <Tr text={home.hint.ru} />}</p>}
          <div className="drills-list">
            {(home?.drills ?? []).map(({ name, stats }) => (
              <section key={name} className="inst-panel drills-card" data-drill={name}>
                <h3>{t(`drill_${name}`)}</h3>
                <p>{t(`drill_${name}_about`)}</p>
                <Stats s={stats} />
                <div className="drills-bar">
                  {(name === "dictation" ? (["full", "gaps"] as Mode[]) : (["full"] as Mode[])).map((mode) => (
                    <button
                      key={mode} type="button" className="hud-btn amber" data-drill-start={`${name}-${mode}`}
                      disabled={!stats.total} onClick={() => void start(name, mode, level, place.lesson)}
                    >
                      ▶ {t(name === "dictation" ? `drill_${mode}` : "drill_start")}
                    </button>
                  ))}
                </div>
              </section>
            ))}
          </div>
        </>
      )}
      {run && (
        <Session
          key={`${run.name}${run.mode}${run.queue[0].id}${stamp}`} code={code} level={level} lesson={place.lesson} run={run}
          onDuck={onDuck} onError={setError} onLeave={leave}
          onMore={() => {
            setStamp((x) => x + 1);
            void start(run.name, run.mode, level, place.lesson);
          }}
        />
      )}
    </div>
  );
}

type SessionProps = {
  code: string;
  level: string;
  lesson: number;
  run: Run;
  onDuck?: (on: boolean) => void;
  onError: (text: string) => void;
  onLeave: () => void;
  onMore: () => void;
};

function Session({ code, level, lesson, run, onDuck, onError, onLeave, onMore }: SessionProps) {
  const [queue, setQueue] = useState(run.queue);
  const [at, setAt] = useState(0);
  const [good, setGood] = useState(0);
  const [result, setResult] = useState<DrillResult | null>(null);
  const busy = useRef(false);
  const card = queue[at];

  const next = useCallback(() => {
    if (!result) return;
    stopSpeaking();
    setResult(null);
    setAt((x) => x + 1);
  }, [result]);

  useEffect(() => {
    if (!result) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Enter" || e.repeat) return;
      e.preventDefault();
      next();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [result, next]);

  const answer = async (body: Omit<DrillAnswer, "level" | "id">) => {
    if (busy.current || result) return;
    busy.current = true;
    try {
      const got = await postAnswer(code, run.name, { level, id: card.id, ...body });
      setResult(got);
      if (got.ok) setGood((x) => x + 1);
      else if (CHOICE.includes(run.name)) setQueue((q) => [...q, card]); // как «Не знаю»: в конец списка
      onError("");
    } catch (e) {
      onError(errorText(e));
    } finally {
      busy.current = false;
    }
  };

  /** Без микрофона задание пропускают: оно не записывается и в итог не входит. */
  const skip = () => {
    stopSpeaking();
    setQueue((q) => q.filter((_, i) => i !== at));
  };

  if (!card) {
    return (
      <section className="inst-panel drills-card" data-drill-end>
        <h3>{fill("drill_total", good, queue.length)}</h3>
        <div className="drills-bar">
          <button type="button" className="hud-btn amber" data-drill-more onClick={onMore}>▶ {t("drill_more")}</button>
          <button type="button" className="hud-btn" onClick={onLeave}>← {t("drill_back")}</button>
        </div>
      </section>
    );
  }
  const props = { code, card, data: run.data, result, onAnswer: answer, onNext: next, onDuck };
  return (
    <section className="inst-panel drills-card" data-drill-card={card.id}>
      <p className="muted">{lesson ? fill("path_lesson_n", lesson) : level} · {at + 1} / {queue.length}</p>
      {run.name === "dictation" && <Dictation key={at} {...props} mode={run.mode} />}
      {run.name === "gender" && <Gender key={at} {...props} />}
      {(run.name === "sounds" || run.name === "meaning") && <Choice key={at} {...props} byEar={run.name === "sounds"} />}
      {run.name === "shadow" && <Shadow key={card.id} {...props} onSkip={skip} />}
    </section>
  );
}

type CardProps = {
  code: string;
  card: DrillCard;
  data: DrillSession;
  result: DrillResult | null;
  onAnswer: (body: Omit<DrillAnswer, "level" | "id">) => void;
  onNext: () => void;
  onDuck?: (on: boolean) => void;
};

function Verdict({ ok, text, onNext }: { ok: boolean; text: string; onNext: () => void }) {
  return (
    <div className="drills-verdict" data-ok={ok} role="status">
      <strong>{text}</strong>
      <button type="button" className="hud-btn amber" data-drill-next onClick={onNext}>{t("drill_next")} › Enter</button>
    </div>
  );
}

function Dictation({ code, card, data, result, onAnswer, onNext, onDuck, mode }: CardProps & { mode: Mode }) {
  const text = card.text ?? "";
  const gaps = mode === "gaps" ? card.gaps ?? [] : [];
  const lang = LOCALE[code] ?? "en-US";
  const [typed, setTyped] = useState<string[]>(() => (gaps.length ? gaps.map(() => "") : [""]));
  const inputs = useRef<(HTMLInputElement | null)[]>([]);
  const active = useRef(0);

  useEffect(() => {
    inputs.current[0]?.focus();
    return speakUtterance({ text, lang });
  }, [text, lang]);

  const set = (i: number, v: string) => setTyped((a) => a.map((x, k) => (k === i ? v : x)));

  const addLetter = (ch: string) => {
    const i = active.current;
    const el = inputs.current[i];
    if (!el) return;
    const from = el.selectionStart ?? el.value.length;
    set(i, el.value.slice(0, from) + ch + el.value.slice(el.selectionEnd ?? from));
    requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(from + ch.length, from + ch.length);
    });
  };

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (result) return;
    onAnswer(gaps.length ? { mode, words: typed } : { mode: "full", text: typed[0] });
  };

  const field = (i: number, size?: number) => (
    <input
      key={`f${i}`} ref={(el) => { inputs.current[i] = el; }} value={typed[i]} size={size} disabled={!!result} lang={code}
      data-drill-input={i} aria-label={t(gaps.length ? "drill_gap" : "drill_typed")} maxLength={gaps.length ? 80 : 400}
      autoComplete="off" autoCorrect="off" autoCapitalize="off" spellCheck={false}
      onFocus={() => { active.current = i; }} onChange={(e) => set(i, e.target.value)}
      onKeyDown={(e) => {
        if (result || e.key !== "Enter" || e.nativeEvent.isComposing) return;
        e.preventDefault();
        e.stopPropagation(); // этот же Enter не должен сразу листать дальше
        if (inputs.current[i + 1]) inputs.current[i + 1]?.focus();
        else submit(e);
      }}
    />
  );

  return (
    <form className="drills-form" onSubmit={submit}>
      <div className="drills-bar">
        <SpeakButton text={text} lang={lang} label={`🔊 ${t("drill_listen")}`} className="hud-btn amber" onDuck={onDuck} />
        <SpeakButton text={text} lang={lang} rate={0.6} label={`🐢 ${t("drill_slow")}`} onDuck={onDuck} />
      </div>
      {gaps.length ? (
        <p className="drills-line" lang={code}>
          {gaps.map(([a, b], i) => [text.slice(i ? gaps[i - 1][1] : 0, a), field(i, Math.max(4, b - a + 1))])}
          {text.slice(gaps[gaps.length - 1][1])}
        </p>
      ) : (
        field(0)
      )}
      {!result && (
        <div className="drills-bar">
          <button type="submit" className="hud-btn amber" data-drill-check>{t("drill_check")} · Enter</button>
          {[...data.letters].map((ch) => (
            <button key={ch} type="button" className="hud-btn" data-drill-letter={ch} onClick={() => addLetter(ch)}>{ch}</button>
          ))}
        </div>
      )}
      {result && (
        <>
          <Verdict
            ok={result.ok} onNext={onNext}
            text={result.score === 100 ? t("drill_perfect") : fill("drill_score", result.score ?? 0)}
          />
          <p className="drills-marks" lang={code} data-drill-marks>
            {result.marks?.map(([part, state], i) => <span key={i} data-mark={state}>{part}</span>)}
          </p>
          {(result.score ?? 0) < 100 && <small className="muted">{t("drill_legend")}</small>}
          {card.ru && <p className="muted"><Tr text={card.ru} /></p>}
          {!!result.words?.length && <p className="drills-warn">{fill("drill_wrong_words", result.words.join(", "))}</p>}
          {!!result.missed?.length && <p className="muted">{fill("drill_missed", result.missed.length)}</p>}
        </>
      )}
    </form>
  );
}

function Gender({ code, card, data, result, onAnswer, onNext, onDuck }: CardProps) {
  const lang = LOCALE[code] ?? "en-US";
  const [hinted, setHinted] = useState(false);
  const answer = useRef(onAnswer);
  answer.current = onAnswer;

  useEffect(() => {
    if (result) return;
    const onKey = (e: KeyboardEvent) => {
      const option = data.options[Number(e.key) - 1];
      if (option && !e.ctrlKey && !e.altKey && !e.metaKey) answer.current({ option: option[0] });
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [result, data.options]);

  useEffect(() => {
    if (result?.full) return speakUtterance({ text: result.full, lang });
  }, [result, lang]);

  const rule = card.hint && fill("drill_rule", card.hint.end, card.hint.article);
  /** Артикль; где он один на два рода (l’) — ещё и род. */
  const label = ([id, article]: [string, string]) =>
    code === "es" || data.options.filter((o) => o[1] === article).length > 1
      ? `${article} · ${t(`drill_short_${id.slice(-1)}`)}` : article;
  return (
    <div className="drills-form">
      <div className="drills-word">
        <strong lang={code}>{card.word}</strong>
        <SpeakButton text={card.word ?? ""} lang={lang} label="🔊" onDuck={onDuck} />
      </div>
      {card.ru ? <p><Tr text={card.ru} /></p> : card.example?.ru && <p className="muted">«<Tr text={card.example.ru} />»</p>}
      <div className="drills-options">
        {data.options.map((o, i) => (
          <button
            key={o[0]} type="button" className="hud-btn" data-drill-option={o[0]} disabled={!!result}
            data-right={result ? o[0] === result.option : undefined} onClick={() => onAnswer({ option: o[0] })}
          >
            <span lang={code}>{label(o)}</span> <small>{i + 1}</small>
          </button>
        ))}
      </div>
      {!result && rule && (hinted ? <p className="drills-warn">{rule}</p> : (
        <div><button type="button" className="hud-btn" data-drill-hint onClick={() => setHinted(true)}>💡 {t("drill_hint")}</button></div>
      ))}
      {result && (
        <>
          <Verdict ok={result.ok} text={`${result.full} — ${t(`drill_gender_${result.gender}`)}`} onNext={onNext} />
          {rule && <p className="muted">{rule}{result.exception ? `. ${t("drill_exception")}` : ""}</p>}
          {result.el && <p className="muted">{t("drill_el")}</p>}
          {card.example?.en && <p className="muted" lang={code}>{card.example.en}</p>}
        </>
      )}
    </div>
  );
}

/** «Звуки»: слово на слух. «Смысл фразы»: предложение и два толкования. */
function Choice({ code, card, result, onAnswer, onNext, onDuck, byEar }: CardProps & { byEar: boolean }) {
  const lang = LOCALE[code] ?? "en-US";
  const text = card.text ?? "";
  const options = card.options ?? [];
  const means = card.means ?? [];
  const [voice] = useState(() => {
    const cast = byEar && loadPrefs().engine === "hd" ? CAST[code] ?? [] : [];
    return cast[Math.floor(Math.random() * cast.length)];
  });
  const say = useCallback(
    () => speakUtterance({ text, lang, ...(voice ? { voice, engine: "hd" as const } : {}) }), [text, lang, voice]);
  const answer = useRef(onAnswer);
  answer.current = onAnswer;

  useEffect(() => {
    if (byEar) return say();
  }, [byEar, say]);
  useEffect(() => {
    if (!byEar && result) return say();
  }, [byEar, result, say]);

  useEffect(() => {
    if (result) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.altKey || e.metaKey || e.repeat) return;
      if (e.key === "1" || e.key === "2") answer.current({ option: String(Number(e.key) - 1) });
      else if (e.key === " " && byEar) {
        e.preventDefault(); // пробел повторяет слово, а не нажимает кнопку под фокусом
        say();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [result, byEar, say]);

  const right = result?.right ?? 0;
  return (
    <div className="drills-form">
      {!byEar && <p className="drills-phrase" lang={code}>{text}</p>}
      <div className="drills-bar">
        <SpeakButton
          text={text} lang={lang} voice={voice} className="hud-btn amber" onDuck={onDuck}
          label={`🔊 ${t("drill_listen")}${byEar ? " ␣" : ""}`}
        />
        {byEar && <span className="muted">{card.title}</span>}
      </div>
      {!byEar && <p className="muted">{t("drill_what")}</p>}
      <div className={`drills-options${byEar ? "" : " is-long"}`}>
        {options.map((o, i) => (
          <button
            key={o} type="button" className="hud-btn" data-drill-option={i} disabled={!!result} lang={byEar ? code : undefined}
            data-right={result ? i === right : undefined} onClick={() => onAnswer({ option: String(i) })}
          >
            <small>{i + 1}</small> {byEar ? o : <Tr text={o} />}
          </button>
        ))}
      </div>
      {result && (
        <>
          <Verdict ok={result.ok} onNext={onNext} text={t(result.ok ? "drill_perfect" : "drill_not_that")} />
          {byEar ? (
            <div className="drills-pair">
              {options.map((o, i) => (
                <div key={o} data-right={i === right}>
                  <SpeakButton text={o} lang={lang} voice={voice} label={`🔊 ${o}`} onDuck={onDuck} /> <Tr text={means[i] ?? ""} />
                </div>
              ))}
            </div>
          ) : (
            <>
              <p className="drills-warn"><Tr text={result.why ?? ""} /></p>
              {result.mate && (
                <p className="muted">
                  {t("drill_compare")} <span lang={code}>{result.mate.text}</span> — <Tr text={result.mate.ru} />
                </p>
              )}
            </>
          )}
        </>
      )}
    </div>
  );
}

function Shadow({ code, card, result, onAnswer, onNext, onDuck, onSkip }: CardProps & { onSkip: () => void }) {
  const lang = LOCALE[code] ?? "en-US";
  const text = card.text ?? "";
  useEffect(() => speakUtterance({ text, lang }), [text, lang]);
  return (
    <div className="drills-form">
      <p className="drills-phrase" lang={code}>{text}</p>
      {card.ru && <p className="muted"><Tr text={card.ru} /></p>}
      <div className="drills-bar">
        <SpeakButton text={text} lang={lang} label={`🔊 ${t("drill_listen")}`} className="hud-btn amber" onDuck={onDuck} />
        <SpeakButton text={text} lang={lang} rate={0.6} label={`🐢 ${t("drill_slow")}`} onDuck={onDuck} />
      </div>
      {!result && (
        <>
          <MicTransmit
            expected={text} lang={lang} onDuck={onDuck} hideMatch onListening={(on) => { if (on) stopSpeaking(); }}
            onResult={(_score, heard, more) => {
              const said = [...new Set([heard, ...more])].filter((x) => x.trim()).slice(0, 5);
              if (said.length) onAnswer({ said });
            }}
          />
          <div className="drills-bar">
            <button type="button" className="hud-btn" data-drill-skip onClick={onSkip}>{t("drill_skip")} ›</button>
          </div>
        </>
      )}
      {result && (
        <>
          <Verdict ok={result.ok} onNext={onNext} text={fill("drill_score", result.score ?? 0)} />
          <p>{fill("drill_heard", result.heard ?? "")}</p>
          {!!result.words?.length && <p className="drills-warn">{fill("drill_differs", result.words.join(", "))}</p>}
        </>
      )}
    </div>
  );
}
