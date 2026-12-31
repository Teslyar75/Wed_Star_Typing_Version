/** Карточка слова: поиск в словаре языка и отметка «Знаю / Не знаю» — тот же раздел, что в «Наборах» и мобильном модуле. */
import { lemmaCandidates } from "./lemma";

export const STUDY_LANGS = ["en", "de", "fr", "es", "it"];
export type Mark = "" | "known" | "unknown";
export type Found = { id: number; slug: string; word: string; translation: string; mark: Mark };

const base = (lang: string) => (lang === "en" ? "/api/english" : `/api/languages/${lang}`);
const same = (a: string | undefined, b: string) => (a ?? "").toLowerCase().replace(/’/g, "'") === b.toLowerCase();

/** null — такого слова в словаре нет. Сервер на неточный запрос отдаёт похожее слово, его не берём. */
export async function findWord(raw: string, lang: string, signal?: AbortSignal): Promise<Found | null> {
  for (const c of lemmaCandidates(raw, lang)) {
    const r = await fetch(`${base(lang)}/lookup?q=${encodeURIComponent(c)}`, { credentials: "include", signal });
    if (r.status === 404) continue;
    if (!r.ok) throw new Error(`lookup ${r.status}`);
    const w = (await r.json()) as { id?: number; slug?: string; word?: string; translation?: string; mark?: Mark; known?: boolean };
    if (!same(w.word, c) && !same(w.slug, c)) continue;
    return { id: w.id ?? 0, slug: w.slug || c, word: w.word || c, translation: w.translation ?? "", mark: w.mark || (w.known ? "known" : "") };
  }
  return null;
}

/** Ответ сервера: 401 — отметки хранятся только у вошедшего пилота. */
export async function markWord(w: Found, lang: string, mark: Mark): Promise<number> {
  const body = lang === "en" ? { word_id: w.id, slug: w.slug, mark } : { slug: w.slug, mark };
  const r = await fetch(`${base(lang)}/mark`, {
    method: "POST", credentials: "include", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
  });
  return r.status;
}
