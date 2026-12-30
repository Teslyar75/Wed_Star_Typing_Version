/** Аккаунт, права через GitHub и группы — backend/app/api_accounts.py, github_rights.py, api_teacher.py. */
import { ta } from "./texts";

export type Info = { public: boolean; mail: boolean; password_min: number; pilot: string; account: string;
  /** Client ID; пусто — входа через Google нет */ google: string; google_as: string; has_password: boolean };
export type Session = { sid: string; client: string; device: string; current: boolean; last_seen_at: string | null };
export type Github = { enabled: boolean; login: string; developer: boolean; repo: string };
export type Group = { id: number; name: string; teacher: string; joined?: boolean; share_activity?: boolean };
export type Me = { id: number; callsign: string; skin: string; xp: number; is_guest: boolean; is_teacher: boolean };

export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    public wait = 0,
  ) {
    super(code);
  }
}

export async function api<T>(url: string, body?: unknown, method = body === undefined ? "GET" : "POST"): Promise<T> {
  let r: Response;
  try {
    r = await fetch(url, {
      method,
      credentials: "include",
      ...(body === undefined ? {} : { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }),
    });
  } catch {
    throw new ApiError(0, "net");
  }
  const data = await r.json().catch(() => null);
  if (!r.ok) {
    const d = data?.detail;
    throw new ApiError(r.status, typeof d?.code === "string" ? d.code : "net", Number(d?.retry_after) || 0);
  }
  return data as T;
}

export const AUTH = "/api/v1/auth/";
export const GITHUB = "/api/v1/github";
export const fetchMe = () => api<Me>("/api/pilots/me");

/** Пока сервер не ответил, считаем его открытым: там пароль длиннее. */
export const PASSWORD_MIN = 8;

export function errorText(e: unknown, passwordMin = PASSWORD_MIN): string {
  const code = e instanceof ApiError ? e.code : "net";
  const s = ta(`e_${code}`, code === "password_short" ? passwordMin : e instanceof ApiError ? e.wait : 0);
  return s === `e_${code}` ? ta("e_net") : s;
}
