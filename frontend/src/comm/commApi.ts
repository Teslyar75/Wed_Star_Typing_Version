/** Клиент «Эфира» (/api/comm). Автора сервер берёт из входа, клиент его не шлёт. */
import { t } from "../i18n";

export type CommFile = { id: number; w: number; h: number };
export type CommReply = { id: number; callsign: string; text: string; gone: boolean };
export type CommReaction = { e: string; n: number; mine: boolean };
export type CommTr = { state: "ok" | "same" | "fail"; text: string };

export type CommMsg = {
  id: number;
  room: number;
  author: number;
  callsign: string;
  accent: string;
  mine: boolean;
  ts: number;
  text: string;
  files: CommFile[];
  /** Картинки прежней ленты, которые сервер не смог пересохранить. */
  images: string[];
  edited: boolean;
  deleted: boolean;
  hidden: boolean;
  reply: CommReply | null;
  reactions: CommReaction[];
  lang: string;
  tr: CommTr | null;
};

export type CommRoom = { id: number; slug: string; unread: number };
export type CommDm = {
  id: number;
  pilot: { id: number; callsign: string; accent: string };
  /** request — мне прислали запрос; sent — жду ответа; ok — переписка открыта. */
  status: "request" | "sent" | "ok";
  unread: number;
  last: string;
  last_ts: number;
  blocked: boolean;
  tr_mine: boolean;
  tr_other: boolean;
};
export type CommCounts = { unread: number; dm: number };
export type CommLists = CommCounts & { rooms: CommRoom[]; dms: CommDm[] };
export type CommLimits = {
  max_text: number;
  max_images: number;
  max_image_bytes: number;
  images: boolean;
  reactions: string[];
};
export type CommMe = { id: number; callsign: string; moderator: boolean; admin: boolean; dm: boolean; muted_until: number };
export type CommState = CommLists & {
  cursor: number;
  limits: CommLimits;
  me: CommMe;
  blocked: { id: number; callsign: string }[];
};
export type CommPage = { items: CommMsg[]; older: boolean; newer: boolean };
export type CommUpdates = Partial<CommLists> & { cursor: number; reset?: boolean; messages?: CommMsg[]; gone?: number[] };
export type CommReportRow = {
  id: number;
  room: string;
  author: number;
  callsign: string;
  text: string;
  files: CommFile[];
  ts: number;
  hidden: boolean;
  deleted: boolean;
  count: number;
  reasons: string[];
};
export type CommModeration = {
  reports: CommReportRow[];
  mutes: { id: number; callsign: string; until: number }[];
  moderators: { id: number; callsign: string }[];
  admin: boolean;
};

export class CommHttpError extends Error {
  constructor(
    public status: number,
    public code: string,
    public info: Record<string, unknown> = {},
  ) {
    super(code || `http_${status}`);
  }
}

const TEXTS: Record<string, string> = {
  too_many: "Слишком часто. Подождите немного.",
  muted: "Вам временно запрещено писать до {0}.",
  dm_closed: "Этому пилоту нельзя написать лично.",
  wait_answer: "Сначала пилот должен принять ваш запрос.",
  accept_first: "Сначала примите запрос.",
  no_pilot: "Такого позывного нет.",
  self: "Это ваш позывной.",
  text_long: "Сообщение длиннее {0} знаков.",
  image_bad: "Это не картинка (PNG, JPEG, WebP, GIF).",
  image_big: "Картинка слишком большая: до 8 МБ.",
  files_day: "На сегодня картинок достаточно: не больше {0} в день.",
  files_full: "Место для картинок закончилось. Удалите старые сообщения с картинками.",
  no_images: "Картинки на этом сервере пока не работают.",
  dm_day: "Не больше {0} новых диалогов в день.",
};

/** Ошибка сервера словами пилота. */
export function commErr(e: unknown): string {
  if (!(e instanceof CommHttpError)) return t("Нет связи с сервером. Пробуем снова…");
  const text = t(TEXTS[e.code] ?? "Не получилось. Попробуйте ещё раз.");
  const until = Number(e.info.until);
  return text.replace("{0}", until ? new Date(until * 1000).toLocaleString() : String(e.info.limit ?? ""));
}

async function call<T>(path: string, method = "GET", body?: unknown, signal?: AbortSignal): Promise<T> {
  const raw = body instanceof Blob;
  const r = await fetch(`/api/comm${path}`, {
    credentials: "include",
    method,
    signal,
    headers: body === undefined || raw ? undefined : { "Content-Type": "application/json" },
    body: body === undefined ? undefined : raw ? body : JSON.stringify(body),
  });
  if (!r.ok) {
    const d = ((await r.json().catch(() => ({}))) as { detail?: unknown }).detail;
    const info = d && typeof d === "object" && !Array.isArray(d) ? (d as Record<string, unknown>) : {};
    throw new CommHttpError(r.status, String(info.code ?? ""), info);
  }
  return (await r.json()) as T;
}

const q = (o: Record<string, string | number>) => new URLSearchParams(Object.entries(o).map(([k, v]) => [k, String(v)]));

export type CommSend = { text: string; files?: number[]; reply_to?: number; client_id?: string };

export const commApi = {
  state: (signal?: AbortSignal) => call<CommState>("/state", "GET", undefined, signal),
  updates: (after: number, room: number, lang: string, signal?: AbortSignal) =>
    call<CommUpdates>(`/updates?${q({ after, room, lang })}`, "GET", undefined, signal),
  page: (room: number, lang: string, at: { before?: number; after?: number; around?: number } = {}, signal?: AbortSignal) =>
    call<CommPage>(`/rooms/${room}/messages?${q({ ...at, lang })}`, "GET", undefined, signal),
  search: (room: number, text: string, lang: string, signal?: AbortSignal) =>
    call<{ items: CommMsg[] }>(`/rooms/${room}/search?${q({ q: text, lang })}`, "GET", undefined, signal),
  send: (room: number, m: CommSend) => call<CommMsg>(`/rooms/${room}/messages`, "POST", m),
  edit: (id: number, text: string) => call<CommMsg>(`/messages/${id}`, "PATCH", { text }),
  remove: (id: number) => call<unknown>(`/messages/${id}`, "DELETE"),
  react: (id: number, emoji: string) => call<CommMsg>(`/messages/${id}/react`, "POST", { emoji }),
  report: (id: number, reason: string) => call<unknown>(`/messages/${id}/report`, "POST", { reason }),
  read: (room: number, id: number) => call<CommCounts>(`/rooms/${room}/read`, "POST", { id }),
  upload: (room: number, file: Blob) => call<CommFile>(`/rooms/${room}/files`, "POST", file),
  dropFile: (id: number) => call<unknown>(`/files/${id}`, "DELETE"),
  translate: (room: number, ids: number[], lang: string) =>
    call<{ tr: Record<string, CommTr>; wait: number[] }>(`/rooms/${room}/translate`, "POST", { ids, lang }),
  allowTranslation: (room: number, on: boolean) => call<CommLists>(`/rooms/${room}/translation`, "POST", { on }),
  dm: (who: { pilot_id?: number; callsign?: string }) => call<CommLists & { id: number }>("/dm", "POST", who),
  answer: (room: number, on: boolean) => call<CommLists>(`/rooms/${room}/answer`, "POST", { on }),
  block: (pid: number, on: boolean) => call<CommState>(`/blocks/${pid}`, on ? "POST" : "DELETE"),
  moderation: () => call<CommModeration>("/moderation"),
  decide: (id: number, action: "keep" | "delete") => call<CommModeration>(`/moderation/messages/${id}`, "POST", { action }),
  mute: (pilot_id: number, hours: number) => call<CommModeration>("/moderation/mute", "POST", { pilot_id, hours }),
  appoint: (callsign: string, on: boolean) => call<CommModeration>("/moderation/moderators", "POST", { callsign, on }),
};

export const fileUrl = (id: number, kind: "image" | "thumb") => `/api/comm/files/${id}/${kind}`;

export const COMM_UNREAD_EVENT = "st-comm-unread";

export function emitCommUnread({ unread, dm }: CommCounts) {
  window.dispatchEvent(new CustomEvent<CommCounts>(COMM_UNREAD_EVENT, { detail: { unread, dm } }));
}

/** Открыть окно личной переписки поверх отсеков (с нужным диалогом). */
export const MINI_CHAT_EVENT = "st-mini-chat";
export function openMiniChat(room = 0) {
  window.dispatchEvent(new CustomEvent(MINI_CHAT_EVENT, { detail: room }));
}

/** Влить пришедшее в открытую страницу. Новое дописываем, только если пилот смотрит конец ленты. */
export function mergeMessages(items: CommMsg[], news: CommMsg[], gone: number[] = [], atEnd = true): CommMsg[] {
  const map = new Map(items.map((m) => [m.id, m]));
  const last = items.length ? items[items.length - 1].id : 0;
  const first = items.length ? items[0].id : 0;
  for (const m of news) if (map.has(m.id) || (m.id > last ? atEnd : m.id > first)) map.set(m.id, m);
  gone.forEach((id) => map.delete(id));
  return [...map.values()].sort((a, b) => a.id - b.id);
}

/** Нужен ли перевод: чужое, с буквами, не на языке интерфейса, ответа переводчика ещё нет. */
export function wantsTranslation(m: CommMsg, lang: string): boolean {
  return !m.mine && !m.deleted && !m.hidden && !m.tr && m.lang !== lang && /\p{L}/u.test(m.text);
}

export type CommExportFmt = "txt" | "md" | "html";
const esc = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

export function exportCommBlob(items: CommMsg[], fmt: CommExportFmt): { blob: Blob; name: string } {
  const name = `ether-${new Date().toISOString().slice(0, 10)}.${fmt}`;
  const rows = items
    .filter((m) => !m.deleted && !m.hidden)
    .map((m) => ({ m, when: new Date(m.ts * 1000).toISOString(), pics: m.files.length + m.images.length }));
  if (fmt === "html") {
    const body = rows
      .map(({ m, when, pics }) => `<article><h3>${esc(m.callsign)} · ${when}</h3><p>${esc(m.text)}</p>${pics ? `<p>🖼 ${pics}</p>` : ""}</article>`)
      .join("\n");
    return { blob: new Blob([`<!doctype html><meta charset="utf-8"><title>Ether</title>${body}`], { type: "text/html;charset=utf-8" }), name };
  }
  const line = ({ m, when, pics }: (typeof rows)[number]) =>
    fmt === "txt"
      ? `[${when}] ${m.callsign}${pics ? ` [🖼 ${pics}]` : ""}: ${m.text}`
      : `### ${m.callsign} · ${when}\n\n${m.text}${pics ? `\n\n🖼 ${pics}` : ""}`;
  return {
    blob: new Blob([rows.map(line).join(fmt === "txt" ? "\n" : "\n\n")], { type: `text/${fmt === "txt" ? "plain" : "markdown"};charset=utf-8` }),
    name,
  };
}
