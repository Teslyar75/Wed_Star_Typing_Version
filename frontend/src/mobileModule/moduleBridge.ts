/**
 * Связь с «Мобильным модулем» (iframe того же адреса), протокол v1 —
 * docs/web/INTEGRATION.md. Модуль: src/integration/hostBridge.ts в New_MyLingoStar.
 *
 * Вход общий (cookie сайта), поэтому друг другу сообщаем только о событиях:
 * сменили пилота, тему, язык, изменился прогресс.
 */
export const PROTOCOL_VERSION = 1;
/** Прогресс изменился в модуле — разделы перечитывают счётчики (занятие не прерывают). */
export const PROGRESS_EVENT = "st-progress";

export type ModuleMessage = { type: string } & Record<string, unknown>;

export function parseModuleMessage(
  ev: Pick<MessageEvent, "data" | "origin" | "source">,
  frame: Window | null | undefined,
  source = "mylingo-module",
): ModuleMessage | null {
  if (!frame || ev.source !== frame || ev.origin !== window.location.origin) return null;
  const m = ev.data as Record<string, unknown> | null;
  if (!m || typeof m !== "object" || m.source !== source || m.v !== PROTOCOL_VERSION) return null;
  return typeof m.type === "string" ? (m as ModuleMessage) : null;
}

export function sendToModule(frame: Window | null | undefined, type: string, payload: Record<string, unknown> = {}) {
  frame?.postMessage({ ...payload, source: "star-typing-host", v: PROTOCOL_VERSION, type }, window.location.origin);
}
