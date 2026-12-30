/** Экран курса — веб-аналог `stamina/lounge/course_game.py`: уроки, теория, задания, запуск кода. */
import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKey } from "react";
import { usePlace } from "../../shell/place";
import useFullscreenControl from "../useFullscreenControl";
import { call, runCode, type Brief, type Course, type Item, type RunResult } from "./api";
import { ct } from "./courseI18n";
import Markdown from "./Markdown";
import ProjectStep from "./ProjectStep";
import playerShot from "./shots/player.webp";
import { COURSE_GROUPS, PROJECT_IDS } from "../parts";
import { SANDBOX } from "./webRunner";
import "./course.css";

export const COURSE_IDS = [...COURSE_GROUPS.flatMap((g) => [...g.ids]), ...PROJECT_IDS];
export type CourseId = (typeof COURSE_IDS)[number];
const STEPS: Item["kind"][] = ["file", "take", "do"];

const LANG_NAMES = { sql: "SQL · SQLite", mongo: "mongosh", go: "Go", python: "Python", html: "HTML", css: "CSS", js: "JavaScript", net: "", project: "TypeScript · React Native" };
const INDENT = { sql: "  ", mongo: "  ", go: "\t", python: "    ", html: "  ", css: "  ", js: "  ", net: "", project: "  " };

type Verdict = { ok: boolean; text: string; explain?: string };
type Props = { id: CourseId; onLobby: () => void; onScore?: (score: number) => void };

export default function CoursePanel({ id, onLobby, onScore }: Props) {
  const [course, setCourse] = useState<Course | null>(null);
  const [error, setError] = useState("");
  const [lessonIdx, setLessonIdx] = useState(0);
  const [step, setStep] = useState(0);                      // 0 — теория, дальше задания
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [verdict, setVerdict] = useState<Verdict | null>(null);
  const [picked, setPicked] = useState(-1);
  const [short, setShort] = useState("");
  const [result, setResult] = useState<RunResult | null>(null);
  const [hints, setHints] = useState<{ hints: string[]; total: number; solution: string } | null>(null);
  const [status, setStatus] = useState("");
  const [help, setHelp] = useState(false);
  const [queue, setQueue] = useState<string[] | null>(null); // задания на повторение
  const editor = useRef<HTMLTextAreaElement>(null);
  const place = useRef("");                                  // куда вернулся бы ответ: защита от ухода с шага
  const fullscreen = useFullscreenControl();

  useEffect(() => {
    let alive = true;
    call<Course>(`/${id}`).then((data) => {
      if (!alive) return;
      setCourse(data);
      setDrafts(data.drafts);
      const done = new Set(data.done);
      const last = data.lessons.findIndex((les) => les.id === data.lesson);
      const open = data.lessons.findIndex((les) => les.items.some((it) => !done.has(it.id)));
      setLessonIdx(Math.max(0, last >= 0 ? last : open));
    }).catch((e: Error) => alive && setError(e.message || ct("net")));
    return () => { alive = false; };
  }, [id]);

  const lesson = course?.lessons[lessonIdx];
  const item: Item | undefined = step ? lesson?.items[step - 1] : undefined;
  const done = useMemo(() => new Set(course?.done ?? []), [course?.done]);
  const total = useMemo(() => course?.lessons.reduce((n, les) => n + les.items.length, 0) ?? 0, [course?.lessons]);
  const code = item ? drafts[item.id] ?? item.start ?? "" : "";
  place.current = item?.id ?? "";

  const clear = () => {
    setVerdict(null);
    setPicked(-1);
    setShort("");
    setResult(null);
    setHints(null);
    setStatus("");
    setHelp(false);
  };

  const saveDraft = useCallback(() => {
    if (!course || item?.kind !== "code" || queue) return;
    void call(`/${course.id}/draft`, { item: item.id, code }, "PUT").catch(() => undefined);
  }, [course, item, code, queue]);

  const go = (nextLesson: number, nextStep: number, review: string[] | null = null) => {
    saveDraft();
    clear();
    setQueue(review);
    if (course && nextLesson !== lessonIdx) {
      void call(`/${course.id}/place`, { lesson: course.lessons[nextLesson]!.id }, "PUT").catch(() => undefined);
    }
    setLessonIdx(nextLesson);
    setStep(nextStep);
  };

  usePlace(`lesson:${id}`, ([n]) => {
    if (course?.lessons[Number(n)]) go(Number(n), 0);
  }, !!course);

  const review = (ids: string[]) => {
    if (!course) return;
    for (const [k, itemId] of ids.entries()) {
      const l = course.lessons.findIndex((les) => les.items.some((it) => it.id === itemId));
      if (l < 0) continue;
      setDrafts((prev) => {                                  // повторяем с чистого листа
        const rest = { ...prev };
        delete rest[itemId];
        return rest;
      });
      go(l, course.lessons[l]!.items.findIndex((it) => it.id === itemId) + 1, ids.slice(k + 1));
      return;
    }
    go(lessonIdx, 0);
    setVerdict({ ok: true, text: ct("no_review") });
  };

  const next = () => {
    if (!course || !lesson) return;
    if (queue) review(queue);
    else if (step < lesson.items.length) go(lessonIdx, step + 1);
    else if (lessonIdx + 1 < course.lessons.length) go(lessonIdx + 1, 0);
  };

  /** Новый прогресс с сервера; у гостя сервер помнит только последнее задание — копим сами. */
  const absorb = (brief: Partial<Brief> & { xp_gained?: number }) => {
    if (!course || !brief.done) return;
    const merged = brief.saved ? brief.done : [...new Set([...course.done, ...brief.done])];
    const score = brief.saved ? brief.score! : course.score + (merged.length > course.done.length ? brief.xp_gained ?? 0 : 0);
    setCourse({ ...course, done: merged, due: brief.saved ? brief.due! : [], score });
    if (brief.xp_gained) onScore?.(score);
  };

  const answer = async (value: number | string) => {
    if (!course || !item || value === "") return;
    if (typeof value === "number") setPicked(value);
    try {
      const res = await call<Brief & { ok: boolean; explain: string; xp_gained: number }>(
        `/${course.id}/answer`, { item: item.id, value });
      const bonus = res.xp_gained ? ` +${res.xp_gained} XP` : "";
      setVerdict({ ok: res.ok, text: res.ok ? ct("right") + bonus : ct("wrong"), explain: res.explain });
      absorb(res);
    } catch (e) {
      setVerdict({ ok: false, text: (e as Error).message || ct("net") });
    }
  };

  const run = async (check: boolean) => {
    if (!course || item?.kind !== "code" || status) return;
    const at = item.id;
    saveDraft();
    setResult(null);
    setHints(null);
    setStatus(ct("running"));
    try {
      const res = await runCode(course, item, code, check, setStatus);
      absorb(res);
      if (place.current === at) setResult({ ...res, message: check || res.message ? res.message : "" });
    } catch (e) {
      if (place.current === at) setResult({ output: "", error: (e as Error).message || ct("net"), ok: false, message: "", image: "" });
    } finally {
      setStatus("");
    }
  };

  const showHint = async () => {
    if (!course || item?.kind !== "code" || hints?.solution) return;
    const level = (hints?.hints.length ?? 0) + 1;            // после последней подсказки — решение
    try {
      setHints(await call(`/${course.id}/hint`, { item: item.id, level }));
    } catch { /* подсказка не критична: можно нажать ещё раз */ }
  };

  const keys = useRef<(e: KeyboardEvent) => void>(() => undefined);
  keys.current = (e) => {
    const action = e.key === "F5" ? () => void run(false)
      : e.key === "F3" ? () => void showHint()
      : e.key === "F1" ? () => setHelp((v) => !v)
      : e.key === "Enter" && (e.ctrlKey || e.metaKey) ? () => void run(true) : null;
    if (!action) return;
    e.preventDefault();
    e.stopPropagation();
    action();
  };
  useEffect(() => {
    const listener = (e: KeyboardEvent) => keys.current(e);
    window.addEventListener("keydown", listener, true);
    return () => window.removeEventListener("keydown", listener, true);
  }, []);

  /** Tab — отступ, Enter — новая строка с отступом предыдущей. Через execCommand работает и отмена. */
  const onEditorKey = (e: ReactKey<HTMLTextAreaElement>) => {
    if (!course || e.ctrlKey || e.metaKey || e.altKey) return;
    const area = e.currentTarget;
    let text = "";
    if (e.key === "Tab" && !e.shiftKey) text = INDENT[course.lang];
    else if (e.key === "Enter") {
      const line = area.value.slice(0, area.selectionStart).split("\n").pop()!;
      text = `\n${/^\s*/.exec(line)![0]}${/[:{([]\s*$/.test(line) ? INDENT[course.lang] : ""}`;
    } else return;
    e.preventDefault();
    if (!document.execCommand?.("insertText", false, text)) {
      area.setRangeText(text, area.selectionStart, area.selectionEnd, "end");
      setDrafts((prev) => ({ ...prev, [item!.id]: area.value }));
    }
  };

  const title = ct(`${id}_title`);
  if (!course || !lesson) {
    return (
      <div className="course">
        <header className="course-head"><h2>{title}</h2>
          <button type="button" className="hud-btn" onClick={onLobby}>{ct("lobby")}</button></header>
        <p className="muted" role="status">{error || "…"}</p>
      </div>
    );
  }

  const live = result?.live && <iframe className="course-live" sandbox={SANDBOX} srcDoc={result.live} title={ct("live")} data-testid="course-live" />;
  const label = (it: Item, n: number) => `${done.has(it.id) ? "✓ " : ""}${n + 1}`;
  return (
    <div className="course" ref={fullscreen.ref} data-testid={`course-${id}`}>
      <header className="course-head">
        <h2>{title}</h2>
        <div className="course-tools">
          <button type="button" className="hud-btn" onClick={() => review(course.due)} data-testid="course-review">
            {course.due.length ? ct("review_n", course.due.length) : ct("review")}
          </button>
          <button type="button" className="hud-btn" onClick={() => setHelp((v) => !v)} aria-expanded={help} aria-label={ct("help_title")}>?</button>
          <button type="button" className="hud-btn" onClick={() => void fullscreen.toggle()} aria-label="⛶">⛶</button>
          <button type="button" className="hud-btn" onClick={() => { saveDraft(); onLobby(); }}>{ct("lobby")}</button>
        </div>
        <span className="muted">{ct("tasks", done.size, total, course.lang === "net" ? ct("net_lab") : LANG_NAMES[course.lang])}</span>
        <strong className="course-score">XP {course.score}</strong>
      </header>
      {!course.saved && <p className="muted course-guest">{ct("guest")}</p>}

      <div className="course-body">
        <nav className="inst-panel course-menu" aria-label={title}>
          {course.lessons.map((les, n) => {
            const solved = les.items.filter((it) => done.has(it.id)).length;
            const first = n === 0 || course.lessons[n - 1]!.module !== les.module;
            return (
              <div key={les.id}>
                {first && <div className="lab">{les.module}</div>}
                <button type="button" className={`course-lesson${n === lessonIdx ? " current" : ""}${solved === les.items.length ? " done" : ""}`}
                  aria-current={n === lessonIdx ? "page" : undefined} onClick={() => go(n, 0)}>
                  <span>{n + 1}. {les.title}</span><small>{solved}/{les.items.length}</small>
                </button>
              </div>
            );
          })}
        </nav>

        <main className="inst-panel course-main">
          <div className="course-steps">
            <button type="button" className={`hud-btn${step === 0 ? " amber" : ""}`} onClick={() => go(lessonIdx, 0)}>{ct("theory")}</button>
            {lesson.items.map((it, n) => (
              <button key={it.id} type="button" className={`hud-btn${step === n + 1 ? " amber" : ""}${done.has(it.id) ? " ok" : ""}`}
                aria-current={step === n + 1 ? "step" : undefined} onClick={() => go(lessonIdx, n + 1)}>{label(it, n)}</button>
            ))}
            <button type="button" className="hud-btn course-next" onClick={next} data-testid="course-next">{ct("next")}</button>
          </div>

          {help && <section className="course-help"><h3>{ct("help_title")}</h3><Markdown text={ct(course.lang === "project" ? "project_help" : "help")} /></section>}

          {!item && (
            <article className="course-page" key={lesson.id}>
              {verdict && <p className="course-verdict ok">{verdict.text}</p>}
              <h3>{lesson.title}</h3>
              {course.lang === "project" && lessonIdx === 0 && <img className="course-shot" src={playerShot} alt={title} />}
              <Markdown text={lesson.theory} />
            </article>
          )}

          {item && STEPS.includes(item.kind) && <ProjectStep course={course.id} item={item} done={done.has(item.id)} onDone={absorb} />}

          {item && (item.kind === "quiz" || item.kind === "answer") && (
            <article className="course-page">
              <Markdown text={item.prompt} />
              {item.kind === "quiz" ? (
                <div className="course-options">
                  {item.options!.map((option, n) => (
                    <button key={option} type="button" onClick={() => void answer(n)}
                      className={picked === n && verdict ? (verdict.ok ? "right" : "wrong") : ""}>{n + 1}. {option}</button>
                  ))}
                </div>
              ) : (
                <form className="course-short" onSubmit={(e) => { e.preventDefault(); void answer(short); }}>
                  <input value={short} onChange={(e) => setShort(e.target.value)} autoFocus spellCheck={false} autoComplete="off" aria-label={ct("answer")} />
                  <button type="submit" className="hud-btn">{ct("answer")}</button>
                </form>
              )}
              {verdict && <p className={`course-verdict ${verdict.ok ? "ok" : "bad"}`} role="status">{verdict.text}</p>}
              {verdict?.explain && <Markdown text={verdict.explain} />}
            </article>
          )}

          {item?.kind === "code" && (
            <section className="course-work">
              <h3>{item.title}</h3>
              <Markdown text={item.prompt} />
              {item.need?.includes("torch") && <p className="course-verdict bad">{ct("torch")}</p>}
              <textarea ref={editor} className="course-editor" value={code} spellCheck={false} autoCapitalize="off" autoComplete="off"
                autoCorrect="off" wrap="off" autoFocus aria-label={item.title} data-testid="course-editor"
                rows={Math.min(24, Math.max(course.lang === "net" ? 4 : 8, code.split("\n").length + 2))}
                onChange={(e) => { const value = e.target.value; setDrafts((prev) => ({ ...prev, [item.id]: value })); }}
                onKeyDown={onEditorKey} onBlur={saveDraft} />
              <div className="course-actions">
                <button type="button" className="hud-btn" disabled={Boolean(status)} onClick={() => void run(false)}>{ct("run")}</button>
                <button type="button" className="hud-btn ok" disabled={Boolean(status)} onClick={() => void run(true)} data-testid="course-check">{ct("check")}</button>
                <button type="button" className="hud-btn amber" onClick={() => void showHint()} data-testid="course-hint">{ct("hint")}</button>
                <button type="button" className="hud-btn" onClick={() => { setDrafts((prev) => ({ ...prev, [item.id]: item.start ?? "" })); setResult(null); }}>{ct("again")}</button>
              </div>
              <div className="course-output" role="status" data-testid="course-output">
                {status && <p className="note">{status}</p>}
                {hints?.hints.map((text, n) => <p key={text} className="note">{ct("hint_n", n + 1, hints.total, text)}</p>)}
                {hints?.solution && <><p className="ok">{ct("solution")}</p><pre>{hints.solution}</pre></>}
                {result?.ok && <p className="ok">{ct("done")}{result.xp_gained ? ` +${result.xp_gained} XP` : ""}</p>}
                {result?.after && <p className="note">{result.after}</p>}
                {result?.message && <pre className="note">✗ {result.message}</pre>}
                {course.lang === "net" && live /* схема важнее текста: она отвечает, где пропал пакет */}
                {result?.error && <pre className="err">{result.error}</pre>}
                {result?.output && <pre>{result.output}</pre>}
                {result?.image && <img src={`data:image/png;base64,${result.image}`} alt={item.title} />}
                {course.lang !== "net" && live}
                {result && !result.ok && !result.output && !result.error && !result.message && !result.image && !result.live && <p className="note">{ct("no_output")}</p>}
              </div>
            </section>
          )}
        </main>
      </div>
      {course.lang !== "project" && <p className="muted course-foot">{ct("keys")}</p>}
    </div>
  );
}
