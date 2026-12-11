/** Данные грамматики десктопа, пришедшие через /api/english/grammar. */

export type GrammarSource = "murphy" | "advanced";

export type GrammarLessonRow = {
  id: string;
  n: number | string;
  number?: number;
  level: string;
  module: string;
  title: string;
  en?: string;
  summary?: string;
  theory_count?: number;
  exercise_count?: number;
  source: GrammarSource;
};

export type GrammarIndex = {
  total: number;
  levels: string[];
  sources: { id: GrammarSource; total: number; levels: string[] }[];
  modules: {
    id: string;
    title: string;
    en?: string;
    about?: string;
    level?: string;
    source: GrammarSource;
  }[];
  lessons: GrammarLessonRow[];
};

export type GrammarExercise = {
  id: string;
  type: string;
  q: string;
  instruction?: string;
  options?: string[];
  a?: number | string | string[];
  why?: string;
  hint?: string;
  worked?: boolean;
};

export type GrammarTheory = {
  h?: string;
  p?: string;
  formula?: string;
  table?: { head?: string[]; columns?: string[]; rows?: string[][]; note?: string };
  table_ref?: string;
  table_title?: string;
};

export type GrammarLesson = {
  id: string;
  n: number | string;
  number?: number;
  source: GrammarSource;
  level: string;
  module: string;
  title: string;
  en?: string;
  summary?: string;
  can_do?: string[];
  attribution?: string;
  bridge?: string;
  trap_text?: string;
  theory?: GrammarTheory[];
  examples?: { en?: string; ru?: string }[];
  traps?: { bad?: string; good?: string; why?: string }[];
  exercises?: GrammarExercise[];
  vocabulary?: { word?: string; lemma?: string; ru?: string; translation?: string; pronunciation?: string; ipa?: string; respelling?: string }[];
  worked?: boolean;
};

export type GrammarCheck = {
  correct: boolean;
  score: number;
  feedback: string;
  correct_answer: string;
  answers: string[];
};
