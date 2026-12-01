/** API клиент для раздела «ИНОСТРАННЫЕ ЯЗЫКИ». */
import type {
  LanguagePlugin,
  LanguageProfile,
  LanguageSetWordsResponse,
  LanguageCefrLevelsResponse,
  LanguageCefrWordsResponse,
  LanguageLookupResponse,
  LanguageKnownIn,
  LanguageKnownOut,
  LanguageGrammarLevel,
  LanguageGrammarLessonListResponse,
  LanguageGrammarLessonDetail,
  LanguageGrammarTable,
  LanguageGrammarCheckIn,
  LanguageGrammarCheckOut,
  LanguageWord,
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
}

export interface ReadingRecordIn {
  slug: string;
  score: number;
  sentence_index: number;
  total_sentences: number;
  self_rated: boolean;
}

export interface ReadingRecordOut {
  result: string;
  slot_key: string | null;
}

const BASE = "/api/languages";

export async function fetchLanguages(): Promise<LanguagePlugin[]> {
  const res = await fetch(`${BASE}`, { credentials: "include" });
  if (!res.ok) throw new Error("Failed to fetch languages");
  return res.json();
}

export async function fetchLanguageProfile(code: string): Promise<LanguageProfile> {
  const res = await fetch(`${BASE}/${code}`, { credentials: "include" });
  if (!res.ok) throw new Error("Failed to fetch language profile");
  return res.json();
}

export async function fetchLanguageSets(
  code: string,
): Promise<LanguageSetWordsResponse[]> {
  const res = await fetch(`${BASE}/${code}/sets`, { credentials: "include" });
  if (!res.ok) throw new Error("Failed to fetch language sets");
  return res.json();
}

export async function fetchLanguageSetWords(
  code: string,
  setId: string,
  params?: { q?: string; offset?: number; limit?: number },
): Promise<LanguageSetWordsResponse> {
  const sp = new URLSearchParams();
  if (params?.q) sp.set("q", params.q);
  if (params?.offset) sp.set("offset", String(params.offset));
  if (params?.limit) sp.set("limit", String(params.limit));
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
  params?: { q?: string; page?: number; page_size?: number },
): Promise<LanguageCefrWordsResponse> {
  const sp = new URLSearchParams();
  if (params?.q) sp.set("q", params.q);
  if (params?.page) sp.set("page", String(params.page));
  if (params?.page_size) sp.set("page_size", String(params.page_size));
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