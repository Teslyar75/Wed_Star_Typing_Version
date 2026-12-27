/** Типы для раздела «ИНОСТРАННЫЕ ЯЗЫКИ» (DE/FR/ES/IT). */

export type LangCode = "de" | "en" | "fr" | "es" | "it";

export type LangPage =
  | "overview"
  | "lessons"
  | "path"
  | "drills"
  | "sets"
  | "practice"
  | "reading"
  | "review"
  | "warehouse"
  | "book"
  | "lists"
  | "log"
  | "settings"
  | "grammar";

export interface LanguagePlugin {
  code: LangCode;
  name_target: string;
  name_native: string;
  flag_emoji: string;
  sections: string[];
  freq_sets: FreqSet[];
  cefr_levels: string[];
  /** Плашка языка: уровень по XP и заполнение — как в десктопном отсеке. */
  xp?: number;
  level?: string;
  started?: boolean;
  segments?: number;
  segments_total?: number;
}

export interface FreqSet {
  id: string;
  name_target: string;
  name_en: string;
  size: number;
  short_code: string;
}

export interface LanguageProfile {
  code: LangCode;
  name: string;
  native_name: string;
  flag: string;
  sections: string[];
  counts: {
    vocab: number;
    examples: number;
    levels: number;
    lessons: number;
    drills: number;
    tables: number;
  };
  glosses: {
    ru: number;
    en: number;
  };
  freq_sets?: FreqSet[];
}

export interface LanguageWord {
  id: number;
  slug: string;
  word: string;
  translation: string;
  ru: string;
  example: string;
  example_ru: string;
  ipa: string;
  respelling: string;
  pos: string;
  rank: number;
  cefr: string;
  difficulty: string;
  definition: string;
  notes: string[];
  guide: string;
  known: boolean;
  worked: boolean;
  wh_state: string;
  sentences: LanguageSentence[];
  sets: string[];
}

export interface LanguageSentence {
  en: string;
  text: string;
  ru: string;
  translation: string;
  context: string;
  context_ru: string;
}

/** Сводка частотного набора (ответ `GET /api/languages/{code}/sets`). */
export interface LanguageSetSummary {
  id: string;
  title: string;
  name: string;
  total: number;
  known: number;
  pct: number;
  unlocked: boolean;
  hint: string;
}

export interface LanguageSetWordsResponse {
  /** Счётчики разделов «Основной список / Знаю / Не знаю» (запрос с mark). */
  marks?: { main: number; known: number; unknown: number };
  set_id: string;
  total: number;
  offset: number;
  items: LanguageWord[];
  unlocked: boolean;
}

export interface LanguageCefrLevelsResponse {
  total: number;
  levels: LanguageCefrLevel[];
}

export interface LanguageCefrLevel {
  id: string;
  title: string;
  total: number;
  known: number;
  pct: number;
  unlocked: boolean;
}

export interface LanguageCefrWordsResponse {
  /** Счётчики разделов «Основной список / Знаю / Не знаю» (запрос с mark). */
  marks?: { main: number; known: number; unknown: number };
  level: string;
  title: string;
  total: number;
  known: number;
  page: number;
  pages: number;
  words: LanguageWord[];
  unlocked: boolean;
  block?: number;
  blocks?: number;
}

export type LanguageLookupResponse = LanguageWord;

export interface LanguageKnownIn {
  slug: string;
  known: boolean;
}

export interface LanguageKnownOut {
  ok: boolean;
  known: boolean;
  wh_state: string;
}

export interface LanguageGrammarLevel {
  id: string;
  title: string;
  order: number;
  lessons: number;
}

export interface LanguageGrammarLessonSummary {
  id: string;
  n: number;
  level: string;
  module: string;
  title: string;
  en: string;
  summary: string;
  theory_count: number;
  exercise_count: number;
  worked: boolean;
}

export interface LanguageGrammarLessonListResponse {
  total: number;
  levels: string[];
  lessons: LanguageGrammarLessonSummary[];
}

export interface LanguageGrammarTheoryBlock {
  p?: string;
  h?: string;
  table?: {
    head: string[];
    rows: string[][];
  };
}

export interface LanguageGrammarExample {
  en: string;
  ru: string;
}

export interface LanguageGrammarDrill {
  id: string;
  type: "choice" | "fill" | "reorder" | "transform";
  q: string;
  options: string[];
  a: string[];
  why: string;
  worked: boolean;
}

export interface LanguageGrammarLessonDetail {
  id: string;
  n: number;
  level: string;
  module: string;
  title: string;
  en: string;
  summary: string;
  theory_count: number;
  exercise_count: number;
  worked: boolean;
  can_do: string[];
  bridge: string;
  traps: { bad: string; good: string; why: string }[];
  theory: LanguageGrammarTheoryBlock[];
  examples: LanguageGrammarExample[];
  exercises: LanguageGrammarDrill[];
}

export interface LanguageGrammarTable {
  id: string;
  title: string;
  columns: string[];
  rows: string[][];
}

export interface LanguageGrammarCheckIn {
  lesson_id: string;
  drill_id: string;
  answer: string;
}

export interface LanguageGrammarCheckOut {
  correct: boolean;
  score: number;
  feedback: string;
  correct_answer: string;
  answers: string[];
}

export interface LanguageProgress {
  xp: { total: number; by_day: Record<string, number> };
  cards: Record<string, { interval: number; ease: number; due: number; known?: boolean }>;
  words: Record<string, boolean>;
  settings: {
    daily_goal: number;
    new_per_day: number;
    reviews_per_day: number;
    session_len: number;
    rate: number;
    speech_strictness: string;
    gloss_lang: string;
    autoplay: boolean;
    asr: boolean;
    self_assess: boolean;
    reverse: boolean;
    show_tr: boolean;
    xp_to_rank: boolean;
  };
  data: {
    xp: { total: number; by_day: Record<string, number> };
    best_streak: number;
  };
  attempts?: Array<{
    ts: number;
    slug: string;
    correct: boolean;
    mode: string;
    latency_ms: number;
    quality: number | null;
  }>;
  today?: { date: string; xp: number; goal: number };
}

export interface LanguageSettings {
  daily_goal: number;
  new_per_day: number;
  reviews_per_day: number;
  session_len: number;
  rate: number;
  speech_strictness: string;
  gloss_lang: string;
  autoplay: boolean;
  asr: boolean;
  self_assess: boolean;
  reverse: boolean;
  show_tr: boolean;
  xp_to_rank: boolean;
}

export interface ScannerWord {
  word: string;
  translation: string;
  example: string;
  example_ru: string;
  ipa: string;
  pos: string;
  rank: number;
}

export interface LanguageOverviewCourse {
  due: number;
  new_available: number;
  streak: number;
  best_streak: number;
  session_len: number;
}
/** Строка отсека языка: те же поля, что у английского `/lists`. */
export interface LanguageListRow {
  id: string;
  name: string;
  kind: "favorite" | "custom";
  count: number;
}
