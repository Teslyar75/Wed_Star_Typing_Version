import type { Block, Scheme } from "./scheme/types";

/** Клиент /api/docs. Пилот только из cookie; pilot_id в теле не шлём. */

export type DocKind = "text" | "flow" | "site";

export type DocListItem = {
  id: number;
  kind?: DocKind;
  title: string;
  rev: number;
  words: number;
  snippet?: string;
  deleted_at?: string | null;
  created_at?: string | null;
  updated_at: string | null;
};

export type DocOut = {
  id: number;
  kind?: DocKind;
  title: string;
  body: string;
  rev: number;
  /** Ключи меток, за которыми стоят схемы, а не картинки. */
  schemes?: string[];
  words: number;
  deleted_at?: string | null;
  created_at: string | null;
  updated_at: string | null;
};

export type DocVersion = {
  id: number;
  rev: number;
  title: string;
  words: number;
  created_at: string | null;
};

export type DocTemplate = {
  id: string;
  label: string;
  title: string;
  body: string;
};

export type SchemeTemplate = { id: string; kind: "flow" | "site"; label: string; data: Scheme };
export type AddedFile = { key: string; width: number; token: string };
export type SchemePatch = { key: string; data: Scheme };

export type DocSort = "updated" | "created" | "title";
export type ExportFmt = "txt" | "md" | "html" | "docx" | "stdoc" | "pdf";

export class DocsHttpError extends Error {
  status: number;
  code?: string;
  doc?: DocOut;
  constructor(status: number, message: string, extra?: { code?: string; doc?: DocOut }) {
    super(message);
    this.status = status;
    this.code = extra?.code;
    this.doc = extra?.doc;
  }
}

const JSONH = { "Content-Type": "application/json" };

async function j<T>(url: string, init?: RequestInit): Promise<T> {
  const r = await fetch(url, { credentials: "include", ...init });
  if (!r.ok) {
    let detail: unknown;
    try {
      detail = await r.json();
    } catch {
      detail = undefined;
    }
    const d = (detail as { detail?: unknown } | undefined)?.detail;
    if (r.status === 409 && d && typeof d === "object" && d !== null && "doc" in d) {
      const box = d as { code?: string; doc: DocOut };
      throw new DocsHttpError(409, "conflict", { code: box.code ?? "conflict", doc: box.doc });
    }
    const msg = typeof d === "string" ? d : `http_${r.status}`;
    throw new DocsHttpError(r.status, msg);
  }
  return (await r.json()) as T;
}

function form(file: File): FormData {
  const fd = new FormData();
  fd.append("file", file, file.name);
  return fd;
}

/** Скачать файл; ошибка сервера — исключением, а не страницей вместо файла. */
export async function download(url: string, fallback: string): Promise<void> {
  const r = await fetch(url, { credentials: "include" });
  if (!r.ok) throw new DocsHttpError(r.status, `http_${r.status}`);
  const m = /filename\*=UTF-8''([^;]+)|filename="?([^";]+)"?/i.exec(r.headers.get("Content-Disposition") || "");
  const href = URL.createObjectURL(await r.blob());
  const a = document.createElement("a");
  a.href = href;
  a.download = decodeURIComponent(m?.[1] || m?.[2] || fallback);
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(href);
}

export const docsApi = {
  list: (opts?: { trash?: boolean; sort?: DocSort; q?: string; signal?: AbortSignal }) => {
    const sp = new URLSearchParams();
    if (opts?.trash) sp.set("trash", "true");
    if (opts?.sort) sp.set("sort", opts.sort);
    if (opts?.q) sp.set("q", opts.q);
    const qs = sp.toString();
    return j<{ items: DocListItem[]; sort: string; trash: boolean }>(`/api/docs${qs ? `?${qs}` : ""}`, {
      signal: opts?.signal,
    });
  },
  templates: (lang: string, signal?: AbortSignal) =>
    j<{ items: DocTemplate[] }>(`/api/docs/templates?lang=${encodeURIComponent(lang)}`, { signal }),
  create: (title = "", body = "") =>
    j<DocOut>("/api/docs", { method: "POST", headers: JSONH, body: JSON.stringify({ title, body }) }),
  get: (id: number, signal?: AbortSignal) => j<DocOut>(`/api/docs/${id}`, { signal }),
  save: (id: number, title: string, body: string, rev: number, init?: RequestInit, scheme?: SchemePatch | null) =>
    j<DocOut>(`/api/docs/${id}`, {
      method: "PUT",
      headers: JSONH,
      body: JSON.stringify(scheme ? { title, body, rev, scheme } : { title, body, rev }),
      ...init,
    }),
  trash: (id: number) => j<{ ok: boolean; id: number }>(`/api/docs/${id}`, { method: "DELETE" }),
  restoreTrash: (id: number) => j<DocOut>(`/api/docs/${id}/restore-trash`, { method: "POST", headers: JSONH, body: "{}" }),
  purge: (id: number) => j<{ ok: boolean; id: number }>(`/api/docs/${id}/purge`, { method: "DELETE" }),
  importFile: (file: File) => j<DocOut>("/api/docs/import", { method: "POST", body: form(file) }),
  addImage: (id: number, file: File) => j<AddedFile>(`/api/docs/${id}/files`, { method: "POST", body: form(file) }),
  addScheme: (id: number, data: Scheme) =>
    j<AddedFile>(`/api/docs/${id}/schemes`, { method: "POST", headers: JSONH, body: JSON.stringify({ data }) }),
  createScheme: (title: string, data: Scheme) =>
    j<DocOut>("/api/docs/scheme", { method: "POST", headers: JSONH, body: JSON.stringify({ title, data }) }),
  scheme: (id: number, key: string) => j<Scheme>(`/api/docs/${id}/schemes/${key}`),
  schemeTemplates: () => j<{ items: SchemeTemplate[]; blocks: Record<string, Block> }>("/api/docs/scheme/templates"),
  fromSteps: (text: string) =>
    j<{ data: Scheme }>("/api/docs/scheme/from-steps", { method: "POST", headers: JSONH, body: JSON.stringify({ text }) }),
  fileUrl: (id: number, key: string) => `/api/docs/${id}/files/${key}`,
  schemeUrl: (id: number, key: string, fmt: "png" | "svg" | "zip") => `/api/docs/${id}/schemes/${key}?fmt=${fmt}`,
  version: (id: number, version_id: number) => j<{ id: number; title: string; body: string }>(`/api/docs/${id}/versions/${version_id}`),
  exportUrl: (id: number, fmt: ExportFmt) => `/api/docs/${id}/export?fmt=${encodeURIComponent(fmt)}`,
  versions: (id: number, signal?: AbortSignal) =>
    j<{ items: DocVersion[] }>(`/api/docs/${id}/versions`, { signal }),
  restore: (id: number, version_id: number) =>
    j<DocOut>(`/api/docs/${id}/restore`, {
      method: "POST",
      headers: JSONH,
      body: JSON.stringify({ version_id }),
    }),
};

/** Поздний ответ чужого документа в UI не применяем. */
export function saveAppliesTo(openId: number | null, savedId: number): boolean {
  return openId !== null && openId === savedId;
}

export function pageOf<T>(items: T[], page: number, size: number): { rows: T[]; pages: number; page: number } {
  const s = Math.max(1, size);
  const pages = Math.max(1, Math.ceil(items.length / s));
  const p = Math.max(0, Math.min(page, pages - 1));
  return { rows: items.slice(p * s, p * s + s), pages, page: p };
}

export function wordCount(body: string): number {
  const text = visible(body).trim();
  return text ? text.split(/\s+/).length : 0;
}

/** Метка картинки или схемы в тексте: ![подпись|ширина](st:ключ). */
export const tokens = () => /!\[([^\]\n]*?)(?:\|(\d{1,4}))?\]\(st:([0-9a-f]{16})\)/g;
/** Картинки прямо в тексте — так документы хранили их раньше. */
export const inlineImages = () =>
  /<img src="(data:image\/(?:png|jpe?g|gif|webp);base64,[A-Za-z0-9+/=]+)"(?: width="(\d{1,4})")?[^<>]*>|!\[[^\]\n]*\]\((data:image\/(?:png|jpe?g|gif|webp);base64,[A-Za-z0-9+/=]+)\)/g;

export type DocPicture = { key: string; width: number; at: number; mark: string };
export function picturesOf(body: string): DocPicture[] {
  return [...body.matchAll(tokens())].map((m) => ({ key: m[3], width: Number(m[2] || 0), at: m.index, mark: m[0] }));
}

/** Текст без картинок: для счёта слов и озвучки. */
export function visible(body: string): string {
  return body.replace(tokens(), " ").replace(inlineImages(), " ");
}

/** Сегодня — время, в этом году — день и месяц, раньше — с годом (как в списке десктопа). */
export function when(iso: string | null | undefined, now = new Date()): string {
  const d = iso ? new Date(/[zZ]|[+-]\d\d:\d\d$/.test(iso) ? iso : iso + "Z") : null;
  if (!d || Number.isNaN(d.getTime())) return "";
  const p = (n: number) => String(n).padStart(2, "0");
  if (d.toDateString() === now.toDateString()) return `${p(d.getHours())}:${p(d.getMinutes())}`;
  const day = `${p(d.getDate())}.${p(d.getMonth() + 1)}`;
  return d.getFullYear() === now.getFullYear() ? day : `${day}.${String(d.getFullYear()).slice(2)}`;
}

export function filterItems(items: DocListItem[], query: string): DocListItem[] {
  const list = items ?? [];
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return list;
  return list.filter((it) => {
    const hay = `${it.title}\n${it.snippet || ""}`.toLowerCase();
    return words.every((w) => hay.includes(w));
  });
}

export function sortItems(items: DocListItem[], sort: DocSort): DocListItem[] {
  const xs = [...(items ?? [])];
  if (sort === "title") return xs.sort((a, b) => (a.title || "").localeCompare(b.title || "", undefined, { sensitivity: "base" }));
  if (sort === "created") {
    return xs.sort((a, b) => String(b.created_at || "").localeCompare(String(a.created_at || "")) || b.id - a.id);
  }
  return xs.sort((a, b) => String(b.updated_at || "").localeCompare(String(a.updated_at || "")) || b.id - a.id);
}
