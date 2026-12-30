/** Плеер, поиск, закладки и карточка слова читалки (десктоп — stamina/speedread/book_tools.py). */
import { useEffect, useState } from "react";
import { speakUtterance } from "../english/speak";
import { bt } from "./bookI18n";
import { pieces, type Mark, type Span } from "./bookText";
import { getTrStore } from "./trCache";
import type { useBookVoice } from "./useBookVoice";

export type Tint = Span & { cls: string };

/** Текст с отметками; data-at — место куска в книге, по нему находим слово под курсором. */
export function PageText({ text, base, tints }: { text: string; base: number; tints: Tint[] }) {
  return <>{pieces(text, base, tints).map(([part, at, cls]) => <span key={at} data-at={at} className={cls || undefined}>{part}</span>)}</>;
}

/** Символ книги под точкой экрана. */
export function charAtPoint(x: number, y: number): number | null {
  const doc = document as Document & {
    caretPositionFromPoint?: (x: number, y: number) => { offsetNode: Node; offset: number } | null;
    caretRangeFromPoint?: (x: number, y: number) => Range | null;
  };
  const p = doc.caretPositionFromPoint?.(x, y);
  const r = p ? null : doc.caretRangeFromPoint?.(x, y);
  const node = p?.offsetNode ?? r?.startContainer;
  const at = node?.parentElement?.closest<HTMLElement>("[data-at]")?.dataset.at;
  return at === undefined ? null : Number(at) + (p?.offset ?? r?.startOffset ?? 0);
}

const SLEEP = [0, 15, 30, 45, 60];

export function BookPlayer({ voice, at }: { voice: ReturnType<typeof useBookVoice>; at: number }) {
  const [sleep, setSleep] = useState(0);
  const { state, pause } = voice;
  useEffect(() => {
    if (!sleep || state !== "playing") return;
    const timer = setTimeout(() => {
      pause();
      setSleep(0);
    }, sleep * 60_000);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- таймер заводят кнопкой, а не каждой фразой
  }, [sleep, state]);
  const main = () => (state === "playing" ? voice.pause() : state === "paused" ? voice.resume() : voice.playFrom(at));
  const status = voice.ended ? bt("finished") : state === "playing" && voice.waiting ? bt("wait")
    : state === "idle" ? "" : `${Math.round((1 - voice.left) * 100)}%${voice.spare ? ` · ${bt("browser")}` : ""}`;
  return (
    <div className="sr-book-player" data-testid="book-player">
      <button type="button" className="hud-btn ok" onClick={main}>{bt(state === "playing" ? "pause" : state === "paused" ? "resume" : "read")}</button>
      <button type="button" className="hud-btn" title={bt("stop")} onClick={voice.stop}>■</button>
      <button type="button" className="hud-btn" title={bt("prev")} onClick={() => voice.move(-1)}>◀◀</button>
      <button type="button" className="hud-btn" title={bt("next")} onClick={() => voice.move(1)}>▶▶</button>
      <button type="button" className="hud-btn" title={bt("slower")} onClick={() => voice.setRate(-1)}>−</button>
      <span>×{voice.rate.toFixed(2)}</span>
      <button type="button" className="hud-btn" title={bt("faster")} onClick={() => voice.setRate(1)}>+</button>
      {voice.voices.length > 0 && (
        <select value={voice.voice} title={`${bt("voice")}. ${bt("privacy")}`} aria-label={bt("voice")} onChange={(e) => voice.setVoice(e.target.value)}>
          {voice.voices.map((v) => <option key={v.id} value={v.id}>{v.name} · {v.accent} · {v.gender === "F" ? "♀" : "♂"}</option>)}
        </select>
      )}
      <button type="button" className={`hud-btn${sleep ? " amber" : ""}`} title={bt("sleep")}
        onClick={() => setSleep((n) => SLEEP[(SLEEP.indexOf(n) + 1) % SLEEP.length]!)}>{sleep ? bt("sleep_n", sleep) : bt("sleep_off")}</button>
      <span className="muted" role="status">{status}</span>
    </div>
  );
}

export function FindPanel({ aside, book, found, now, query, onQuery, onGo, onClose }: {
  /** найденное на правой странице: панель — слева */
  aside: boolean; book: string; found: Span[]; now: number; query: string; onQuery: (q: string) => void; onGo: (i: number) => void; onClose: () => void;
}) {
  const step = (d: number) => found.length && onGo((now + d + found.length) % found.length);
  return (
    <aside className={`sr-book-side${aside ? " left" : ""}`} aria-label={bt("search")}>
      <header>
        <input autoFocus value={query} placeholder={bt("search_tip")} aria-label={bt("search")} onChange={(e) => onQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") step(e.shiftKey ? -1 : 1);
            if (e.key === "Escape") onClose();
          }} />
        <small>{found.length ? `${now + 1} / ${found.length}` : query.trim() ? bt("none") : ""}</small>
        <button type="button" className="hud-btn" onClick={() => step(-1)} aria-label="▲">▲</button>
        <button type="button" className="hud-btn" onClick={() => step(1)} aria-label="▼">▼</button>
        <button type="button" className="hud-btn" onClick={onClose} aria-label="✕">✕</button>
      </header>
      {found.slice(0, 60).map((f, i) => (
        <button key={f.a} type="button" className={`sr-book-hit${i === now ? " on" : ""}`} onClick={() => onGo(i)}>
          <small>{Math.round((100 * f.a) / Math.max(1, book.length))}%</small> …{book.slice(Math.max(0, f.a - 40), f.a)}<b>{book.slice(f.a, f.b)}</b>{book.slice(f.b, f.b + 60)}…
        </button>
      ))}
    </aside>
  );
}

export function MarksPanel({ book, marks, onHere, onGo, onDrop, onNote, onClose }: {
  book: string; marks: Mark[]; onHere: () => void; onGo: (at: number) => void; onDrop: (ts: number) => void;
  onNote: (ts: number, note: string) => void; onClose: () => void;
}) {
  return (
    <aside className="sr-book-side" aria-label={bt("marks")}>
      <header>
        <button type="button" className="hud-btn amber" onClick={onHere}>{bt("mark_here")}</button>
        <button type="button" className="hud-btn" onClick={onClose} aria-label="✕">✕</button>
      </header>
      {!marks.length && <p className="muted">{bt("no_marks")}</p>}
      {marks.map((m) => (
        <div key={m.ts} className="sr-book-mark">
          <button type="button" className="sr-book-hit" onClick={() => onGo(m.a)}>
            <small>{m.b > m.a ? "❝" : "★"} {Math.round((100 * m.a) / Math.max(1, book.length))}%</small> {m.text.slice(0, 220)}
          </button>
          <input defaultValue={m.note} placeholder={bt("note")} aria-label={bt("note")} onBlur={(e) => onNote(m.ts, e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()} />
          <button type="button" className="hud-btn danger" onClick={() => onDrop(m.ts)} aria-label="✕">✕</button>
        </div>
      ))}
    </aside>
  );
}

export function WordCard({ word, lang, x, y, onRead, onQuote, onClose }: {
  word: string; lang: string; x: number; y: number; onRead: () => void; onQuote: (note: boolean) => void; onClose: () => void;
}) {
  const [tr, setTr] = useState("…");
  useEffect(() => {
    const store = getTrStore(lang);
    store.request(word, 0, "bookword");
    let tries = 0;
    const look = () => {
      const hit = store.cached(word) || store.get(word);
      if (hit) setTr(hit);
      else if (++tries > 50) setTr(bt("no_tr"));
      else timer = window.setTimeout(look, 150);
    };
    let timer = window.setTimeout(look, 0);
    return () => window.clearTimeout(timer);
  }, [word, lang]);
  const act = (fn: () => void) => () => {
    onClose();
    fn();
  };
  return (
    <div className="sr-book-word" role="dialog" aria-label={word}
      style={{ left: Math.max(8, Math.min(x, window.innerWidth - 270)), top: Math.max(8, Math.min(y + 12, window.innerHeight - 250)) }}>
      <strong>{word}</strong>
      <p>{tr}</p>
      <button type="button" className="hud-btn" onClick={act(() => void speakUtterance({ text: word, lang }))}>{bt("say")}</button>
      <button type="button" className="hud-btn ok" onClick={act(onRead)}>{bt("from_here")}</button>
      <button type="button" className="hud-btn" onClick={act(() => onQuote(false))}>{bt("quote")}</button>
      <button type="button" className="hud-btn" onClick={act(() => onQuote(true))}>{bt("quote_note")}</button>
    </div>
  );
}
