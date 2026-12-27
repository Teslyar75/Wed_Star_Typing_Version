/** «Путь» A1–C2 — backend/app/api_path.py. */
export type PathStatus = "not_started" | "in_progress" | "mastered" | "needs_review";
export type PathInfo = { status: PathStatus; pct: number; done: number; total: number };
export type PathKind = "words" | "frequency" | "grammar" | "verbs" | "phrasal" | "formation";
export type PathTitle = {
  id: string;
  index: number;
  topic: { ru: string };
  part: number;
  style: "part" | "num";
};
export type PathLessonRow = PathTitle & { counts: [PathKind, number][]; info: PathInfo };
export type PathLevel = {
  code: string;
  level: string;
  levels: string[];
  unlocked: boolean;
  hint?: { ru: string };
  info: PathInfo;
  next: number;
  lessons: PathLessonRow[];
};
export type PathItem = {
  key: string;
  kind: "word" | "grammar" | "verb" | "phrasal" | "formation";
  label: string;
  num?: string;
  ipa?: string;
  ru?: string;
  detail?: string;
  affix?: string;
  tag?: string;
  level?: string;
  irregular?: boolean;
  info: PathInfo;
};
export type PathBlock = { kind: PathKind; info: PathInfo; items: PathItem[]; next: number };
export type PathLesson = PathTitle & {
  level: string;
  total: number;
  info: PathInfo;
  next: number;
  blocks: PathBlock[];
};
export type PathStep = {
  en: string;
  ru: string;
  tense?: string;
  tense_ru?: string;
  form?: string;
  forms?: [string, string][];
  info: PathInfo;
};
export type PathCard = PathItem & {
  say: string;
  steps: PathStep[];
  theory: { h: string; p: string; formula: string }[];
  forms?: string[];
};
export type PathResult = { key: string; step?: number; score?: number; mark?: "known" | "review" };

export class PathError extends Error {
  constructor(readonly status: number) {
    super(String(status));
  }
}

async function call<T>(url: string, init?: RequestInit): Promise<T> {
  const r = await fetch(url, { credentials: "include", ...init });
  if (!r.ok) throw new PathError(r.status);
  return (await r.json()) as T;
}

/** Место пилота в «Пути»: уровень и урок. */
export type PathPlace = { level: string; n: number };
export const placeKey = (code: string) => `st_path:${code}`;

export function readPlace(code: string): PathPlace {
  try {
    const v = JSON.parse(localStorage.getItem(placeKey(code)) || "null") as PathPlace | null;
    if (v && typeof v.level === "string" && Number.isInteger(v.n) && v.n > 0) return v;
  } catch {
    /* битое значение или приватный режим */
  }
  return { level: "", n: 0 };
}

const base = (code: string) => `/api/languages/${code}/path`;

export const fetchLevel = (code: string, level: string, signal?: AbortSignal) =>
  call<PathLevel>(`${base(code)}?level=${encodeURIComponent(level)}`, { signal });

export const fetchLesson = (code: string, level: string, n: number, signal?: AbortSignal) =>
  call<PathLesson>(`${base(code)}/${level}/${n}`, { signal });

export const fetchCard = (code: string, level: string, n: number, key: string, signal?: AbortSignal) =>
  call<PathCard>(`${base(code)}/${level}/${n}/card?key=${encodeURIComponent(key)}`, { signal });

export const postResult = (code: string, level: string, n: number, body: PathResult) =>
  call<PathCard>(`${base(code)}/${level}/${n}/result`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
