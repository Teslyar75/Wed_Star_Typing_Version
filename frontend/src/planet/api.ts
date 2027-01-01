/** «Оживи планету»: запросы к ядру. Ответы сверяет сервер; верный ответ приходит только вместе с решением. */
import { getLang } from "../i18n";
import { aiAccess } from "../library/bookTrim";
import texts from "./texts.json";

export type PartRow = { id: string; name: string };
export type Theme = {
  id: string; name: string; heading: string; title: string; text: string; signal: string; planet: string;
  best: Record<string, number>; due: string; test_open: boolean; passed: boolean; closed: boolean; speakers: Record<string, string>;
};
export type Frame = { theme: string; text: string; page: number; box: [number, number, number, number] };
export type Task = {
  kind: "say" | "spell" | "digits" | "choice" | "open"; prompt: string; line: string; hidden: boolean; text: string; card: boolean;
  thing: string; lesson: number; worth: number; options?: string[]; labels?: string[]; minimum?: number;
};
export type Paper = {
  theme: string; part: string; lang: string; i: number; size: number; points: number; full: number; percent: number; appeal: boolean; hint: string; task: Task | null;
};
export type Home = {
  lang: string; langs: string[]; frame: number; energy: number; prologue: string; themes: Theme[]; passed: number; total: number; frames: Frame[];
  cast: Record<string, { name: string; about: string }>; names: Record<string, string>; parts: PartRow[]; pass: number; ai: boolean; paper: Paper | null;
};
export type Mark = { points: boolean[]; words: number; minimum: number; language: number; comment: string };
export type Verdict = { ok: boolean; got: number; said: string; quality: number; wrong: string; phrase: string; mark?: Mark };
export type Result = { percent: number; stars: number; fuel: boolean; passed: boolean; closed: boolean; due: string };
export type Step = { verdict: Verdict; paper: Paper | null; result?: Result; energy: number };
export type Ruling = Partial<Step> & { answered: boolean; accept?: boolean; comment?: string };

/** Текст игры на языке интерфейса, с подстановками {0}, {1}… */
export function pt(key: keyof (typeof texts)["ru"], ...args: (string | number)[]): string {
  const dict = (texts as Record<string, Record<string, string>>)[getLang()] ?? texts.en;
  return (dict[key] ?? texts.ru[key]).replace(/\{(\d)\}/g, (all, i) => String(args[Number(i)] ?? all));
}

export class PlanetError extends Error {
  constructor(readonly status: number) {
    super(`http_${status}`);
  }
}

async function call<T>(path: string, body?: unknown, method = body === undefined ? "GET" : "POST", ai = false): Promise<T> {
  const r = await fetch(`/api/planet${path}`, {
    method,
    credentials: "include",
    headers: { ...(body === undefined ? {} : { "Content-Type": "application/json" }), ...(ai ? (await aiAccess()).headers : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (!r.ok) throw new PlanetError(r.status);
  return (await r.json()) as T;
}

export const planetApi = {
  home: (lang = "") => call<Home>(lang ? `?lang=${lang}` : "", undefined, "GET", true),
  place: (body: { lang?: string; frame?: number }) => call("/place", body, "PUT"),
  start: (theme: string, part: string, lang: string) => call<{ paper: Paper }>("/start", { theme, part, lang }),
  answer: (i: number, body: { text?: string; heard?: string[] }) => call<Step>("/answer", { i, ...body }),
  hint: (i: number) => call<{ paper: Paper }>("/hint", { i }),
  tell: (i: number, text: string) => call<Step>("/tell", { i, text }, "POST", true),
  appeal: (i: number) => call<Ruling>("/appeal", { i }, "POST", true),
};
