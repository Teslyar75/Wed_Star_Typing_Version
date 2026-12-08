/** Стандарт клавиатурной навигации по сеткам карточек/плиток (порт desktop d3c0d46 / df8ff22 / 41a728e).
 *  ←/→/↑/↓ — перемещение по плиткам, PgUp/PgDn — страницы/блоки, Enter — открыть выбранное.
 */
import { useEffect, useRef, useState } from "react";

function isEditable(el: EventTarget | null): boolean {
  if (!(el instanceof HTMLElement)) return false;
  return ["INPUT", "TEXTAREA", "SELECT"].includes(el.tagName) || el.isContentEditable;
}

type Options = {
  count: number;
  cols?: number;
  enabled?: boolean;
  onActivate?: (index: number) => void;
  onPrevPage?: () => void;
  onNextPage?: () => void;
};

export function useGridNav({
  count,
  cols = 1,
  enabled = true,
  onActivate,
  onPrevPage,
  onNextPage,
}: Options) {
  const [index, setIndex] = useState(0);
  const idxRef = useRef(0);
  idxRef.current = index;

  useEffect(() => {
    if (count <= 0) {
      setIndex(0);
    } else if (idxRef.current >= count) {
      setIndex(0);
    }
  }, [count]);

  useEffect(() => {
    if (!enabled || count <= 0) return;
    const stepRow = Math.max(1, Math.round(cols));
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (isEditable(e.target)) return;
      if (e.key === "ArrowRight") {
        e.preventDefault();
        setIndex((i) => Math.min(count - 1, i + 1));
      } else if (e.key === "ArrowLeft") {
        e.preventDefault();
        setIndex((i) => Math.max(0, i - 1));
      } else if (e.key === "ArrowDown") {
        e.preventDefault();
        setIndex((i) => Math.min(count - 1, i + stepRow));
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        setIndex((i) => Math.max(0, i - stepRow));
      } else if (e.key === "PageDown" && onNextPage) {
        e.preventDefault();
        onNextPage();
      } else if (e.key === "PageUp" && onPrevPage) {
        e.preventDefault();
        onPrevPage();
      } else if (e.key === "Enter" && onActivate) {
        // Если фокус уже на другой кнопке шапки/фильтра — не мешаем нативному клику.
        const tgt = e.target as HTMLElement | null;
        if (tgt && tgt.tagName === "BUTTON" && !tgt.closest("[data-grid-nav]")) return;
        e.preventDefault();
        onActivate(idxRef.current);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [cols, count, enabled, onActivate, onNextPage, onPrevPage]);

  return { index, setIndex };
}
