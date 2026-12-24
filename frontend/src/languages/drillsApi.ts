/** «Тренажёры» языка — backend/app/api_drills.py. */
import { PathError } from "./pathApi";

export type DrillName = "dictation" | "gender" | "sounds" | "meaning" | "shadow";
/** Ответ выбирают; ошибка возвращает задание в конец захода. */
export const CHOICE: DrillName[] = ["gender", "sounds", "meaning"];
export type DrillStats = { total: number; known: number; again: number; started: number };
export type DrillsHome = {
  level: string;
  levels: string[];
  lesson: number;
  unlocked: boolean;
  hint?: { ru: string };
  drills: { name: DrillName; stats: DrillStats }[];
};
export type DrillRule = { end: string; gender: string; article: string };
export type DrillCard = {
  id: string;
  ru?: string;
  /** диктант */
  text?: string;
  gaps?: [number, number][];
  /** род */
  word?: string;
  example?: { en: string; ru: string };
  hint?: DrillRule | null;
  /** звуки и смысл фразы: два варианта; у звуков ещё переводы и название контраста */
  options?: string[];
  means?: string[];
  title?: string;
};
export type DrillSession = { cards: DrillCard[]; options: [string, string][]; letters: string };
export type DrillMark = [string, "ok" | "wrong" | "miss" | "extra" | "given"];
export type DrillResult = {
  ok: boolean;
  score?: number;
  marks?: DrillMark[];
  words?: string[];
  missed?: string[];
  option?: string;
  gender?: "m" | "f" | "n";
  full?: string;
  hint?: DrillRule | null;
  exception?: boolean;
  el?: boolean;
  /** звуки и смысл: номер верного варианта, правило и фраза-двойник */
  right?: number;
  why?: string;
  mate?: { text: string; ru: string };
  heard?: string;
};
export type DrillAnswer = {
  level: string;
  id: string;
  mode?: "full" | "gaps";
  text?: string;
  words?: string[];
  option?: string;
  said?: string[];
};

async function call<T>(url: string, init?: RequestInit): Promise<T> {
  const r = await fetch(url, { credentials: "include", ...init });
  if (!r.ok) throw new PathError(r.status);
  return (await r.json()) as T;
}

const base = (code: string) => `/api/languages/${code}/drills`;
const query = (level: string, lesson: number) => `?level=${encodeURIComponent(level)}&lesson=${lesson}`;

export const fetchDrills = (code: string, level: string, lesson: number, signal?: AbortSignal) =>
  call<DrillsHome>(base(code) + query(level, lesson), { signal });

export const fetchSession = (code: string, name: DrillName, level: string, lesson: number) =>
  call<DrillSession>(`${base(code)}/${name}${query(level, lesson)}`);

export const postAnswer = (code: string, name: DrillName, body: DrillAnswer) =>
  call<DrillResult>(`${base(code)}/${name}/answer`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
