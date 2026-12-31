/** Удержание слова в отсеке языка: перевод и «Знаю / Не знаю», как в «Мобильном модуле». Правая кнопка — пометка для Ориона. */
import { useEffect, useRef, useState, type HTMLAttributes, type MouseEvent, type PointerEvent, type ReactNode } from "react";
import { speakUtterance } from "../english/speak";
import { t } from "../i18n";
import WordPopup from "./WordPopup";

const HOLD_MS = 420;
const SLIP = 10;
const SKIP = "button, a, input, textarea, select, label, summary, [role=button], [role=tab], [contenteditable=true]";
const WORD = /[A-Za-zÀ-ɏ]+(?:['’-][A-Za-zÀ-ɏ]+)*/g;

/** Слово подписи, внутри которого стоит символ. */
export function wordIn(text: string, at: number): string {
  for (const m of text.matchAll(WORD)) if (m.index <= at && at < m.index + m[0].length) return m[0];
  return "";
}

function wordAtPoint(x: number, y: number): string {
  const doc = document as Document & { caretPositionFromPoint?: (x: number, y: number) => { offsetNode: Node; offset: number } | null };
  const p = doc.caretPositionFromPoint?.(x, y);
  const r = p ? null : doc.caretRangeFromPoint?.(x, y);
  const node = p?.offsetNode ?? r?.startContainer;
  if (!node || node.nodeType !== Node.TEXT_NODE) return "";
  const text = node.textContent ?? "";
  const at = p?.offset ?? r?.startOffset ?? 0;
  // Каретка стоит между буквами и цепляется за край строки: берём слово, на буквы которого пришлась точка.
  for (const i of [at, at - 1]) {
    if (i < 0 || i >= text.length) continue;
    const range = document.createRange();
    range.setStart(node, i);
    range.setEnd(node, i + 1);
    const hit = [...range.getClientRects()].some((b) => x >= b.left - 1 && x <= b.right + 1 && y >= b.top && y <= b.bottom);
    if (hit) return wordIn(text, i);
  }
  return "";
}

export function useWordHold(lang: string | null): { on: HTMLAttributes<HTMLElement>; card: ReactNode } {
  const [open, setOpen] = useState<{ word: string; x: number; y: number } | null>(null);
  const timer = useRef(0);
  const from = useRef({ x: 0, y: 0 });
  const held = useRef(false);
  const stop = () => window.clearTimeout(timer.current);
  useEffect(() => stop, []);
  useEffect(() => setOpen(null), [lang]);

  const on: HTMLAttributes<HTMLElement> = {
    onPointerDown: (e: PointerEvent) => {
      stop();
      held.current = false;
      if (!lang || e.button !== 0 || (e.target as Element).closest(SKIP) || !e.currentTarget.contains(e.target as Node)) return;
      const { clientX: x, clientY: y } = e;
      from.current = { x, y };
      timer.current = window.setTimeout(() => {
        const word = wordAtPoint(x, y);
        if (!word) return;
        held.current = true;
        setOpen({ word, x, y });
      }, HOLD_MS);
    },
    onPointerMove: (e: PointerEvent) => {
      if (Math.abs(e.clientX - from.current.x) > SLIP || Math.abs(e.clientY - from.current.y) > SLIP) stop();
    },
    onPointerUp: stop,
    onPointerCancel: stop,
    // Отпустили после удержания — это не щелчок по карточке под пальцем.
    onClickCapture: (e: MouseEvent) => {
      if (!held.current) return;
      held.current = false;
      if (!e.currentTarget.contains(e.target as Node)) return;      // кнопка самой карточки: она вне страницы
      e.preventDefault();
      e.stopPropagation();
    },
  };
  const card = open && lang ? (
    <WordPopup word={open.word} lang={lang} x={open.x} y={open.y} onClose={() => setOpen(null)}>
      <button type="button" className="hud-btn" onClick={() => void speakUtterance({ text: open.word, lang })}>{t("♪ ПРОИЗНЕСТИ")}</button>
    </WordPopup>
  ) : null;
  return { on, card };
}
