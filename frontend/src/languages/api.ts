/** API клиент для раздела «ИНОСТРАННЫЕ ЯЗЫКИ». */
import type {
  LanguagePlugin,
  LangCode,
  LanguageProfile,
  LanguageProgress,
  LanguageOverviewCourse,
  LanguageSetSummary,
  LanguageSetWordsResponse,
  LanguageCefrLevelsResponse,
  LanguageCefrWordsResponse,
  LanguageLookupResponse,
  LanguageKnownOut,
  LanguageGrammarLevel,
  LanguageGrammarLessonListResponse,
  LanguageGrammarLessonDetail,
  LanguageGrammarTable,
  LanguageGrammarCheckIn,
  LanguageGrammarCheckOut,
  LanguageWord,
  LanguageListRow,
} from "./types";

export interface ReadingQueueItem {
  index: number;
  slug: string;
  word: string;
  pos: string;
  rank: number;
  sentences_total: number;
  quality_filled: number;
  quality_goal: number;
  mark: string;
}

export interface ReadingQueueResponse {
  items: ReadingQueueItem[];
  total: number;
}

export interface ReadingSentence {
  index: number;
  text: string;
  translation: string;
  quality_done: boolean;
}

export interface ReadingSentencesResponse {
  slug: string;
  word: string;
  pos: string;
  rank: number;
  translation: string;
  sentences: ReadingSentence[];
  quality_filled: number;
  quality_goal: number;
  next_unread_sentence?: number;
}

export interface ReadingRecordIn {
  slug: string;
  score: number;
  sentence_index: number;
  total_sentences: number;
  self_rated: boolean;
  /** Распознанные варианты: если пришли, балл считает сервер движком десктопа. */
  alternatives?: string[];
}

export interface ReadingRecordOut {
  result: string;
  slot_key: string | null;
  score?: number;
  quality_filled?: number;
  quality_goal?: number;
  next_unread_sentence?: number;
}

const BASE = "/api/languages";

/** Английский отсек живёт во фронте. Каталог плагинов (десктоп) в CI и без
 *  STAMINA_REPO_ROOT пустой — карточка EN всё равно должна быть на сетке. */
export function withEnglishCard(plugins: LanguagePlugin[], nameTarget = "English"): LanguagePlugin[] {
  if (plugins.some((p) => p.code === "en")) return plugins;
  return [
    {
      code: "en",
      name_target: nameTarget,
      name_native: "English",
      flag_emoji: "🇬🇧",
      sections: [],
      freq_sets: [],
      cefr_levels: [],
    },
    ...plugins,
  ];
}


interface LanguageBackendRow {
  code: string;
  name: string;
  native_name: string;
  flag: string;
  available_sections?: string[];
  xp?: number;
  level?: string;
  started?: boolean;
  segments?: number;
  segments_total?: number;
}

export async function fetchLanguages(): Promise<LanguagePlugin[]> {
  const res = await fetch(`${BASE}`, { credentials: "include" });
  if (!res.ok) throw new Error("Failed to fetch languages");
  const data = await res.json();
  if (Array.isArray(data)) {
    return data;
  }
  const rows: LanguageBackendRow[] = data.languages ?? [];
  return rows.map((row) => ({
    code: row.code as LangCode,
    name_target: row.name,
    name_native: row.native_name,
    flag_emoji: row.flag,
    sections: row.available_sections ?? [],
    freq_sets: [],
    cefr_levels: [],
    xp: row.xp ?? 0,
    level: row.level ?? "A1",
    started: Boolean(row.started),
    segments: row.segments ?? 0,
    segments_total: row.segments_total ?? 10,
  }));
}

export async function fetchLanguageProfile(code: string): Promise<LanguageProfile> {
  const res = await fetch(`${BASE}/${code}`, { credentials: "include" });
  if (!res.ok) throw new Error("Failed to fetch language profile");
  return res.json();
}

export async function fetchLanguageProgress(code: string): Promise<LanguageProgress> {
  const res = await fetch(`${BASE}/${code}/progress`, { credentials: "include" });
  if (!res.ok) throw new Error("Failed to fetch language progress");
  return res.json();
}

export async function fetchLanguageOverview(code: string): Promise<LanguageOverviewCourse> {
  const res = await fetch(`${BASE}/${code}/overview`, { credentials: "include" });
  if (!res.ok) throw new Error("Failed to fetch language overview");
  return res.json();
}

export async function postLanguageSettings(
  code: string,
  settings: Partial<LanguageProgress["settings"]>,
): Promise<LanguageProgress["settings"]> {
  const res = await fetch(`${BASE}/${code}/settings`, {
    method: "POST",
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ settings }),
  });
  if (!res.ok) throw new Error("Failed to save language settings");
  const data = await res.json();
  return data.settings as LanguageProgress["settings"];
}

export async function fetchLanguageSets(
  code: string,
): Promise<LanguageSetSummary[]> {
  const res = await fetch(`${BASE}/${code}/sets`, { credentials: "include" });
  if (!res.ok) throw new Error("Failed to fetch language sets");
  return res.json();
}

export async function fetchLanguageSetWords(
  code: string,
  setId: string,
  params?: { q?: string; offset?: number; limit?: number; mark?: string },
): Promise<LanguageSetWordsResponse> {
  const sp = new URLSearchParams();
  if (params?.q) sp.set("q", params.q);
  if (params?.offset) sp.set("offset", String(params.offset));
  if (params?.limit) sp.set("limit", String(params.limit));
  if (params?.mark) sp.set("mark", params.mark);
  const res = await fetch(`${BASE}/${code}/sets/${setId}?${sp}`, {
    credentials: "include",
  });
  if (!res.ok) throw new Error("Failed to fetch set words");
  return res.json();
}

export async function fetchLanguageCefrLevels(
  code: string,
): Promise<LanguageCefrLevelsResponse> {
  const res = await fetch(`${BASE}/${code}/cefr/levels`, { credentials: "include" });
  if (!res.ok) throw new Error("Failed to fetch CEFR levels");
  return res.json();
}

export async function fetchLanguageCefrWords(
  code: string,
  level: string,
  params?: { q?: string; page?: number; page_size?: number; mark?: string },
): Promise<LanguageCefrWordsResponse> {
  const sp = new URLSearchParams();
  if (params?.q) sp.set("q", params.q);
  if (params?.page) sp.set("page", String(params.page));
  if (params?.page_size) sp.set("page_size", String(params.page_size));
  if (params?.mark) sp.set("mark", params.mark);
  const res = await fetch(`${BASE}/${code}/cefr/${level}?${sp}`, {
    credentials: "include",
  });
  if (!res.ok) throw new Error("Failed to fetch CEFR words");
  return res.json();
}

export async function fetchLanguageLookup(
  code: string,
  q: string,
): Promise<LanguageLookupResponse> {
  const res = await fetch(`${BASE}/${code}/lookup?q=${encodeURIComponent(q)}`, {
    credentials: "include",
  });
  if (!res.ok) throw new Error("Word not found");
  return res.json();
}

export async function fetchLanguageWord(
  code: string,
  slug: string,
): Promise<LanguageWord> {
  const res = await fetch(`${BASE}/${code}/words/${encodeURIComponent(slug)}`, {
    credentials: "include",
  });
  if (!res.ok) throw new Error("Word not found");
  return res.json();
}

/** Быстрая сортировка: known | unknown | "" (в конец основного списка). */
export async function postLanguageMark(code: string, slug: string, mark: "" | "known" | "unknown"): Promise<void> {
  const res = await fetch(`${BASE}/${code}/mark`, {
    method: "POST",
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ slug, mark }),
  });
  if (!res.ok) throw new Error("Failed to update mark");
}

export async function postLanguageKnown(
  code: string,
  slug: string,
  known: boolean,
): Promise<LanguageKnownOut> {
  const res = await fetch(`${BASE}/${code}/known`, {
    method: "POST",
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ slug, known }),
  });
  if (!res.ok) throw new Error("Failed to update known");
  return res.json();
}

export interface Mission {
  slug: string;
  mode: string;
  type: "choice" | "fill";
  prompt: string;
  options: string[];
  answer: string[];
  why?: string;
  word?: string;
}

export interface PracticeResponse {
  missions: Mission[];
  source: string;
  slugs: string[];
  total: number;
}

export interface PracticeAnswerResponse {
  ok: boolean;
  slug: string;
  correct: boolean;
}

export async function fetchLanguagePractice(
  code: string,
  body: { source?: string; set_id?: string | null; length?: number },
): Promise<PracticeResponse> {
  const res = await fetch(`${BASE}/${code}/practice`, {
    method: "POST",
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error("Failed to fetch missions");
  return res.json();
}

export async function postLanguagePracticeAnswer(
  code: string,
  body: { slug: string; ok: boolean; mode: string },
): Promise<PracticeAnswerResponse> {
  const res = await fetch(`${BASE}/${code}/practice/answer`, {
    method: "POST",
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error("Failed to record answer");
  return res.json();
}

export async function fetchGrammarLevels(code: string): Promise<LanguageGrammarLevel[]> {
  const res = await fetch(`${BASE}/${code}/grammar/levels`, { credentials: "include" });
  if (!res.ok) throw new Error("Failed to fetch grammar levels");
  return res.json();
}

export async function fetchGrammarLessons(
  code: string,
  level?: string,
): Promise<LanguageGrammarLessonListResponse> {
  const sp = new URLSearchParams();
  if (level) sp.set("level", level);
  const res = await fetch(`${BASE}/${code}/grammar/lessons?${sp}`, {
    credentials: "include",
  });
  if (!res.ok) throw new Error("Failed to fetch grammar lessons");
  return res.json();
}

export async function fetchGrammarLessonDetail(
  code: string,
  lessonId: string,
): Promise<LanguageGrammarLessonDetail> {
  const res = await fetch(`${BASE}/${code}/grammar/lessons/${lessonId}`, {
    credentials: "include",
  });
  if (!res.ok) throw new Error("Failed to fetch lesson detail");
  return res.json();
}

export async function fetchGrammarTables(
  code: string,
  level?: string,
): Promise<LanguageGrammarTable[]> {
  const url = level
    ? `${BASE}/${code}/grammar/tables?level=${level}`
    : `${BASE}/${code}/grammar/tables`;
  const res = await fetch(url, { credentials: "include" });
  if (!res.ok) throw new Error("Failed to fetch grammar tables");
  return res.json();
}

export async function postGrammarCheck(
  code: string,
  body: LanguageGrammarCheckIn,
): Promise<LanguageGrammarCheckOut> {
  const res = await fetch(`${BASE}/${code}/grammar/check`, {
    method: "POST",
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error("Failed to check answer");
  return res.json();
}

// --- Reading API ---

export async function fetchReadingQueue(code: string): Promise<ReadingQueueResponse> {
  const res = await fetch(`${BASE}/${code}/reading/queue`, { credentials: "include" });
  if (!res.ok) throw new Error("Failed to fetch reading queue");
  return res.json();
}

export async function fetchReadingSentences(code: string, slug: string): Promise<ReadingSentencesResponse> {
  const res = await fetch(`${BASE}/${code}/reading/sentences/${encodeURIComponent(slug)}`, {
    credentials: "include",
  });
  if (!res.ok) throw new Error("Failed to fetch reading sentences");
  return res.json();
}

export async function postReadingRecord(
  code: string,
  body: ReadingRecordIn,
): Promise<ReadingRecordOut> {
  const res = await fetch(`${BASE}/${code}/reading/record`, {
    method: "POST",
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error("Failed to record reading");
  return res.json();
}

// --- Склад, повторение, слово дня ---------------------------------------------

export interface LangWordRow {
  slug: string;
  word: string;
  translation: string;
  example: string;
  ipa?: string;
  respelling?: string;
  pos: string;
  rank: number;
  cefr?: string;
  difficulty?: string;
  definition?: string;
  known: boolean;
  worked?: boolean;
  interval?: number;
  lang?: string;
  wh_state?: string;
  q_filled?: number;
  q_goal?: number;
  wh_stars?: number;
  diff?: number;
  difficulty_n?: number;
  n_sents?: number;
  sentences?: Array<{ en?: string; text?: string; ru?: string; translation?: string; quality_done?: boolean }>;
}

export interface WordOfDay {
  id: number;
  word: string;
  translation: string;
  example: string;
  rank: number;
  pos: string;
}

export async function fetchLanguageWarehouse(
  code: string,
  params?: { q?: string },
): Promise<LangWordRow[]> {
  const sp = new URLSearchParams();
  if (params?.q) sp.set("q", params.q);
  const qs = sp.toString();
  const res = await fetch(`${BASE}/${code}/warehouse${qs ? `?${qs}` : ""}`, { credentials: "include" });
  if (!res.ok) throw new Error("Failed to fetch warehouse");
  const data = await res.json();
  return Array.isArray(data) ? (data as LangWordRow[]) : [];
}

export interface LanguageWarehouseCards {
  cards: LangWordRow[];
  counts: { shelf: number; away: number; done: number; today: number };
}

export async function fetchLanguageWarehouseCards(
  code: string,
  params?: { state?: string; diff?: number; q?: string },
): Promise<LanguageWarehouseCards> {
  const sp = new URLSearchParams();
  if (params?.state) sp.set("state", params.state);
  if (params?.diff) sp.set("diff", String(params.diff));
  if (params?.q) sp.set("q", params.q);
  const qs = sp.toString();
  const res = await fetch(`${BASE}/${code}/warehouse/cards${qs ? `?${qs}` : ""}`, { credentials: "include" });
  if (!res.ok) throw new Error("Failed to fetch warehouse");
  const data = await res.json();
  const counts = data?.counts || {};
  return {
    cards: Array.isArray(data?.cards) ? (data.cards as LangWordRow[]) : [],
    counts: {
      shelf: Number(counts.shelf || 0),
      away: Number(counts.away || 0),
      done: Number(counts.done || 0),
      today: Number(counts.today || 0),
    },
  };
}

export async function postLanguageWarehouseMove(
  code: string,
  slug: string,
  state: string,
): Promise<{ ok: boolean; state: string; known: boolean }> {
  const res = await fetch(`${BASE}/${code}/warehouse/move`, {
    method: "POST",
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ slug, state }),
  });
  if (!res.ok) throw new Error("Failed to move card");
  return res.json();
}

export interface WarehouseAttemptOut {
  ok: boolean;
  filled: number;
  goal: number;
  gained: boolean;
  complete: boolean;
  stars: number;
  state: string;
  score: number;
}

export async function postLanguageWarehouseAttempt(
  code: string,
  body: { slug: string; score: number; goal?: number },
): Promise<WarehouseAttemptOut> {
  const res = await fetch(`${BASE}/${code}/warehouse/attempt`, {
    method: "POST",
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error("Failed to record quality");
  return res.json();
}

export async function fetchLanguageReview(code: string, limit?: number): Promise<LangWordRow[]> {
  const qs = limit ? `limit=${limit}` : "";
  const res = await fetch(`${BASE}/${code}/review${qs ? `?${qs}` : ""}`, { credentials: "include" });
  if (!res.ok) throw new Error("Failed to fetch review queue");
  const data = await res.json();
  return Array.isArray(data) ? (data as LangWordRow[]) : [];
}

export interface LanguageReviewGradeOut {
  ease: number;
  interval: number;
  reps: number;
  due: string | null;
  preview_days?: number;
}

export async function postLanguageReview(
  code: string,
  body: { slug: string; quality: number },
): Promise<LanguageReviewGradeOut> {
  const res = await fetch(`${BASE}/${code}/review`, {
    method: "POST",
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error("Failed to submit review");
  return res.json();
}

export async function fetchLanguageWordOfDay(code: string): Promise<WordOfDay> {
  const res = await fetch(`${BASE}/${code}/word-of-day`, { credentials: "include" });
  if (!res.ok) throw new Error("Failed to fetch word of day");
  return res.json();
}
// --- Отсеки языка (DE/FR/ES/IT): личные списки в прогрессе языка ---

export async function fetchLanguageLists(code: string): Promise<LanguageListRow[]> {
  const res = await fetch(`${BASE}/${code}/lists`, { credentials: "include" });
  if (!res.ok) return [];
  return (await res.json()) as LanguageListRow[];
}

export async function createLanguageList(code: string, name: string): Promise<LanguageListRow> {
  const res = await fetch(`${BASE}/${code}/lists`, {
    method: "POST",
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name }),
  });
  if (!res.ok) throw new Error("list create failed");
  return (await res.json()) as LanguageListRow;
}

export async function deleteLanguageList(code: string, listId: string): Promise<void> {
  const res = await fetch(`${BASE}/${code}/lists/${encodeURIComponent(listId)}`, {
    method: "DELETE",
    credentials: "include",
  });
  if (!res.ok) throw new Error("list delete failed");
}

export async function fetchLanguageListWords(code: string, listId: string): Promise<LanguageWord[]> {
  const res = await fetch(`${BASE}/${code}/lists/${encodeURIComponent(listId)}/words`, {
    credentials: "include",
  });
  if (!res.ok) return [];
  const body = (await res.json()) as { items?: LanguageWord[] };
  return body.items ?? [];
}

export async function addLanguageListWord(code: string, listId: string, slug: string): Promise<void> {
  const res = await fetch(`${BASE}/${code}/lists/${encodeURIComponent(listId)}/words`, {
    method: "POST",
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ slug }),
  });
  if (!res.ok) throw new Error("list add failed");
}

export async function removeLanguageListWord(
  code: string,
  listId: string,
  slug: string,
): Promise<void> {
  await fetch(`${BASE}/${code}/lists/${encodeURIComponent(listId)}/words/${encodeURIComponent(slug)}`, {
    method: "DELETE",
    credentials: "include",
  });
}
