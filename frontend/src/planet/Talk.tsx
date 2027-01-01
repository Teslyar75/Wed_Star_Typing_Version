/** Разговор — одна часть экзамена: собеседник, задание, ответ голосом или набором, топливо. */
import { useCallback, useEffect, useRef, useState } from "react";
import { listenOnce } from "../english/asr";
import { speakUtterance, stopSpeaking } from "../english/speak";
import { getLang } from "../i18n";
import { type Home, type Paper, PlanetError, planetApi, pt, type Result, type Step } from "./api";
import { Face, type Mood } from "./art";

const SPEECH: Record<string, string> = { en: "en-US", de: "de-DE", fr: "fr-FR", es: "es-ES", it: "it-IT" };
const GLAD_MS = 2400;
const NEXT_MS = { say: 2400, other: 900 };
type Line = { who: string; text: string; reply: string };

export const errorText = (e: unknown) => pt(e instanceof PlanetError && e.status === 401 ? "login" : "offline");

export default function Talk({ home, first, sound, onDone, onLeave }: { home: Home; first: Paper; sound: boolean; onDone: (r: Result) => void; onLeave: () => void }) {
  const theme = home.themes.find((x) => x.id === first.theme)!;
  const who = theme.speakers[first.part] ?? "margaret";
  const name = home.cast[who]!.name;
  const part = home.parts.find((p) => p.id === first.part)!.name;
  const [paper, setPaper] = useState(first);
  const [text, setText] = useState("");
  const [mood, setMood] = useState<Mood>("");
  const [orion, setOrion] = useState(pt("on_air", name, part));
  const [note, setNote] = useState<{ text: string; tone: "ok" | "bad" | "wait" } | null>(null);
  const [chat, setChat] = useState<Line[]>([]);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<Result | null>(null);
  const [live, setLive] = useState(false);
  const stop = useRef<(() => void) | null>(null);
  const input = useRef<HTMLInputElement & HTMLTextAreaElement>(null);
  const timers = useRef<number[]>([]);
  const task = paper.task;
  const lang = paper.lang;

  const later = useCallback((ms: number, go: () => void) => void timers.current.push(window.setTimeout(go, ms)), []);
  const say = useCallback((words: string, code: string) => { if (sound && words) speakUtterance({ text: words, lang: code }); }, [sound]);
  /** Собеседник говорит на изучаемом языке; без него задание читает Орион. */
  const giveTask = useCallback((p: Paper) => {
    if (p.task) say(p.task.line || p.task.prompt, p.task.line ? SPEECH[p.lang]! : getLang());
  }, [say]);

  useEffect(() => {
    giveTask(first);
    const mine = timers.current;
    return () => {
      mine.forEach(clearTimeout);
      stop.current?.();
      stopSpeaking();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- первое задание читаем один раз
  }, []);
  useEffect(() => { if (!busy && !live) input.current?.focus(); }, [paper.i, busy, live]);

  const fail = (e: unknown) => setNote({ text: errorText(e), tone: "bad" });

  /** Решение сервера: топливо, лицо собеседника, следующее задание. */
  const take = (step: Step, spoken: boolean, won = false) => {
    const v = step.verdict, was = paper.task!;
    if (!v.ok && !v.mark) {
      setMood("bad");
      setNote({ tone: "bad", text: spoken ? pt("heard", v.said) : was.kind === "choice" ? pt("wrong") : was.kind === "say" ? (v.wrong ? pt("check_word", v.wrong) : pt("unfinished")) : was.prompt });
      setPaper(step.paper!);
      if (!spoken) input.current?.select();
      return;
    }
    setMood(v.ok ? "good" : "bad");
    if (v.ok) later(GLAD_MS, () => setMood((m) => (m === "good" ? "" : m)));
    const bits = [`+${v.got}`];
    if (v.quality) bits.push(pt("speech", v.quality));
    if (won) bits.push(pt("won"));
    if (v.mark) {
      const m = v.mark, lost = was.labels!.filter((_l, i) => !m.points[i]);
      bits.push(pt("points", m.points.filter(Boolean).length, m.points.length, m.words) + (m.language >= 0 ? `, ${pt("language", m.language)}` : ""));
      setOrion([lost.length ? pt("missing", lost.join("; ")) : "", m.comment].filter(Boolean).join(" ") || pt("accepted"));
    } else {
      if (was.kind !== "choice") bits.push(v.phrase);
      const next = step.paper?.task;
      setOrion(next?.line && !next.hidden && !was.line && !next.text ? pt("scene", name) : pt("accepted"));
      setChat((c) => [...c, { who: was.line ? name : "", text: was.line || asked(was), reply: v.phrase }].slice(-4));
    }
    setNote({ text: bits.join(" · "), tone: "ok" });
    setText("");
    if (step.result) {
      setResult(step.result);
      setPaper({ ...paper, percent: step.result.percent, task: null });
      onDone(step.result);
      return;
    }
    setPaper(step.paper!);
    if (was.kind === "say") say(v.phrase, SPEECH[lang]!);
    later(was.kind === "say" ? NEXT_MS.say : NEXT_MS.other, () => giveTask(step.paper!));
  };

  const run = async (go: () => Promise<void>) => {
    if (busy) return;
    timers.current.forEach(clearTimeout);
    timers.current = [];
    setBusy(true);
    try {
      await go();
    } catch (e) {
      fail(e);
    } finally {
      setBusy(false);
    }
  };
  const answer = (value: string) => value.trim() && run(async () => take(await planetApi.answer(paper.i, { text: value }), false));
  const tell = () => text.trim() && run(async () => {
    setNote({ text: pt("reading"), tone: "wait" });
    take(await planetApi.tell(paper.i, text), false);
  });
  const hint = () => run(async () => setPaper((await planetApi.hint(paper.i)).paper));
  const appeal = () => run(async () => {
    setNote({ text: pt("deciding"), tone: "wait" });
    const r = await planetApi.appeal(paper.i);
    if (r.accept) take(r as Step, false, true);
    else {
      setNote({ text: pt(r.answered ? "refused" : "no_reply"), tone: "bad" });
      if (r.paper) setPaper(r.paper);
    }
    if (r.comment) {
      setOrion(r.comment);
      say(r.comment, getLang());
    }
  });
  const speak = async () => {
    if (live) {
      stop.current?.();
      return;
    }
    if (busy || !task) return;
    stopSpeaking();
    timers.current.forEach(clearTimeout);
    timers.current = [];
    setLive(true);
    setNote({ text: pt("listening"), tone: "wait" });
    try {
      const r = await listenOnce({ expected: "", lang: SPEECH[lang], onReadyStop: (s) => { stop.current = s; } });
      const heard = [...new Set([r.transcript, ...r.alternatives].map((s) => s.trim()).filter(Boolean))];
      if (!heard.length) setNote({ text: pt(r.engine === "none" ? "no_mic" : "silence"), tone: "bad" });
      else if (task.kind === "open") {
        setText((t) => (t.trim() ? `${t.replace(/[ .]+$/, "")}. ` : "") + heard[0]);
        setNote(null);
      } else await run(async () => take(await planetApi.answer(paper.i, { heard }), true));
    } finally {
      stop.current = null;
      setLive(false);
    }
  };

  const keys = (e: React.KeyboardEvent) => {
    if (e.key === "F3" && task && task.kind !== "open") { e.preventDefault(); void hint(); }
    else if (e.key === "F6" && paper.appeal && home.ai) { e.preventDefault(); void appeal(); }
    else if (e.key === "F2" && task) { e.preventDefault(); void speak(); }
    else if (e.key === " " && !text && task && task.kind !== "choice") { e.preventDefault(); void speak(); }
    else if (task?.options && /^[1-3]$/.test(e.key)) { e.preventDefault(); void answer(e.key); }
    else if (e.key === "Enter" && result) { e.preventDefault(); onLeave(); }
    else return;
    e.stopPropagation();
  };

  return (
    <div className="pl-talk" onKeyDown={keys}>
      <header className="pl-orion">
        <Face who="orion" name={home.cast.orion!.name} />
        <div>
          <h3>{theme.name[0]!.toUpperCase() + theme.name.slice(1)} · {part}</h3>
          <p aria-live="polite">{pt("orion", orion)}</p>
        </div>
        <div className="pl-fuel">
          <span>{pt("fuel", paper.percent)}</span> <small>{lang.toUpperCase()} · {pt("task", Math.min(paper.i + 1, paper.size), paper.size)}</small>
          <div className="pl-tank" data-full={paper.percent >= home.pass || undefined}><i style={{ width: `${paper.percent}%` }} /><b style={{ left: `${home.pass}%` }} /></div>
        </div>
      </header>
      <div className="pl-body">
        <figure>
          <Face who={who} name={name} mood={mood} />
          <figcaption><strong>{name}</strong><span>{home.cast[who]!.about}</span></figcaption>
        </figure>
        <div className="pl-work">
          {result ? (
            <div className="pl-result" data-testid="planet-result">
              <div className="pl-stars">{"★".repeat(result.stars) + "☆".repeat(3 - result.stars)}</div>
              <p>{pt(result.passed ? "part_ok" : "part_no", result.percent)}</p>
              {result.fuel && <p>{pt("fuelled", "MAX")}</p>}
              {first.part === "test" && result.passed && <p>{result.closed ? pt("closed") : pt("due", result.due)}</p>}
              {first.part === "test" && result.passed && <p className="muted">{pt("honest")}</p>}
              <button type="button" className="hud-btn amber" autoFocus onClick={onLeave}>{pt("to_theme")}</button>
            </div>
          ) : task && (
            <>
              {task.text && <p className={task.card ? "pl-card" : "pl-text"}>{task.text}</p>}
              {task.hidden
                ? <button type="button" className="hud-btn pl-ear" onClick={() => speakUtterance({ text: task.line, lang: SPEECH[lang]! })}>🔊 {pt("again")}</button>
                : task.line && <p className="pl-line">{name}: {task.line}</p>}
              <p className="pl-ask">{task.line || task.kind !== "say" ? task.prompt : pt("orion", asked(task))}</p>
              {task.options && (
                <div className="pl-options">{task.options.map((o, i) => <button key={o} type="button" className="hud-btn" disabled={busy} onClick={() => void answer(String(i + 1))}>{i + 1}. {o}</button>)}</div>
              )}
              {task.labels && <ul className="pl-points">{task.labels.map((l) => <li key={l}>{l}</li>)}</ul>}
              {paper.hint && <p className="pl-hint">{paper.hint}</p>}
              {task.kind === "open" ? (
                <>
                  <textarea ref={input} value={text} maxLength={1200} rows={6} disabled={busy} spellCheck={false} lang={lang} aria-label={task.prompt} onChange={(e) => setText(e.target.value)}
                    onKeyDown={(e) => { if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) void tell(); }} />
                  <small className="muted">{pt("words", text.match(/\p{L}+/gu)?.length ?? 0, task.minimum ?? 0)}</small>
                </>
              ) : task.kind !== "choice" && (
                <input ref={input} value={text} disabled={busy} autoComplete="off" autoCapitalize="off" spellCheck={false} lang={lang} placeholder={pt("answer_in", lang.toUpperCase())} aria-label={task.prompt}
                  onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") { e.stopPropagation(); void answer(text); } }} />
              )}
              <div className="pl-keys">
                {task.kind !== "choice" && <button type="button" className={`hud-btn${live ? " danger" : ""}`} disabled={busy} onClick={() => void speak()}>{live ? `■ ${pt("stop")}` : `🎙 ${pt("say")}`}</button>}
                {task.kind !== "choice" && <button type="button" className="hud-btn amber" disabled={busy || !text.trim()} onClick={() => void (task.kind === "open" ? tell() : answer(text))}>{pt(task.kind === "open" ? "hand_in" : "send")}</button>}
                {task.kind !== "open" && <button type="button" className="hud-btn" disabled={busy} onClick={() => void hint()}>{pt("hint")}</button>}
                {!task.hidden && <button type="button" className="hud-btn" onClick={() => giveTask(paper)}>🔊 {pt("repeat")}</button>}
                {paper.appeal && home.ai && <button type="button" className="hud-btn" disabled={busy} onClick={() => void appeal()}>{pt("appeal")}</button>}
              </div>
              {note && <p className={`pl-note ${note.tone}`} role="status">{note.text}</p>}
              <div className="pl-chat">{chat.map((c, i) => <p key={i}>{c.who ? `${c.who}: ${c.text}` : pt("orion", c.text)}<br />{pt("me", c.reply)}</p>)}</div>
            </>
          )}
          {result && note && <p className={`pl-note ${note.tone}`} role="status">{note.text}</p>}
        </div>
      </div>
    </div>
  );
}

/** Просьба Ориона: «Как сказать…» — для слов и правила, где задание — просто перевод. */
function asked(task: { kind: string; line: string; text: string; lesson: number; prompt: string }): string {
  return task.kind === "say" && !task.line && !task.text && task.lesson === 1 ? pt("how", task.prompt) : task.prompt;
}
