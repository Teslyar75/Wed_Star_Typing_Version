/** Достижения — backend/app/api_achievements.py. */
export type Achievement = {
  key: string;
  id: string;
  /** язык изучения; пусто у общих */
  lang: string;
  group: "typing" | "reading" | "days" | "rank" | "lang";
  /** ключ названия: ach_<text>, условия — ach_<text>_d */
  text: string;
  metric: string;
  arg: number | string;
  need: number;
  earned: boolean;
  day: string;
  source: string;
  value: number | null;
};
export type AchievementList = { items: Achievement[]; done: number; total: number; in_rating: boolean };
export type Leader = { place: number; callsign: string; rank_name: string; xp: number; best_cpm: number; achievements_done: number };

export const LANGS = ["en", "de", "fr", "es", "it"] as const;
export const DATA_URL = "/api/achievements/data";

export class HttpError extends Error {
  constructor(public status: number) {
    super(String(status));
  }
}

async function call<T>(url: string, method = "GET", body?: unknown): Promise<T> {
  const r = await fetch(url, {
    method,
    credentials: "include",
    ...(body === undefined ? {} : { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }),
  });
  if (!r.ok) throw new HttpError(r.status);
  return (await r.json()) as T;
}

export const fetchAchievements = (lang = "") => call<AchievementList>(`/api/achievements${lang ? `?lang=${lang}` : ""}`);
export const checkNew = () => call<{ new: Achievement[] }>("/api/achievements/check", "POST");
export const setRating = (on: boolean) => call<{ in_rating: boolean }>("/api/achievements/rating", "PUT", { on });
export const fetchLeaders = () => call<{ leaders: Leader[] }>("/api/v1/leaderboard?limit=50");

const BOOK = [25, 50, 100];
let booked = 0;
/** «Свой текст» набирают в браузере, сервер его не видит: сообщаем о каждом рубеже один раз. */
export function noteBook(index: number, length: number): void {
  if (length <= 0) return;
  const pct = Math.floor((100 * Math.min(index, length)) / length);
  const got = BOOK.filter((n) => pct >= n);
  const last = got[got.length - 1] ?? 0;
  if (last <= booked) return;
  booked = last;
  const d = new Date();
  const day = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  call("/api/achievements", "POST", { items: got.map((n) => ({ key: `book_${n}`, day, value: pct })) }).catch(() => {
    booked = 0; // нет связи или гость: попробуем при следующем сохранении
  });
}
