/** Настройки тренировки портала: значения, готовые программы, пояснения.
 *  Список и тексты — zenOptions.json, его выгружает десктоп (python -m stamina.zen_options). */
import type { ColorBook } from "./zenColors";
import type { ZenFail, ZenOpts } from "./zenEngine";

export type OptKey = keyof ZenOpts;
export type Row = [key: OptKey, title: string, about: string, choices: [value: string | number | boolean, label: string][]];
export type Book = {
  groups: [title: string, rows: Row[]][];
  programs: [id: string, title: string, about: string, opts: Partial<ZenOpts>][];
  defaults: ZenOpts;
  keep: OptKey[];
  fails: Record<Exclude<ZenFail, "">, string>;
  texts: Record<string, Record<string, string>>;
  colors: ColorBook;
};

export const DEFAULTS: ZenOpts = {
  stop: "off", confidence: "off", difficulty: "normal", min_acc: 0,
  keymap: "off", blind: false, typos: "expected", opp_shift: false,
  pace: "off", min_wpm: 0, live: "off",
  sound: "off", caret: "underline", hard: true, save: true,
};
const CHOICES: Record<OptKey, readonly (string | number | boolean)[]> = {
  stop: ["off", "letter", "word"], confidence: ["off", "on", "max"], difficulty: ["normal", "expert", "master"], min_acc: [0, 90, 95, 98],
  keymap: ["off", "next", "react"], blind: [false, true], typos: ["expected", "typed"], opp_shift: [false, true],
  pace: ["off", "average", "plus", "best", "last"], min_wpm: [0, 20, 30, 40, 60], live: ["off", "wpm", "acc", "both"],
  sound: ["off", "errors", "all"], caret: ["underline", "line", "block"], hard: [false, true], save: [false, true],
};
export const optionChoices = CHOICES;

let book: Promise<Book> | null = null;
/** Тексты нужны только в портале — грузим при входе в него. */
export function loadBook(): Promise<Book> {
  return (book ??= import("./zenOptions.json").then((m) => m.default as unknown as Book));
}

export function tr(b: Book | null, s: string, lang: string): string {
  const l = lang.slice(0, 2);
  return l === "ru" ? s : b?.texts[l]?.[s] ?? s;
}

export function normalize(raw: Record<string, unknown> | undefined | null): ZenOpts {
  const out = { ...DEFAULTS } as Record<OptKey, unknown>;
  for (const k of Object.keys(DEFAULTS) as OptKey[]) {
    if (raw && CHOICES[k].includes(raw[k] as string)) out[k] = raw[k];
  }
  if (out.confidence !== "off") out.stop = "off"; // стирать нельзя — и ждать исправления нельзя
  return out as ZenOpts;
}

/** «Стоп на ошибке» и «без возврата» исключают друг друга. */
export function change(o: ZenOpts, key: OptKey, value: unknown): ZenOpts {
  return normalize({ ...o, ...(key === "stop" && value !== "off" ? { confidence: "off" } : {}), [key]: value });
}

export function withProgram(b: Book, o: ZenOpts, id: string): ZenOpts {
  const mine = Object.fromEntries(b.keep.map((k) => [k, o[k]]));
  return normalize({ ...DEFAULTS, ...mine, ...b.programs.find((p) => p[0] === id)?.[3] });
}

/** Включённая программа; пусто — свой набор. */
export function programOf(b: Book, o: ZenOpts): string {
  const same = (x: ZenOpts) => (Object.keys(DEFAULTS) as OptKey[]).every((k) => x[k] === o[k]);
  return b.programs.find((p) => same(withProgram(b, o, p[0])))?.[0] ?? "";
}

const LEFT = new Set(["Backquote", "Digit1", "Digit2", "Digit3", "Digit4", "Digit5", "KeyQ", "KeyW", "KeyE", "KeyR", "KeyT",
  "KeyA", "KeyS", "KeyD", "KeyF", "KeyG", "KeyZ", "KeyX", "KeyC", "KeyV"]);
/** Shift нажат той же рукой, что и буква. B, Y и 6 печатают обеими — их не проверяем. */
export function wrongShift(code: string, shift: string): boolean {
  if (!shift || code === "KeyB" || code === "KeyY" || code === "Digit6" || code === "Space") return false;
  return shift === (LEFT.has(code) ? "ShiftLeft" : "ShiftRight");
}
