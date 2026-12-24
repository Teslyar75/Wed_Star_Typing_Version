/** «⊞ В ОТСЕК»: завести слово в базе, если его ещё нет, и положить в избранный отсек. */
import type { EnWord } from "./types";

const post = (url: string, body: object) =>
  fetch(url, {
    method: "POST",
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });

export async function ensureId(w: Partial<EnWord> & { word: string }): Promise<number> {
  if (w.id) return w.id;
  const r = await post("/api/english/ensure-word", {
    word: w.word,
    slug: w.slug || w.word.toLowerCase(),
    pos: w.pos || "",
    translation: w.translation || "",
    definition: w.definition || "",
    ipa: w.ipa || "",
    difficulty: w.difficulty || "",
  });
  if (!r.ok) return 0;
  return ((await r.json()) as { id?: number }).id || 0;
}

export async function toList(w: Partial<EnWord> & { word: string }): Promise<boolean> {
  const id = await ensureId(w);
  if (!id) return false;
  const lists = await (await fetch("/api/english/lists", { credentials: "include" })).json();
  const fav = Array.isArray(lists) ? lists.find((x: { kind: string }) => x.kind === "favorite") || lists[0] : null;
  if (!fav) return false;
  return (await post(`/api/english/lists/${fav.id}/words`, { word_id: id })).ok;
}
