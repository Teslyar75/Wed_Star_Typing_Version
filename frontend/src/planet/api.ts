/** «Оживи планету»: запросы к ядру. Ответы сверяет сервер; верный ответ приходит только вместе с решением. */
import { getLang } from "../i18n";
import { aiAccess } from "../library/bookTrim";
import texts from "./texts.json";

export type PartRow = { id: string; name: string };
export type Theme = {
  id: string; name: string; heading: string; title: string; text: string; signal: string; planet: string;
  best: Record<string, number>; due: string; test_open: boolean; open: boolean; parts: string[]; passed: boolean; closed: boolean; speakers: Record<string, string>;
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
  lang: string; langs: string[]; frame: number; energy: number; prologue: string; intro: { art: "frame" | "planet" | "surface"; n: number; text: string }[]; themes: Theme[]; passed: number; total: number; frames: Frame[];
  cast: Record<string, { name: string; about: string }>; names: Record<string, string>; parts: PartRow[]; pass: number; ai: boolean; paper: Paper | null; land: Land;
};
export type Word = { thing: string; word: string; name: string; known: boolean; said: number };
export type SectorRow = { id: string; name: string; stars: number; points: number; open: boolean; paid: boolean; words: Word[] };
export type Scene = {
  world: "desert" | "towers" | "ocean" | "jungle"; book: string; mist: number; robot: string;
  entity: { vitality: number; growth: number; chapters?: number }; counts: Record<string, number>;
};
export type Cell = [number, number];
export type Job = { thing: string; level: number; place: number; from: Cell; stop: Cell; back: boolean };
export type Land = {
  name: string; sectors: SectorRow[]; score: number; to_next: number; scene: Scene; sky: string[]; ground: Cell[]; home: Cell; lake: Cell; sector: SectorView | null;
};
export type SectorView = {
  id: string; lang: string; n: number; size: number; points: number; percent: number; built: boolean; told: number; reports: number; over: boolean; level: number; plan: number;
  jobs: Job[]; task: string; hint: string; target: { place: number; sky: boolean } | null; appeal: boolean;
};
export type SectorResult = { percent: number; stars: number; points: number; lesson: string; next: string };
export type SectorStep = { verdict: Verdict & { level: number; word: boolean; lesson: string }; sector: SectorView; result?: SectorResult; energy: number };
export type SectorRuling = Partial<SectorStep> & { answered: boolean; accept?: boolean; comment?: string };
export type Mark = { points: boolean[]; words: number; minimum: number; language: number; comment: string };
export type Verdict = { ok: boolean; got: number; said: string; quality: number; wrong: string; phrase: string; mark?: Mark };
export type Result = { percent: number; stars: number; fuel: boolean; passed: boolean; closed: boolean; due: string; level: boolean };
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
  place: (body: { lang?: string; frame?: number; name?: string }) => call<{ name: string }>("/place", body, "PUT"),
  start: (theme: string, part: string, lang: string) => call<{ paper: Paper }>("/start", { theme, part, lang }),
  answer: (i: number, body: { text?: string; heard?: string[] }) => call<Step>("/answer", { i, ...body }),
  hint: (i: number) => call<{ paper: Paper }>("/hint", { i }),
  tell: (i: number, text: string) => call<Step>("/tell", { i, text }, "POST", true),
  appeal: (i: number) => call<Ruling>("/appeal", { i }, "POST", true),
  fly: (id: string, lang: string) => call<{ sector: SectorView }>("/sector", { id, lang }),
  order: (n: number, body: { text?: string; heard?: string[] }) => call<SectorStep>("/sector/answer", { n, ...body }),
  sectorDo: (n: number, what: "hint" | "harder" | "easier" | "later" | "stop") => call<{ sector: SectorView }>("/sector/do", { n, do: what }),
  sectorAppeal: (n: number) => call<SectorRuling>("/sector/appeal", { n }, "POST", true),
};

/** Вкладки игры, порядок — как PLANET_TABS в stamina/nav.py. */
export const PLANET_TABS = ["planet", "ship", "hangar", "lab"] as const;
export type PlanetTab = (typeof PLANET_TABS)[number];
