/** Задания ученика и кабинет учителя — backend/app/teacher_cabinet.py, api_english.py (practice). */
import { ApiError, api } from "../account/api";
import { getLang } from "../i18n";
import { tt } from "./texts";

export type State = "new" | "progress" | "overdue" | "returned" | "done" | "accepted";
export type Lang = "en" | "de" | "es" | "fr" | "it";
export type Item = {
  key: string; type: string; word_id?: number | null; source_id?: string; label: string; detail?: string;
  good: number; attempts: number; misses: number; checked: number; done: boolean;
  /** Только в срезе: `done` там — «ответил», `passed` — «верно». */
  passed?: boolean; last_score?: number;
};
export type Kind = "homework" | "check";
export type Task = {
  /** Срез: один ответ на пункт, `result` — итог в процентах. */
  kind?: Kind; result?: number | null;
  id: number; title: string; note: string; goal: number; lang: Lang; deadline: string; role: "own" | "created" | "assigned";
  state: State; late: boolean; done_at: string; received_at: string; review_note: string; teacher: string; group: string;
  device: boolean; items: Item[]; done_items: number; total_items: number; complete: boolean;
};
export type Example = { en: string; ru: string };
export type Drill = { id: string; type: string; q: string; options: string[] };
export type Exercise = {
  key: string; lang: Lang; kind: "word" | "sentence" | "verb" | "lesson" | "say"; label: string; translation: string;
  ipa?: string; sentences?: Example[]; v2?: string; v3?: string; drills?: Drill[]; word?: string;
  /** Срез: ответов сервер не прислал, подсказки и ответа вслух нет. */
  exam?: boolean;
};
export type Part = { id: string; ok: boolean; answer: string; why: string };
export type Attempt = {
  counted: boolean; score: number; parts: Part[]; good: number; goal: number; done: boolean; complete: boolean;
};
export type Cell = {
  task_id: number; title: string; state: State; late: boolean; pct: number; deadline: string; done_at: string;
  received_at: string; device: boolean; done_items: number; total_items: number; attempts: number;
  kind?: Kind; result?: number | null;
};
export type Signal = {
  kind: "overdue" | "soon" | "stuck" | "idle" | "review"; student: { id: number; name: string };
  task: { id: number; title: string; deadline: string }; item: string; attempts: number;
};
export type Column = { batch: string; title: string; note: string; lang: Lang; deadline: string; total_items: number; kind?: Kind };
export type Table = {
  id: number; name: string; join_code: string; columns: Column[];
  students: { id: number; name: string; cells: Record<string, Cell>; personal: Cell[] }[];
};
export type Group = { id: number; name: string; join_code: string; student_count: number };
export type Pick = { type: string; word_id: number | null; source_id: string; label: string; translation: string };
export type Report = {
  student: { id: number; name: string; groups: string[] };
  tasks: (Cell & { review_note: string; group: string })[];
  weeks: { week: string; items: number; good: number; seconds: number; checked: number }[];
  hard: { key: string; lang: Lang; label: string; detail: string; attempts: number; misses: number }[];
  topics: { lang: Lang; lesson_id: string; title: string; answers: number; misses: number }[];
  totals: { items: number; good: number; seconds: number; checked: number };
  shares_activity: boolean;
  outside: { section: string; lang: string; items: number; good: number; seconds: number }[];
};
export type Detail = Task & {
  student: { id: number; name: string };
  events: { kind: string; detail: string; at: string; received_at: string }[];
};
export type Digest = { mode: "off" | "daily" | "weekly"; mail: boolean; email: boolean };

export const T = "/api/teacher/";
export const P = "/api/english/practice/";
export const LANGS: Lang[] = ["en", "de", "es", "fr", "it"];
export const SPEECH: Record<Lang, string> = { en: "en-US", de: "de-DE", es: "es-ES", fr: "fr-FR", it: "it-IT" };
export { api };

/** Открыть вкладку бортжурнала из любого места (App слушает). */
export const OPEN_LOG = "st-open-log";
export const openLog = (page: "tasks" | "teach" | "acc") => window.dispatchEvent(new CustomEvent(OPEN_LOG, { detail: page }));

export function why(e: unknown): string {
  const key = `e_${e instanceof ApiError ? e.code : "net"}`;
  const s = tt(key);
  return s === key ? tt("e_net") : s;
}

const local = (value: string, opt: Intl.DateTimeFormatOptions) => {
  // «2026-05-01» — это день, а не полночь по Гринвичу: иначе западнее Лондона он уехал бы на вчера.
  const d = new Date(value.length === 10 ? `${value}T12:00:00` : value);
  return Number.isNaN(d.getTime()) ? value : d.toLocaleString(getLang(), opt);
};
export const day = (v: string) => local(v, { day: "numeric", month: "short" });
export const moment = (v: string) => local(v, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
export const minutes = (sec: number) => tt("minutes", Math.round(sec / 60));
export function langName(code: string): string {
  try {
    const s = new Intl.DisplayNames([getLang()], { type: "language" }).of(code) ?? code;
    return s.charAt(0).toUpperCase() + s.slice(1);
  } catch {
    return code.toUpperCase();
  }
}
/** Местный день, а не день по Гринвичу. */
export function today(shift = 0): string {
  const d = new Date();
  d.setDate(d.getDate() + shift);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}
