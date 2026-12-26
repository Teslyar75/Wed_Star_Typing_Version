/**
 * Предложения из карточек слов для «Своего текста» — порт stamina/english/typing_cards.py.
 * Память «предложение → язык и перевод»: мостик показывает под набором перевод из карточки,
 * а подготовка текста не режет чужие слова как склейки («acabo» → «a cabo»).
 */

import { readPlace, type PathTitle } from "../languages/pathApi";

export const CARD_LANGS = ["en", "de", "fr", "es", "it"] as const;
export type CardLang = (typeof CARD_LANGS)[number];
export const PER_WORD = [1, 2, 3, 5] as const;
export const TOTALS = [10, 20, 50, 100] as const;

export type CardSentence = { slug: string; word: string; en: string; ru: string; tr_lang?: string };
export type CardSource = { id: string; name: string; count: number };
export type CardPage = {
  lang: string;
  /** урок «Пути», на котором стоит пилот */
  lesson?: (PathTitle & { level: string; count: number }) | null;
  source: string;
  sources: CardSource[];
  total: number;
  offset: number;
  items: CardSentence[];
};

export async function fetchCardSentences(
  lang: string,
  p: { source: string; perWord: number; offset: number; limit: number },
): Promise<CardPage> {
  const place = readPlace(lang);
  const q = new URLSearchParams({
    source: p.source,
    per_word: String(p.perWord),
    offset: String(p.offset),
    limit: String(p.limit),
    level: place.level,
    n: String(place.n),
  });
  const r = await fetch(`/api/typing-cards/${lang}?${q}`, { credentials: "include" });
  if (!r.ok) throw new Error(await r.text());
  return (await r.json()) as CardPage;
}

const KEY = "st_cargo_cards";
const KEEP = 1500;
/** предложение → [его язык, перевод, язык перевода] */
type Memory = Record<string, [string, string, string]>;

function load(): Memory {
  try {
    return (JSON.parse(localStorage.getItem(KEY) || "{}") as Memory) || {};
  } catch {
    return {};
  }
}

export function rememberCards(lang: string, items: CardSentence[]) {
  const known = new Map(Object.entries(load()));
  for (const i of items) {
    known.delete(i.en);
    known.set(i.en, [lang, i.ru, i.tr_lang || "ru"]);
  }
  try {
    localStorage.setItem(KEY, JSON.stringify(Object.fromEntries([...known].slice(-KEEP))));
  } catch {
    /* хранилище полно — перевод придёт из сети */
  }
}

export type CardText = { lang: string; known: Map<string, { tr: string; trLang: string }> };
const oneLine = (s: string) => s.split(/\s+/).filter(Boolean).join(" ");

/** known — перевод из карточки и его язык. null — обычный текст; карточным считается тот, где из карточек хотя бы половина строк. */
export function lookupCards(text: string | null | undefined): CardText | null {
  const lines = (text || "").slice(0, 400_000).split("\n").map(oneLine).filter(Boolean);
  if (!lines.length || lines.length > 5000) return null;
  const memory = load();
  const hits = lines.filter((l) => Object.hasOwn(memory, l));
  if (!hits.length || hits.length * 2 < lines.length) return null;
  const byLang = new Map<string, number>();
  for (const l of new Set(hits)) byLang.set(memory[l]![0], (byLang.get(memory[l]![0]) || 0) + 1);
  const lang = [...byLang].sort((a, b) => b[1] - a[1])[0]![0];
  return { lang, known: new Map(hits.map((l) => [l, { tr: memory[l]![1], trLang: memory[l]![2] }])) };
}

/**
 * Текст — практика по карточкам: его место не запоминается, книга остаётся на борту.
 * Считаем и по знакам: книга одной строкой с дописанными предложениями остаётся книгой.
 */
export function isCardsText(text: string | null | undefined): boolean {
  const c = lookupCards(text);
  if (!c) return false;
  const lines = (text || "").split("\n").map(oneLine);
  const size = (ls: string[]) => ls.reduce((n, l) => n + l.length, 0);
  return size(lines.filter((l) => c.known.has(l))) * 2 >= size(lines);
}

/** Склейки ищутся по русскому и английскому словарю — чужие предложения он портит. */
export function isForeignCards(text: string | null | undefined): boolean {
  const c = lookupCards(text);
  return c !== null && c.lang !== "en";
}

export const joinCards = (items: CardSentence[]) => items.map((i) => i.en).join("\n");
