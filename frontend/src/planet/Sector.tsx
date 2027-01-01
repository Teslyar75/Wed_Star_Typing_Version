/** Вылет в сектор: приказы терраформеру на изучаемом языке, затем доклад о построенном. */
import { useCallback, useEffect, useRef, useState } from "react";
import { speakUtterance, stopSpeaking } from "../english/speak";
import { getLang } from "../i18n";
import { type Home, planetApi, pt, type SectorResult, type SectorStep, type SectorView } from "./api";
import Entity from "./Entity";
import Field from "./Field";
import { errorText } from "./Talk";
import { hear, SPEECH } from "./voice";

type Note = { text: string; tone: "ok" | "bad" | "wait" } | null;

export default function Sector({ home, first, sound, onLeave }: { home: Home; first: SectorView; sound: boolean; onLeave: (next: string) => void }) {
  const land = home.land, at = land.sectors.findIndex((s) => s.id === first.id);
  const [view, setView] = useState(first);
  const [text, setText] = useState("");
  const [orion, setOrion] = useState(pt("watch"));
  const [note, setNote] = useState<Note>(null);
  const [busy, setBusy] = useState(false);
  const [live, setLive] = useState(false);
  const [result, setResult] = useState<SectorResult | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const stop = useRef<(() => void) | null>(null);
  const now = useRef(view);
  now.current = view;

  const say = useCallback((words: string, code = getLang()) => { if (sound && words) speakUtterance({ text: words, lang: code }); }, [sound]);
  useEffect(() => {
    say(`${pt("watch")} ${first.task}`);
    return () => { stop.current?.(); stopSpeaking(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- первое задание читаем один раз
  }, []);
  useEffect(() => { if (!busy && !live) input.current?.focus(); }, [view.n, busy, live]);

  /** Машина закончила: Орион даёт следующее задание. */
  const arrived = useCallback(() => {
    const v = now.current;
    if (v.over) return;
    const words = pt(v.built && !v.told ? "all_built" : "done_next");
    setOrion(words);
    if (!stop.current) say(v.built && !v.told ? `${words} ${v.task}` : v.task);
  }, [say]);

  const take = (step: SectorStep, spoken: boolean, won = false) => {
    const v = step.verdict, order = step.sector.jobs.length > view.jobs.length;
    setView(step.sector);
    if (v.word) {
      setNote({ text: pt("whole"), tone: "wait" });
      return;
    }
    if (!v.ok) {
      setNote({ text: spoken ? pt("heard", v.said) : v.wrong ? pt("check_word", v.wrong) : pt("unfinished"), tone: "bad" });
      if (v.lesson) { setOrion(pt("teaches", v.lesson)); say(pt("teaches", v.lesson)); }
      input.current?.select();
      return;
    }
    setText("");
    setNote({ text: [`+${v.got}`, v.quality ? pt("speech", v.quality) : "", won ? pt("won") : "", v.phrase].filter(Boolean).join(" · "), tone: "ok" });
    if (step.result) {
      const r = step.result, words = `${pt(r.stars ? "test_ok" : "test_no", r.percent)}${r.lesson ? ` ${pt("repeat_lesson", r.lesson)}` : ""}`;
      setResult(r);
      setOrion(words);
      say(words);
    } else if (order) {
      setOrion(pt("obeys", land.name));
      say(v.phrase, SPEECH[view.lang]);
    } else {
      setOrion(pt("ok"));
      say(step.sector.task);
    }
  };
  const run = async (go: () => Promise<void>) => {
    if (busy) return;
    setBusy(true);
    try {
      await go();
    } catch (e) {
      setNote({ text: errorText(e), tone: "bad" });
    } finally {
      setBusy(false);
    }
  };
  const send = () => text.trim() && run(async () => take(await planetApi.order(view.n, { text }), false));
  const act = (what: "hint" | "harder" | "easier" | "later") => run(async () => { setView((await planetApi.sectorDo(view.n, what)).sector); if (what === "later") { setText(""); setNote(null); } });
  const level = async (n: number) => {
    for (let k = view.level; k !== n; k += Math.sign(n - k)) await act(n > view.level ? "harder" : "easier");
  };
  const appeal = () => run(async () => {
    setNote({ text: pt("deciding"), tone: "wait" });
    const r = await planetApi.sectorAppeal(view.n);
    if (r.accept) take(r as SectorStep, false, true);
    else {
      setNote({ text: pt(r.answered ? "refused" : "no_reply"), tone: "bad" });
      if (r.sector) setView(r.sector);
    }
    if (r.comment) { setOrion(r.comment); say(r.comment); }
  });
  const speak = async () => {
    if (live) { stop.current?.(); return; }
    if (busy || view.over) return;
    stopSpeaking();
    setLive(true);
    setNote({ text: pt("listening"), tone: "wait" });
    stop.current = () => undefined;
    try {
      const { heard, deaf } = await hear(view.lang, (s) => { stop.current = s; });
      if (heard.length) await run(async () => take(await planetApi.order(view.n, { heard }), true));
      else setNote({ text: pt(deaf ? "no_mic" : "silence"), tone: "bad" });
    } finally {
      stop.current = null;
      setLive(false);
    }
  };
  const keys = (e: React.KeyboardEvent) => {
    const act2 = result ? (e.key === "Enter" ? () => onLeave(result.next) : null)
      : e.key === "F3" ? () => void act("hint") : e.key === "F2" || (e.key === " " && !text) ? () => void speak()
        : e.key === "F6" && view.appeal && home.ai ? () => void appeal()
          : e.key === "ArrowUp" && !view.built ? () => void act("harder") : e.key === "ArrowDown" && !view.built ? () => void act("easier") : null;
    if (!act2 || (e.target instanceof HTMLButtonElement && (e.key === " " || e.key === "Enter"))) return;
    e.preventDefault();
    e.stopPropagation();
    act2();
  };

  const busyNow = busy || live;
  return (
    <div className="pl-sector" onKeyDown={keys}>
      <Field land={land} view={view} onDone={arrived} />
      <div className="pl-hud-top">
        <h3 className="pl-plate">{pt("sector", at + 1, land.sectors[at]!.name)}</h3>
        <p className="pl-plate pl-says" aria-live="polite">{pt("orion", orion)}</p>
        <p className="pl-plate pl-world">{land.scene.book ? pt("world", land.scene.book.slice(0, 50)) : pt("no_world")}</p>
      </div>
      <div className="pl-hud">
        <div className="pl-plate pl-being"><Entity scene={land.scene} /></div>
        <div className="pl-plate pl-order">
          {result ? (
            <div className="pl-result" data-testid="planet-result">
              <div className="pl-stars">{"★".repeat(result.stars) + "☆".repeat(3 - result.stars)}</div>
              <button type="button" className="hud-btn amber" autoFocus onClick={() => onLeave(result.next)}>{pt("to_map")}</button>
            </div>
          ) : (
            <>
              {view.built ? <small className="pl-amber">{pt("report", view.told + 1, view.reports)}</small> : (
                <div className="pl-levels" role="radiogroup">
                  {(["easy", "detailed", "hard"] as const).map((k, i) => (
                    <button key={k} type="button" role="radio" aria-checked={view.level === i + 1} disabled={busyNow || i + 1 < view.plan} onClick={() => void level(i + 1)}>{view.level === i + 1 ? "●" : "○"} {pt(k)} +{i + 1}</button>
                  ))}
                </div>
              )}
              <p className="pl-ask">{view.task}</p>
              {view.hint && <p className="pl-hint">{view.hint}</p>}
              <input ref={input} value={text} disabled={busy} autoComplete="off" autoCapitalize="off" spellCheck={false} lang={view.lang} aria-label={view.task} placeholder={pt(view.built ? "report_in" : "order_in", view.lang.toUpperCase())}
                onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") { e.stopPropagation(); void send(); } }} />
              <div className="pl-keys">
                <button type="button" className={`hud-btn${live ? " danger" : ""}`} disabled={busy} onClick={() => void speak()}>{live ? `■ ${pt("stop")}` : `🎙 ${pt("say")}`}</button>
                <button type="button" className="hud-btn amber" disabled={busyNow || !text.trim()} onClick={() => void send()}>{pt("send")}</button>
                <button type="button" className="hud-btn" disabled={busyNow} onClick={() => void act("hint")}>{pt("hint")}</button>
                {!view.built && <button type="button" className="hud-btn" disabled={busyNow} onClick={() => void act("later")}>{pt("other")}</button>}
                {view.appeal && home.ai && <button type="button" className="hud-btn" disabled={busyNow} onClick={() => void appeal()}>{pt("appeal")}</button>}
              </div>
            </>
          )}
          {note && <p className={`pl-note ${note.tone}`} role="status">{note.text}</p>}
        </div>
        <div className="pl-plate pl-gauge">
          <strong>{land.name}</strong>
          <span>{view.lang.toUpperCase()} · {view.n} / {view.size} · {pt("score", view.points)}</span>
          <div className="pl-tank"><i style={{ width: `${(100 * view.n) / view.size}%` }} /></div>
        </div>
      </div>
    </div>
  );
}
