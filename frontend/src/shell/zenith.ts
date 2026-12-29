/**
 * Общий зенит (Ctrl+O) + двойной Esc (600 мс) + рабочее окно «Опытного пилота».
 * Порт stamina/zen_mode.py с адаптацией под веб.
 */
import { create } from "zustand";
import { xt } from "./xpI18n";

export const ESC_WINDOW_MS = 600;

export class EscDouble {
  private at = 0;
  readonly windowMs: number;

  constructor(windowMs = ESC_WINDOW_MS) {
    this.windowMs = windowMs;
  }

  reset(): void {
    this.at = 0;
  }

  pending(now = Date.now()): boolean {
    return this.at > 0 && now - this.at <= this.windowMs;
  }

  tap(now = Date.now()): boolean {
    if (this.at > 0 && now - this.at <= this.windowMs) {
      this.at = 0;
      return true;
    }
    this.at = now;
    return false;
  }
}

export const sharedEsc = new EscDouble();

/** Физическая клавиша O + Ctrl (работает на любой раскладке RU/EN/UK/DE). */
export function isZenithHotkey(e: KeyboardEvent): boolean {
  if (!(e.ctrlKey || e.metaKey) || e.altKey || e.shiftKey) return false;
  return e.code === "KeyO" || e.key.toLowerCase() === "o" || e.key.toLowerCase() === "щ";
}

type ZenithState = {
  /** Общий зенит: скрыть хром, развернуть рабочую сцену на весь экран. */
  zenith: boolean;
  /** В режиме «Опытный пилот»: открыто ли рабочее окно (false = чистый космос + чёрточки). */
  xpWorkOpen: boolean;
  /** Подсказка после первого нажатия Esc. */
  escHint: string;
  toggleZenith: () => void;
  enterZenith: () => void;
  exitZenith: () => void;
  openXpWork: () => void;
  closeXpWork: () => void;
  clearEscHint: () => void;
  /**
   * Обработка Esc в зените или открытом окне Опытного пилота.
   * Возвращает true, если Esc закрыл зенит/окно.
   */
  tapEscape: (isExperienced: boolean, now?: number) => "closed_zenith" | "closed_work" | "armed" | "noop";
};

let hintTimer: ReturnType<typeof setTimeout> | null = null;

function scheduleHintClear(clear: () => void) {
  if (hintTimer) clearTimeout(hintTimer);
  hintTimer = setTimeout(() => {
    hintTimer = null;
    clear();
  }, ESC_WINDOW_MS + 150);
}

export const useZenith = create<ZenithState>((set, get) => ({
  zenith: false,
  xpWorkOpen: false,
  escHint: "",
  toggleZenith: () => {
    sharedEsc.reset();
    set((s) => ({ zenith: !s.zenith, escHint: "" }));
  },
  enterZenith: () => {
    sharedEsc.reset();
    set({ zenith: true, escHint: "" });
  },
  exitZenith: () => {
    sharedEsc.reset();
    set({ zenith: false, escHint: "" });
  },
  openXpWork: () => {
    sharedEsc.reset();
    set({ xpWorkOpen: true, escHint: "" });
  },
  closeXpWork: () => {
    sharedEsc.reset();
    set({ xpWorkOpen: false, zenith: false, escHint: "" });
  },
  clearEscHint: () => set({ escHint: "" }),
  tapEscape: (isExperienced, now = Date.now()) => {
    const { zenith, xpWorkOpen } = get();
    if (!zenith && !(isExperienced && xpWorkOpen)) {
      sharedEsc.reset();
      return "noop";
    }
    if (sharedEsc.tap(now)) {
      if (hintTimer) {
        clearTimeout(hintTimer);
        hintTimer = null;
      }
      if (zenith) {
        set({ zenith: false, escHint: "" });
        return "closed_zenith";
      }
      set({ xpWorkOpen: false, escHint: "" });
      return "closed_work";
    }
    set({ escHint: xt(zenith ? "esc_zenith" : "esc_work") });
    scheduleHintClear(() => get().clearEscHint());
    return "armed";
  },
}));
