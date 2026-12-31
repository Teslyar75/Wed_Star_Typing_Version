/** Окошко слова: перевод, действия, «Знаю / Не знаю». Одно на «Книгу» и на отсеки языков (десктоп — stamina/word_card.py). */
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { t } from "../i18n";
import { PROGRESS_EVENT } from "../mobileModule/moduleBridge";
import { getTrStore } from "../speedread/trCache";
import { normalizeWord } from "./lemma";
import { findWord, markWord, STUDY_LANGS, type Found, type Mark } from "./wordApi";

const EDGE = 8;

/** Под точкой, не вместилось — над ней; всегда целиком на экране. */
export function placeCard(x: number, y: number, w: number, h: number, sw: number, sh: number): { left: number; top: number } {
  const below = y + 12;
  const top = below + h + EDGE <= sh ? below : y - h - 12;
  return { left: Math.max(EDGE, Math.min(x, sw - w - EDGE)), top: Math.max(EDGE, Math.min(top, sh - h - EDGE)) };
}

export function useWordTr(word: string, lang: string): string {
  const [tr, setTr] = useState("…");
  useEffect(() => {
    setTr("…");
    const store = getTrStore(lang);
    store.request(word, 0, "bookword");
    let tries = 0;
    const look = () => {
      const hit = store.cached(word) || store.get(word);
      if (hit) setTr(hit);
      else if (++tries > 50) setTr(t("перевод недоступен"));
      else timer = window.setTimeout(look, 150);
    };
    let timer = window.setTimeout(look, 0);
    return () => window.clearTimeout(timer);
  }, [word, lang]);
  return tr;
}

function SortRow({ word, lang }: { word: string; lang: string }) {
  const [found, setFound] = useState<Found | null | undefined>(undefined);
  const [mark, setMark] = useState<Mark>("");
  const [error, setError] = useState("");
  useEffect(() => {
    const ac = new AbortController();
    setFound(undefined);
    setError("");
    findWord(word, lang, ac.signal).then((w) => { setFound(w); setMark(w?.mark ?? ""); })
      .catch(() => { if (!ac.signal.aborted) setError(t("ach_error")); });
    return () => ac.abort();
  }, [word, lang]);
  const sort = async (next: Mark) => {
    if (!found) return;
    const want = next === mark ? "" : next;                      // повторное нажатие возвращает в основной список
    const code = await markWord(found, lang, want).catch(() => 0);
    if (code !== 200) { setError(t(code === 401 ? "Войдите в экипаж, чтобы сохранять отметки." : "ach_error")); return; }
    setError("");
    setMark(want);
    window.dispatchEvent(new Event(PROGRESS_EVENT));
  };
  return (
    <div className="word-sort" data-testid="word-sort">
      {found && normalizeWord(found.word) !== normalizeWord(word) ? <small>{t("Начальная форма: {0}").replace("{0}", () => found.word)}</small> : null}
      {found === null ? <small>{t("Этого слова нет в словаре языка — отметить его нельзя.")}</small> : null}
      {error ? <small role="alert">{error}</small> : null}
      <div>
        <button type="button" className={`hud-btn ok ${mark === "known" ? "on" : ""}`} aria-pressed={mark === "known"} disabled={!found} onClick={() => void sort("known")}>{t("✓ ЗНАЮ")}</button>
        <button type="button" className={`hud-btn amber ${mark === "unknown" ? "on" : ""}`} aria-pressed={mark === "unknown"} disabled={!found} onClick={() => void sort("unknown")}>{t("✕ НЕ ЗНАЮ")}</button>
      </div>
    </div>
  );
}

export default function WordPopup({ word, lang, x, y, onClose, children }: {
  word: string; lang: string; x: number; y: number; onClose: () => void; children?: ReactNode;
}) {
  const box = useRef<HTMLDivElement>(null);
  const [at, setAt] = useState({ left: x, top: y });
  const tr = useWordTr(word, lang);
  const close = useRef(onClose);
  close.current = onClose;
  useLayoutEffect(() => {
    const el = box.current!;
    const put = () => setAt(placeCard(x, y, el.offsetWidth, el.offsetHeight, window.innerWidth, window.innerHeight));
    put();
    const watch = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(put);      // перевод пришёл — окошко выросло
    watch?.observe(el);
    window.addEventListener("resize", put);
    return () => { watch?.disconnect(); window.removeEventListener("resize", put); };
  }, [x, y, word]);
  useEffect(() => {
    const away = (e: Event) => { if (!box.current?.contains(e.target as Node)) close.current(); };
    const key = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.preventDefault();
      e.stopImmediatePropagation();
      close.current();
    };
    document.addEventListener("pointerdown", away, true);
    document.addEventListener("wheel", away, true);
    document.addEventListener("keydown", key, true);
    return () => {
      document.removeEventListener("pointerdown", away, true);
      document.removeEventListener("wheel", away, true);
      document.removeEventListener("keydown", key, true);
    };
  }, []);
  /* Вне страницы: у экранов есть transform, и position: fixed внутри них отсчитывается не от окна (см. Overlay). */
  return createPortal(
    <div ref={box} className="sr-book-word" role="dialog" aria-label={word} data-own-rmb style={at}>
      <strong>{word}</strong>
      <p>{tr}</p>
      {children}
      {STUDY_LANGS.includes(lang) ? <SortRow word={word} lang={lang} /> : null}
    </div>,
    document.fullscreenElement ?? document.body,
  );
}
