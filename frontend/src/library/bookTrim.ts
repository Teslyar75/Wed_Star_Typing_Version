/** «Убрать лишнее»: ИИ пилота находит в книге всё, что не от автора (десктоп — stamina/book_trim_dialog.py). */
import { loadAgentKey, loadByo, orionApi, spareKeys, sparesOf } from "../orion/orionApi";

export type TrimItem = { kind: string; ranges: [number, number][]; words: number; preview: string; sure: boolean };
export type TrimPlan = { items: TrimItem[]; by: "ai" | "rules"; blocks: number; words: number; agent: string; reason: string };
/** Книга с полки или текст из поля. */
export type TrimSource = { textId: number; title: string } | { text: string; title?: string };

const JSONH = { "Content-Type": "application/json" };

async function post<T>(url: string, body: unknown, headers: Record<string, string>, signal?: AbortSignal): Promise<T> {
  const r = await fetch(url, { method: "POST", credentials: "include", headers: { ...JSONH, ...headers }, body: JSON.stringify(body), signal });
  if (!r.ok) throw new Error(`http_${r.status}`);
  return (await r.json()) as T;
}

/** Ключи ИИ хранит браузер: сервер получает их только на время вопроса. */
export async function aiAccess(): Promise<{ headers: Record<string, string>; byo: object | null }> {
  try {
    const [cfg, crew] = await Promise.all([orionApi.config(), orionApi.agents()]);
    const byo = cfg.mode === "byo" ? loadByo(cfg.pilot) : null;
    const key = byo?.key || loadAgentKey(cfg.pilot, crew.active);
    const spare = spareKeys(cfg.pilot, sparesOf(crew.items, crew.active, crew.auto_switch !== false, (id) => !!loadAgentKey(cfg.pilot, id)));
    return {
      headers: { ...(/^[\x20-\x7e]+$/.test(key) ? { "X-Orion-Key": key } : {}), ...(Object.keys(spare).length ? { "X-Orion-Spare-Keys": JSON.stringify(spare) } : {}) },
      byo: byo ? { provider: byo.provider, base_url: byo.base_url, model: byo.model, vision: false } : null,
    };
  } catch {
    return { headers: {}, byo: null };
  }
}

const target = (s: TrimSource) => ("textId" in s ? { text_id: s.textId, title: s.title } : { text: s.text, title: s.title ?? "" });

export async function findExtras(source: TrimSource, ai: boolean, signal?: AbortSignal): Promise<TrimPlan> {
  const access = ai ? await aiAccess() : { headers: {}, byo: null };
  return post<TrimPlan>("/api/texts/trim-plan", { ...target(source), ai, byo: access.byo }, access.headers, signal);
}

export const trimBook = (textId: number, title: string, ranges: [number, number][]) =>
  post<{ text_id: number; title: string }>("/api/texts/trim", { text_id: textId, title, ranges }, {});
export const trimText = async (text: string, ranges: [number, number][]) =>
  (await post<{ text: string }>("/api/texts/trim", { text, ranges }, {})).text;
