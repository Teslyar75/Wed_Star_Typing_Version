/** ИЗ КНИГИ — карточки предложений из прочитанного (RU → целевой язык).
 *  Порт stamina/english/pages_book.py (хаб + drill с микрофоном, подсказкой T и SM-2).
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { t } from "../i18n";
import { useReadingPos } from "../reading/positionStore";
import MatchReadout from "./MatchReadout";
import MicTransmit from "./MicTransmit";
import SpeakButton from "./SpeakButton";
import { scheduleAdvance } from "./speechStd";
import { verdict } from "./textutil";

export const FLIP_OK = 60;

export type BookHubRow = {
  text_id: number;
  title: string;
  lang?: string;
  segments: number;
  sentence_id: number;
  chars: number;
  words: number;
  total?: number;
  ready?: number;
  due?: number;
};

export type BookCard = {
  id: number;
  text_id: number;
  title: string;
  segment_idx: number;
  original: string;
  translation: string;
  reps?: number;
  interval?: number;
  last_score?: number | null;
  due?: string | null;
};

type SpeechResp = {
  ok: boolean;
  score: number;
  need: number;
  verdict: string;
  tone: "green" | "amber" | "red";
  heard?: string;
  marks?: [string, string][] | null;
  xp?: number;
};

type Props = {
  apiBase: string;
  speechLang: string;
  className?: string;
  testId?: string;
  ttsRate?: number;
  onDuck?: (on: boolean) => void;
  onBack?: () => void;
  onPracticeWords?: () => void;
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

export default function BookCardsView({
  apiBase,
  speechLang,
  className = "en-from-book",
  testId,
  ttsRate = 1,
  onDuck,
  onBack,
  onPracticeWords,
}: Props) {
  const jump = useReadingPos((s) => s.jump);
  const curId = useReadingPos((s) => s.textId);

  const [mode, setMode] = useState<"hub" | "drill">("hub");
  const [books, setBooks] = useState<BookHubRow[]>([]);
  const [activeTid, setActiveTid] = useState<number | null>(null);
  const [queue, setQueue] = useState<BookCard[]>([]);
  const [idx, setIdx] = useState(0);
  const [shown, setShown] = useState(false);
  const [holding, setHolding] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const [fb, setFb] = useState<{
    text: string;
    tone: "green" | "amber" | "red";
    score?: number;
    heard?: string;
    marks?: [string, string][] | null;
  } | null>(null);

  const modeRef = useRef(mode);
  const idxRef = useRef(idx);
  const shownRef = useRef(shown);
  const holdingRef = useRef(holding);
  modeRef.current = mode;
  idxRef.current = idx;
  shownRef.current = shown;
  holdingRef.current = holding;

  const reloadHub = useCallback(async () => {
    try {
      const r = await fetch(`${apiBase}/book/hub`, { credentials: "include" });
      if (r.ok) {
        const rows = (await r.json()) as BookHubRow[];
        setBooks(Array.isArray(rows) ? rows : []);
      }
    } catch {
      /* offline */
    }
  }, [apiBase]);

  useEffect(() => {
    void reloadHub();
  }, [reloadHub]);

  const syncBooks = async (book?: BookHubRow) => {
    setBusy(true);
    setMsg("");
    try {
      if (book) jump(book.text_id, book.sentence_id || 0);
      const r = await fetch(`${apiBase}/book/sync`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(book ? { text_id: book.text_id } : {}),
      });
      if (!r.ok) {
        setMsg(await r.text());
        return;
      }
      const j = (await r.json()) as { books?: number; added?: number; ready?: number };
      setMsg(
        `Синхронизировано: книг ${j.books ?? 0} · новых ${j.added ?? 0} · с переводом ${j.ready ?? 0}`,
      );
      await reloadHub();
    } finally {
      setBusy(false);
    }
  };

  const startDrill = async (textId: number | null, dueOnly = true) => {
    setBusy(true);
    setMsg("");
    setFb(null);
    try {
      const qs = new URLSearchParams({ due_only: dueOnly ? "true" : "false", limit: "50" });
      if (textId != null) qs.set("text_id", String(textId));
      const r = await fetch(`${apiBase}/book/queue?${qs.toString()}`, { credentials: "include" });
      if (!r.ok) {
        setMsg(await r.text());
        return;
      }
      const rows = (await r.json()) as BookCard[];
      if (!Array.isArray(rows) || rows.length === 0) {
        setMsg("Нет предложений с переводом — нажмите «Сформировать из прочитанного» или почитайте книгу.");
        setMode("hub");
        return;
      }
      setActiveTid(textId);
      setQueue(rows);
      setIdx(0);
      setShown(false);
      setHolding(false);
      setMode("drill");
    } finally {
      setBusy(false);
    }
  };

  const backToHub = useCallback(() => {
    setMode("hub");
    setQueue([]);
    setIdx(0);
    setShown(false);
    setHolding(false);
    setFb(null);
    void reloadHub();
  }, [reloadHub]);

  const card = mode === "drill" ? queue[idx] ?? null : null;

  const advance = useCallback(() => {
    setIdx((x) => x + 1);
    setShown(false);
    setHolding(false);
    setFb(null);
  }, []);

  const gradeCard = useCallback(
    async (grade: 1 | 2 | 3 | 4) => {
      if (!card) return;
      const r = await fetch(`${apiBase}/book/grade`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ card_id: card.id, grade }),
      });
      if (r.ok) {
        const j = (await r.json()) as { repeat?: boolean };
        window.dispatchEvent(new Event("st-xp"));
        if (j.repeat) {
          setQueue((prev) => {
            const next = [...prev];
            next.splice(Math.min(idxRef.current + 4, next.length), 0, card);
            return next;
          });
        }
      }
      advance();
    },
    [advance, apiBase, card],
  );

  const onSpeech = async (clientScore: number, _transcript: string, alts: string[]) => {
    if (!card || holdingRef.current) return;
    const r = await fetch(`${apiBase}/book/speech`, {
      method: "POST",
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        card_id: card.id,
        score: clientScore,
        alternatives: alts,
      }),
    });
    if (!r.ok) return;
    const j = (await r.json()) as SpeechResp;
    const v = verdict(j.score);
    setFb({
      text: j.ok
        ? `Совпадение ${j.score}% · ${j.verdict || v.text}`
        : `Совпадение ${j.score}% · нужно ≥ ${j.need || FLIP_OK}% · ${j.verdict || v.text}`,
      tone: j.tone || v.tone,
      score: j.score,
      heard: j.heard,
      marks: j.marks,
    });
    if (j.ok) {
      setShown(true);
      window.dispatchEvent(new Event("st-xp"));
      const here = idxRef.current;
      scheduleAdvance(
        () => advance(),
        () => modeRef.current === "drill" && idxRef.current === here,
      );
    }
  };

  // Горячие клавиши в drill (как BookCardsPage.on_key на десктопе)
  useEffect(() => {
    if (mode !== "drill") return;
    const onDown = (e: KeyboardEvent) => {
      if (isEditable(e.target)) return;
      if (e.key === "Escape" || e.key === "Backspace") {
        e.preventDefault();
        backToHub();
        return;
      }
      if (e.key === "Enter" && !shownRef.current && card) {
        e.preventDefault();
        setShown(true);
        return;
      }
      if (shownRef.current && card && e.key >= "1" && e.key <= "4") {
        e.preventDefault();
        void gradeCard(Number(e.key) as 1 | 2 | 3 | 4);
        return;
      }
      if (isHintKey(e) && card) {
        e.preventDefault();
        setHolding(true);
        return;
      }
      if ((e.code === "KeyS" || e.key.toLowerCase() === "s") && !e.ctrlKey && !e.metaKey && !e.altKey && card) {
        e.preventDefault();
        advance();
      }
    };
    const onUp = (e: KeyboardEvent) => {
      if (isHintKey(e)) setHolding(false);
    };
    window.addEventListener("keydown", onDown);
    window.addEventListener("keyup", onUp);
    return () => {
      window.removeEventListener("keydown", onDown);
      window.removeEventListener("keyup", onUp);
    };
  }, [advance, backToHub, card, gradeCard, mode]);

  const totalReady = books.reduce((s, b) => s + (b.ready || 0), 0);
  const totalDue = books.reduce((s, b) => s + (b.due || 0), 0);

  if (mode === "drill") {
    if (!card) {
      return (
        <section className={`${className} en-book-drill`} data-testid={testId}>
          <div className="inst-panel en-book-done">
            <h2 className="route-title">СЕССИЯ ЗАВЕРШЕНА ✓</h2>
            <p className="muted">Все доступные предложения пройдены.</p>
            <div className="bridge-actions">
              <button type="button" className="hud-btn" onClick={backToHub}>
                ← К списку
              </button>
              <button
                type="button"
                className="hud-btn amber"
                onClick={() => void startDrill(activeTid, false)}
              >
                Ещё раз
              </button>
            </div>
          </div>
        </section>
      );
    }

    const faceText = holding ? card.original : card.translation;

    return (
      <section className={`${className} en-book-drill`} data-testid={testId}>
        <header className="en-review-head">
          <div>
            <button type="button" className="hud-btn" onClick={backToHub}>
              ← К списку
            </button>{" "}
            <strong className="en-book-drill-title">{card.title}</strong>
            <span className="muted">
              {" "}
              · #{card.segment_idx + 1} · повтор {card.reps || 0}
              {card.last_score != null ? ` · посл. ${card.last_score}%` : ""}
            </span>
          </div>
          <div className="en-route-bar">
            <div className="en-lvl-bar">
              <div style={{ width: `${(idx / Math.max(1, queue.length)) * 100}%` }} />
            </div>
            <span className="mono muted">
              {idx + 1} / {queue.length}
            </span>
          </div>
        </header>

        <div className="inst-panel en-book-card">
          <div className="muted mono en-review-meta">
            {holding ? "ПОДСКАЗКА (ОРИГИНАЛ)" : "ПЕРЕВОД → СКАЖИ ВСЛУХ"}
          </div>
          <p className={`en-book-face${holding ? " is-hint" : ""}`}>{faceText}</p>

          {shown && (
            <div className="en-book-answer">
              <p className="en-book-orig">{card.original}</p>
            </div>
          )}

          <div className="bridge-actions">
            {!shown ? (
              <button type="button" className="hud-btn amber" onClick={() => setShown(true)}>
                Показать ответ (Enter)
              </button>
            ) : (
              <>
                <button type="button" className="hud-btn" onClick={() => void gradeCard(1)}>
                  1 · Снова
                </button>
                <button type="button" className="hud-btn" onClick={() => void gradeCard(2)}>
                  2 · Трудно
                </button>
                <button type="button" className="hud-btn" onClick={() => void gradeCard(3)}>
                  3 · Хорошо
                </button>
                <button type="button" className="hud-btn amber" onClick={() => void gradeCard(4)}>
                  4 · Легко
                </button>
              </>
            )}
            <button
              type="button"
              className="hud-btn"
              onPointerDown={() => setHolding(true)}
              onPointerUp={() => setHolding(false)}
              onPointerLeave={() => setHolding(false)}
              onPointerCancel={() => setHolding(false)}
            >
              Подсказка (T)
            </button>
            <SpeakButton text={card.original} lang={speechLang} rate={ttsRate} onDuck={onDuck} />
            <button type="button" className="hud-btn" onClick={advance}>
              Пропустить (S)
            </button>
          </div>

          <MicTransmit
            key={`${card.id}:${idx}`}
            expected={card.original}
            mode="sentence"
            enabled={!holding}
            onDuck={onDuck}
            onResult={(sc, tr, alts) => void onSpeech(sc, tr, alts)}
          />

          {fb && (
            <div className={`en-book-fb tone-${fb.tone}`}>
              <p>{fb.text}</p>
              {fb.marks && fb.score != null && (
                <MatchReadout score={fb.score} heard={fb.heard} missed={fb.marks.filter(([, st]) => st === "miss").map(([w]) => w)} />
              )}
            </div>
          )}

          <p className="muted en-book-keys">
            Enter — ответ · 1–4 — оценка · T — держать подсказку · S — пропустить · Esc — список
          </p>
        </div>
      </section>
    );
  }

  return (
    <section className={className} data-testid={testId}>
      <header className="missions-map-head">
        <div className="en-wh-strip">
          {onBack && (
            <button type="button" className="hud-btn" onClick={onBack}>
              ← {t("back")}
            </button>
          )}
          <h2 className="route-title">
            {t("en_from_book_title") || "ИЗ КНИГИ"} · {totalReady}
          </h2>
          <span className="muted">
            к повтору {totalDue} · книг {books.length}
          </span>
        </div>
        <p className="muted">
          {t("en_from_book_blurb") ||
            "Предложения только из прочитанного. Карточка: русский → скажи вслух."}
        </p>
        <div className="bridge-actions">
          <button
            type="button"
            className="hud-btn"
            disabled={busy}
            onClick={() => void syncBooks()}
          >
            {busy ? "⏳ Собираю…" : "Сформировать из прочитанного"}
          </button>
          <button
            type="button"
            className="hud-btn amber"
            disabled={busy || totalReady === 0}
            onClick={() => void startDrill(null, false)}
          >
            ▶ Практика
          </button>
          {totalDue > 0 && (
            <button
              type="button"
              className="hud-btn"
              disabled={busy}
              onClick={() => void startDrill(null, true)}
            >
              К повтору ({totalDue})
            </button>
          )}
        </div>
      </header>

      {msg && <p className="mission-map-hint">{msg}</p>}

      <ul className="en-book-list">
        {books.map((b) => (
          <li key={b.text_id} className={`en-book-row ${curId === b.text_id ? "on" : ""}`}>
            <div>
              <strong>{b.title}</strong>
              <p className="muted">
                предложений {b.total ?? 0} · с переводом {b.ready ?? 0} · к повтору {b.due ?? 0} ·
                позиция {b.sentence_id}/{b.segments}
              </p>
            </div>
            <div className="bridge-actions">
              <button
                type="button"
                className="hud-btn"
                disabled={busy}
                onClick={() => void syncBooks(b)}
              >
                {t("en_book_form") || "Сформировать"}
              </button>
              <button
                type="button"
                className="hud-btn amber"
                disabled={busy || !(b.ready || 0)}
                onClick={() => {
                  jump(b.text_id, b.sentence_id || 0);
                  void startDrill(b.text_id, true);
                }}
              >
                ▶ {t("en_book_practice") || "Практика"}
              </button>
              {onPracticeWords && (
                <button
                  type="button"
                  className="hud-btn"
                  onClick={() => {
                    jump(b.text_id, b.sentence_id || 0);
                    onPracticeWords();
                  }}
                >
                  Миссии слов
                </button>
              )}
            </div>
          </li>
        ))}
        {!books.length && (
          <li className="muted">
            {t("from_book_need") ||
              "Пока нет книг на полке: откройте книгу в Скорочтении, полистайте и нажмите «Сформировать из прочитанного»."}
          </li>
        )}
      </ul>
    </section>
  );
}
