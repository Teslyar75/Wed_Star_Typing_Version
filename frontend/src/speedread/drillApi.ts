/** Тренажёры скорочтения — backend/app/api_speedread.py; правила общие с десктопом (drill_core.py). */
export type DrillInfo = {
  code: string;
  group: string;
  kind: "read" | "ladder" | "trial" | "find" | "grid";
  minutes: number;
  title: string;
  short: string;
  why: string;
  how: string;
  best: number | null;
};
export type DrillCatalog = {
  groups: { id: string; title: string; about: string }[];
  drills: DrillInfo[];
  today: string[];
};
export type DrillQuestion = { q: string; text: string; options: string[]; answer: number; tr: boolean };
export type DrillItem = { text?: string; left?: string; right?: string; options?: string[]; answer: number };
export type DrillTask = {
  code: string;
  kind: DrillInfo["kind"];
  own: boolean;
  /* read */
  text?: string;
  words?: number;
  passes?: number;
  limit?: number;
  pace?: number;
  quiz?: DrillQuestion[];
  /* ladder / trial */
  layout?: "center" | "sides" | "text";
  rounds?: number;
  levels?: { ms: number; size: number; score: number; items: DrillItem[] }[];
  items?: DrillItem[];
  options?: string[];
  /* find */
  tokens?: string[];
  cores?: string[];
  targets?: string[];
};
export type DrillStats = {
  words?: number;
  secs?: number | number[];
  right?: number;
  total?: number;
  pace?: number;
  level?: number;
  found?: number;
  errors?: number;
};
export type DrillResult = {
  result: number;
  stars: number;
  lines: [string, string][];
  advice: string;
  wpm?: number;
  pace?: number;
  best: number | null;
  record: boolean;
  saved: boolean;
};

const BASE = "/api/speedread/drills";

async function call<T>(url: string, init?: RequestInit): Promise<T> {
  const r = await fetch(url, { credentials: "include", ...init });
  if (!r.ok) throw new Error(String(r.status));
  return (await r.json()) as T;
}

export const fetchCatalog = () => call<DrillCatalog>(BASE);

export const fetchTask = (code: string, p: { textId: number | null; wpm: number; lang: string }) => {
  const q = new URLSearchParams({ wpm: String(p.wpm), lang: p.lang });
  if (p.textId != null) q.set("text_id", String(p.textId));
  return call<DrillTask>(`${BASE}/${code}?${q}`);
};

export const postFinish = (code: string, stats: DrillStats) =>
  call<DrillResult>(`${BASE}/${code}/finish`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(stats),
  });

/** Своя скорость и темп указки — как drill_wpm и drill_pace десктопа. */
export function loadNumber(key: "st_drill_wpm" | "st_drill_pace"): number {
  try {
    const n = Number(localStorage.getItem(key));
    return Number.isFinite(n) && n > 0 ? n : 0;
  } catch {
    return 0;
  }
}

export function saveNumber(key: "st_drill_wpm" | "st_drill_pace", n: number | undefined) {
  if (n) localStorage.setItem(key, String(n));
}

/** Подбор трудности — drill_core.Ladder: два верных подряд — выше, ошибка — ниже. */
export class Ladder {
  level: number;
  best = -1;
  private streak = 0;
  constructor(
    private top: number,
    start = 0,
  ) {
    this.level = Math.max(0, Math.min(start, top - 1));
  }
  answer(ok: boolean) {
    if (!ok) {
      this.streak = 0;
      this.level = Math.max(0, this.level - 1);
      return;
    }
    this.streak += 1;
    if (this.streak === 2) {
      this.best = Math.max(this.best, this.level);
      this.streak = 0;
      this.level = Math.min(this.top - 1, this.level + 1);
    }
  }
}

/** Группы по 2–3 слова для указки. */
export function wordGroups(text: string): { text: string; words: number }[] {
  const out: { text: string; words: number }[] = [];
  let buf: string[] = [];
  const words = text.split(" ");
  words.forEach((w, i) => {
    buf.push(w);
    const long = buf.join("").length >= 14;
    if (buf.length === 3 || long || /[.!?…,;:]$/.test(w) || i === words.length - 1) {
      out.push({ text: buf.join(" "), words: buf.length });
      buf = [];
    }
  });
  return out;
}

/** «212 сл/мин», «3 сл · 300 мс» — exercises.best_text десктопа. */
export function bestText(code: string, best: number | null, t: (k: string) => string): string {
  if (best == null) return t("не начат");
  if (code === "E-TAC") {
    const n = Math.max(1, Math.ceil(best / 1000));
    return t("{0} сл · {1} мс").replace("{0}", String(n)).replace("{1}", String(n * 1000 - best));
  }
  const unit: Record<string, string> = {
    "E-PYR": "{0} знаков",
    "E-SKM": "{0}%",
    "E-FND": "{0} с на слово",
    "E-LEX": "{0} в минуту",
    "E-GAP": "{0} в минуту",
    "E-EYE": "{0} в минуту",
  };
  if (code === "E-SHL" || code === "E-GRB") return `${best.toFixed(1)}″`;
  return t(unit[code] ?? "{0} сл/мин").replace("{0}", String(Math.round(best * 10) / 10));
}
