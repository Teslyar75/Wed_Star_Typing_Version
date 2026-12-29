/**
 * «Открыть место»: лента «Опытного пилота» просит раздел показать страницу, урок или тренажёр.
 * Просьба ждёт, пока раздел загрузится, и выполняется один раз. Раздел может передать её дальше
 * вложенной странице: openPlace("path", ["B1"]).
 */
import { useEffect } from "react";
import { create } from "zustand";

type Ask = { to: string; path: string[]; n: number };

const useAsk = create<{ ask: Ask | null }>(() => ({ ask: null }));
let count = 0;

export function openPlace(to: string, path: string[]): void {
  useAsk.setState({ ask: { to, path, n: ++count } });
}

/** Новый переход отменяет прежнюю невыполненную просьбу. */
export function clearPlace(): void {
  useAsk.setState({ ask: null });
}

/** ready — раздел уже знает свой список (уроки, уровни) и может выполнить просьбу. */
export function usePlace(to: string, open: (path: string[]) => void, ready = true): void {
  const ask = useAsk((s) => s.ask);
  useEffect(() => {
    if (!ready || ask?.to !== to || useAsk.getState().ask !== ask) return;
    clearPlace();
    open(ask.path);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- open берём из рендера, где пришла просьба
  }, [ask, to, ready]);
}
