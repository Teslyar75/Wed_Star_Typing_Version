/**
 * Экран тренажёра: «зачем и как» → задание → результат. Порт stamina/speedread/drills.py.
 * Задания и подсчёт считает сервер (backend/app/drill_core.py — тот же файл, что на десктопе).
 */
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { getLang, t } from "../i18n";
import {
  fetchTask, Ladder, loadNumber, postFinish, saveNumber, wordGroups,
  type DrillInfo, type DrillItem, type DrillResult, type DrillStats, type DrillTask,
} from "./drillApi";
import "./exShell.css";
import "./drills.css";

const fill = (key: string, ...a: (string | number)[]) =>
  a.reduce<string>((s, x, i) => s.replace(`{${i}}`, String(x)), t(key));
const now = () => performance.now() / 1000;

/** Клавиши тренажёра: раньше общей навигации по кнопкам. true — клавиша наша. */
function useKeys(handler: (key: string) => boolean) {
  const ref = useRef(handler);
  ref.current = handler;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.altKey || e.metaKey || !ref.current(e.key)) return;
      e.preventDefault();
      e.stopPropagation();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, []);
}
const isEnter = (k: string) => k === "Enter" || k === " ";

type StageProps = { task: DrillTask; best: number | null; onDone: (s: DrillStats) => void };

/** Кегль уменьшается, пока отрывок не поместится без прокрутки. */
function useFit(text: string) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const fit = () => {
      const el = ref.current;
      if (!el) return;
      for (let px = 24; px >= 13; px--) {
        el.style.fontSize = `${px}px`;
        if (el.scrollHeight <= el.clientHeight + 1) break;
      }
    };
    fit();
    window.addEventListener("resize", fit);
    return () => window.removeEventListener("resize", fit);
  }, [text]);
  return ref;
}

function Reading({ task, pass, onRead }: { task: DrillTask; pass: number; onRead: (secs: number, pace: number) => void }) {
  const text = task.text ?? "";
  const groups = useMemo(() => wordGroups(text), [text]);
  const [pace, setPace] = useState(() => (task.pace ? loadNumber("st_drill_pace") || task.pace : 0));
  const paceRef = useRef(pace);
  paceRef.current = pace;
  const [at, setAt] = useState(0);
  const [clock, setClock] = useState("");
  const t0 = useRef(now());
  const doneRef = useRef(false);
  const box = useFit(text);
  const tempo = (d: number) => setPace((p) => Math.max(80, Math.min(900, p + d)));

  const finish = useCallback(() => {
    const secs = now() - t0.current;
    if (doneRef.current || secs < 1) return; // тот же Enter, которым начали
    doneRef.current = true;
    onRead(secs, paceRef.current);
  }, [onRead]);

  useEffect(() => {
    let shown = 0;
    let last = now();
    const id = window.setInterval(() => {
      const n = now();
      const el = n - t0.current;
      if (paceRef.current) {
        shown += ((n - last) * paceRef.current) / 60;
        last = n;
        let seen = 0;
        const i = groups.findIndex((g) => (seen += g.words) > shown);
        if (i < 0) return finish();
        setAt(i);
      } else if (task.limit) {
        const left = task.limit - el;
        if (left <= 0) return finish();
        setClock(fill("осталось {0} с", Math.ceil(left)));
      } else {
        setClock(`${Math.floor(el / 60)}:${String(Math.floor(el % 60)).padStart(2, "0")}`);
      }
    }, 50);
    return () => window.clearInterval(id);
  }, [finish, groups, task.limit]);

  useKeys((k) => {
    if (isEnter(k)) finish();
    else if (pace && k === "ArrowUp") tempo(10);
    else if (pace && k === "ArrowDown") tempo(-10);
    else return false;
    return true;
  });

  return (
    <>
      <div className="drill-bar">
        <strong>{(task.passes ?? 1) > 1 ? fill("Проход {0} из {1}", pass, task.passes!) : ""}</strong>
        <strong className="drill-clock">{pace ? fill("{0} сл/мин", pace) : clock}</strong>
      </div>
      <div className="drill-text" ref={box} data-testid="drill-text">
        {pace
          ? groups.map((g, i) => (
              <span key={i}>
                <span className={i === at ? "on" : i < at ? "past" : undefined}>{g.text}</span>{" "}
              </span>
            ))
          : text}
      </div>
      <div className="drill-acts">
        {pace ? <button type="button" className="hud-btn" onClick={() => tempo(-10)}>−</button> : null}
        <button type="button" className="hud-btn ok" onClick={finish}>{t("ПРОЧИТАНО  ENTER")}</button>
        {pace ? <button type="button" className="hud-btn" onClick={() => tempo(10)}>+</button> : null}
      </div>
    </>
  );
}

function ReadStage({ task, onDone }: StageProps) {
  const [secs, setSecs] = useState<number[]>([]);
  const [phase, setPhase] = useState<"read" | "pause" | "quiz">("read");
  const [qi, setQi] = useState(0);
  const [picked, setPicked] = useState<number | null>(null);
  const right = useRef(0);
  const pace = useRef(0);
  const quiz = task.quiz ?? [];
  const passes = task.passes ?? 1;

  const onRead = useCallback(
    (s: number, p: number) => {
      pace.current = p;
      setSecs((all) => {
        const next = [...all, s];
        setPhase(next.length < passes ? "pause" : "quiz");
        return next;
      });
    },
    [passes],
  );

  const answer = (i: number) => {
    const q = quiz[qi];
    if (picked !== null || !q || i >= q.options.length) return;
    setPicked(i);
    const ok = i === q.answer;
    if (ok) right.current += 1;
    window.setTimeout(() => {
      setPicked(null);
      if (qi + 1 < quiz.length) setQi(qi + 1);
      else onDone({ words: task.words, secs, right: right.current, total: quiz.length, pace: pace.current });
    }, ok ? 700 : 1500);
  };

  useKeys((k) => {
    if (phase === "pause" && isEnter(k)) setPhase("read");
    else if (phase === "quiz" && /^[1-4]$/.test(k)) answer(Number(k) - 1);
    else return false;
    return true;
  });

  if (phase === "read") return <Reading key={secs.length} task={task} pass={secs.length + 1} onRead={onRead} />;
  if (phase === "pause")
    return (
      <Card title={fill("Проход {0} из {1}", secs.length, passes)}>
        <p className="drill-big">{fill("{0} сл/мин", secs.map((s) => Math.round(((task.words ?? 0) / s) * 60)).join(" → "))}</p>
        <p>{t("Тот же отрывок ещё раз. Теперь быстрее: слова уже знакомы.")}</p>
        <button type="button" className="hud-btn ok" onClick={() => setPhase("read")}>{t("▶ ДАЛЬШЕ  ENTER")}</button>
      </Card>
    );
  const q = quiz[qi]!;
  return (
    <Card title={fill("Вопрос {0} из {1}", qi + 1, quiz.length)}>
      <p className="drill-cap">{t(q.q)}</p>
      {q.text ? <p className="drill-quote">{q.text}</p> : null}
      <div className="drill-choices">
        {q.options.map((o, i) => (
          <button
            key={o}
            type="button"
            className={`hud-btn ${picked === null ? "" : i === q.answer ? "ok" : i === picked ? "bad" : "dim"}`}
            onClick={() => answer(i)}
          >
            {i + 1}. {q.tr ? t(o) : o}
          </button>
        ))}
      </div>
    </Card>
  );
}

function TrialStage({ task, best, onDone }: StageProps) {
  const levels = task.levels;
  const total = levels ? (task.rounds ?? 0) : (task.items ?? []).length;
  const ladder = useRef<Ladder | null>(null);
  if (levels && !ladder.current)
    ladder.current = new Ladder(levels.length, levels.findIndex((x) => x.score === best) - 2);
  const used = useRef<number[]>((levels ?? []).map(() => 0));
  const [i, setI] = useState(0);
  const [item, setItem] = useState<DrillItem | null>(null);
  const [state, setState] = useState<"cross" | "show" | "mask">("cross");
  const [note, setNote] = useState<{ ok: boolean; good: string } | null>(null);
  const can = useRef(false);
  const right = useRef(0);
  const spent = useRef(0);
  const tItem = useRef(0);
  const timer = useRef(0);
  const later = (fn: () => void, ms: number) => {
    timer.current = window.setTimeout(fn, ms);
  };
  const level = levels?.[ladder.current?.level ?? 0];

  useEffect(() => {
    if (levels) {
      const lv = ladder.current!.level;
      const row = levels[lv]!;
      setItem(row.items[used.current[lv]! % row.items.length]!);
      used.current[lv]! += 1;
      setState("cross");
      later(() => {
        setState("show");
        later(() => {
          setState("mask");
          can.current = true;
        }, row.ms);
      }, 700);
    } else {
      setItem(task.items![i]!);
      setState("show");
      can.current = true;
      tItem.current = now();
    }
    return () => window.clearTimeout(timer.current);
  }, [i, levels, task.items]);

  const answer = (k: number) => {
    const options = item?.options ?? task.options ?? [];
    if (!item || !can.current || k >= options.length) return;
    can.current = false;
    const ok = k === item.answer;
    if (ok) right.current += 1;
    if (ladder.current) ladder.current.answer(ok);
    else spent.current += now() - tItem.current; // показ верного ответа во время не входит
    setNote({ ok, good: item.options ? options[item.answer]! : t(options[item.answer]!) });
    later(() => {
      if (i + 1 < total) setI(i + 1);
      else if (ladder.current) onDone({ level: ladder.current.best });
      else onDone({ right: right.current, total, secs: spent.current });
    }, ok ? 150 : 900);
  };

  useKeys((k) => {
    if (/^[1-4]$/.test(k)) answer(Number(k) - 1);
    else if (!item?.options && k === "ArrowLeft") answer(0);
    else if (!item?.options && k === "ArrowRight") answer(1);
    else return false;
    return true;
  });

  if (!item) return null;
  const sides = task.layout === "sides";
  const show = state === "show";
  return (
    <>
      <div className="drill-bar">
        <strong>{i + 1} / {total}</strong>
        <strong className={note?.ok ? "drill-ok" : "drill-bad"} role="status">
          {note ? (note.ok ? "✓" : `✕ ${fill("верно: {0}", note.good)}`) : ""}
        </strong>
      </div>
      <div className={`drill-stage${sides ? " sides" : ""}`} data-state={state}>
        {state === "cross" || (sides && levels) ? <i className="drill-cross" aria-hidden /> : null}
        {state === "cross" ? null : sides ? (
          <div className="drill-sides" style={levels ? { width: `min(96%, ${level!.size}ch)` } : undefined}>
            <span>{show ? item.left : "##"}</span>
            <span>{show ? item.right : "##"}</span>
          </div>
        ) : (
          <p className={task.code === "E-GAP" ? "drill-sentence" : "drill-word"}>
            {show ? item.text : "#".repeat((item.text ?? "").length)}
          </p>
        )}
      </div>
      <div className={`drill-acts${item.options ? " four" : ""}`} style={levels && state !== "mask" ? { visibility: "hidden" } : undefined}>
        {(item.options ?? task.options ?? []).map((o, k) => (
          <button key={k} type="button" className="hud-btn" onClick={() => answer(k)}>
            {item.options ? `${k + 1}. ${o}` : k === 0 ? `←  ${t(o)}` : `${t(o)}  →`}
          </button>
        ))}
      </div>
    </>
  );
}

function FindStage({ task, onDone }: StageProps) {
  const targets = task.targets ?? [];
  const [k, setK] = useState(0);
  const [hits, setHits] = useState<number[]>([]);
  const [bad, setBad] = useState<number | null>(null);
  const [errors, setErrors] = useState(0);
  const [clock, setClock] = useState(0);
  const t0 = useRef(now());
  const done = useRef(false);
  const box = useFit(task.tokens?.join(" ") ?? "");
  useEffect(() => {
    const id = window.setInterval(() => setClock(now() - t0.current), 100);
    return () => window.clearInterval(id);
  }, []);
  const pick = (i: number) => {
    if (done.current) return;
    if (task.cores![i] !== targets[k]) {
      setErrors((x) => x + 1);
      setBad(i);
      window.setTimeout(() => setBad(null), 300);
      return;
    }
    setHits((h) => [...h, i]);
    if (k + 1 < targets.length) setK(k + 1);
    else {
      done.current = true;
      onDone({ found: targets.length, errors, secs: now() - t0.current });
    }
  };
  return (
    <>
      <div className="drill-bar">
        <span>
          {t("НАЙДИ")} <strong className="drill-goal">{targets[k]}</strong>
        </span>
        <strong className="drill-clock">{k} / {targets.length} · {(clock + errors * 2).toFixed(1)}</strong>
      </div>
      <div className="drill-text find" ref={box}>
        {(task.tokens ?? []).map((w, i) => (
          <span key={i}>
            <span data-token={i} className={hits.includes(i) ? "hit" : bad === i ? "miss" : undefined} onClick={() => pick(i)}>
              {w}
            </span>{" "}
          </span>
        ))}
      </div>
    </>
  );
}

function Card({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="drill-center">
      <section className="inst-panel drill-card">
        <h3>{title}</h3>
        {children}
      </section>
    </div>
  );
}

type Props = { info: DrillInfo; textId: number | null; onExit: () => void; onSaved?: () => void };

export default function DrillView({ info, textId, onExit, onSaved }: Props) {
  const [phase, setPhase] = useState<"intro" | "load" | "run" | "result">("intro");
  const [task, setTask] = useState<DrillTask | null>(null);
  const [res, setRes] = useState<DrillResult | null>(null);
  const [error, setError] = useState("");
  const [best, setBest] = useState(info.best);
  const live = useRef(true);
  useEffect(() => {
    live.current = true;
    return () => {
      live.current = false;
    };
  }, []);

  const start = async () => {
    if (phase === "load") return;
    setPhase("load");
    setError("");
    try {
      const d = await fetchTask(info.code, { textId, wpm: loadNumber("st_drill_wpm"), lang: getLang() });
      if (!live.current) return;
      setTask(d);
      setPhase("run");
    } catch {
      if (!live.current) return;
      setError(t("path_error"));
      setPhase("intro");
    }
  };

  const done = useCallback(
    async (stats: DrillStats) => {
      try {
        const r = await postFinish(info.code, stats);
        saveNumber("st_drill_wpm", r.wpm);
        saveNumber("st_drill_pace", r.pace);
        if (!live.current) return;
        setRes(r);
        if (r.best === null || r.record) setBest(r.result);
        setPhase("result");
        if (r.saved) onSaved?.();
      } catch {
        if (!live.current) return;
        setError(t("path_error"));
        setPhase("intro");
      }
    },
    [info.code, onSaved],
  );

  useKeys((k) => {
    if (k === "Escape") onExit();
    else if ((phase === "intro" || phase === "result") && isEnter(k)) void start();
    else return false;
    return true;
  });

  const Stage = info.kind === "read" ? ReadStage : info.kind === "find" ? FindStage : TrialStage;
  return (
    <div className="ex-shell drill" data-nav-lock data-phase={phase} data-drill-open={info.code}>
      <header className="ex-head">
        <span className="ex-head-bar" aria-hidden />
        <div className="ex-head-text">
          <h2 className="ex-title">{t(info.title)}</h2>
          {phase === "run" ? null : <p className="ex-sub">{t(info.short)}</p>}
        </div>
        <button type="button" className="hud-btn ex-back-btn" onClick={onExit}>{t("ex_back")}</button>
      </header>
      <div className="drill-body">
        {phase === "run" && task ? <Stage task={task} best={best} onDone={(s) => void done(s)} /> : null}
        {phase === "load" ? <p className="muted">…</p> : null}
        {phase === "intro" ? (
          <Card title={t(info.title)}>
            <p className="drill-cap">{t("ЗАЧЕМ")}</p>
            <p>{t(info.why)}</p>
            <p className="drill-cap">{t("КАК")}</p>
            <p>{t(info.how)}</p>
            <p className="muted drill-small">
              {t("Текст берётся из книги, которую вы читаете, рядом с вашим местом. Нет книги — из запасного рассказа.")}
            </p>
            {error ? <p role="alert">{error}</p> : null}
            <button type="button" className="hud-btn ok drill-go" onClick={() => void start()}>{t("▶ НАЧАТЬ  ENTER")}</button>
          </Card>
        ) : null}
        {phase === "result" && res ? (
          <Card title={t("РЕЗУЛЬТАТ")}>
            <p className="drill-stars" aria-label={`${res.stars} / 3`}>{"★".repeat(res.stars)}{"☆".repeat(3 - res.stars)}</p>
            {res.record ? <p className="drill-ok">{t("★ НОВЫЙ РЕКОРД! ").trim()}</p> : null}
            <dl className="drill-lines">
              {res.lines.map(([cap, value]) => (
                <div key={cap}>
                  <dt>{t(cap)}</dt>
                  <dd>{value}</dd>
                </div>
              ))}
            </dl>
            {res.best !== null && !res.record ? <p className="muted">{fill("Ваш рекорд: {0}", res.best)}</p> : null}
            <p>{t(res.advice)}</p>
            <div className="drill-acts">
              <button type="button" className="hud-btn ok" onClick={() => void start()}>{t("⟲ ЕЩЁ РАЗ  ENTER")}</button>
              <button type="button" className="hud-btn" onClick={onExit}>{t("К ТРЕНАЖЁРАМ  ESC")}</button>
            </div>
          </Card>
        ) : null}
      </div>
    </div>
  );
}
