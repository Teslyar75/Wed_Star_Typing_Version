/** Вкладка «Уроки» — та же разбивка на тематические уроки, что в «Мобильном модуле».
 *
 *  Иконки, названия, подсказки, порядок и фильтр по доступным разделам языка
 *  повторяют `LearnMenu` из MyLingoStar Mobile. Каждая карточка открывает
 *  соответствующий раздел «Стандартного варианта».
 */
import { t } from "../i18n";

export type LessonTarget =
  | "search"
  | "warehouse"
  | "books"
  | "grammar"
  | "verbs"
  | "phrasal"
  | "word_formation"
  | "cefr"
  | "frequency";

export type LessonItem = {
  id: string;
  icon: string;
  titleKey: string;
  hintKey: string;
  /** Подсказка для языков-плагинов (DE/ES/FR/IT), как в LearnMenu. */
  pluginHintKey?: string;
  section: string;
  target: LessonTarget;
};

/** Разделы английского отсека — как `available_sections` в `/api/languages`. */
export const EN_SECTIONS = [
  "words",
  "cefr",
  "frequency",
  "reading",
  "warehouse",
  "verbs",
  "phrasal",
  "word_formation",
  "books",
  "grammar",
];

/** Разделы языков-плагинов DE/ES/FR/IT. */
export const PLUGIN_SECTIONS = ["words", "cefr", "frequency", "reading", "grammar", "tables"];

/** Порядок, иконки, названия и подсказки — как в LearnMenu мобильного приложения. */
export const LESSONS: LessonItem[] = [
  {
    id: "search",
    icon: "🔍",
    titleKey: "en_lesson_search",
    hintKey: "en_lesson_search_hint",
    section: "words",
    target: "search",
  },
  {
    id: "warehouse",
    icon: "🗄️",
    titleKey: "en_lesson_warehouse",
    hintKey: "en_lesson_warehouse_hint",
    section: "warehouse",
    target: "warehouse",
  },
  {
    id: "books",
    icon: "📖",
    titleKey: "en_lesson_books",
    hintKey: "en_lesson_books_hint",
    section: "books",
    target: "books",
  },
  {
    id: "grammar",
    icon: "✍️",
    titleKey: "en_lesson_grammar",
    hintKey: "en_lesson_grammar_hint",
    section: "grammar",
    target: "grammar",
  },
  {
    id: "verbs",
    icon: "🔧",
    titleKey: "en_lesson_verbs",
    hintKey: "en_lesson_verbs_hint",
    section: "verbs",
    target: "verbs",
  },
  {
    id: "phrasal",
    icon: "🔗",
    titleKey: "en_lesson_phrasal",
    hintKey: "en_lesson_phrasal_hint",
    section: "phrasal",
    target: "phrasal",
  },
  {
    id: "word_formation",
    icon: "🧩",
    titleKey: "en_lesson_word_formation",
    hintKey: "en_lesson_word_formation_hint",
    section: "word_formation",
    target: "word_formation",
  },
  {
    id: "cefr",
    icon: "🎓",
    titleKey: "en_lesson_cefr",
    hintKey: "en_lesson_cefr_hint",
    pluginHintKey: "en_lesson_cefr_plugin_hint",
    section: "cefr",
    target: "cefr",
  },
  {
    id: "frequency",
    icon: "🔤",
    titleKey: "en_lesson_frequency",
    hintKey: "en_lesson_frequency_hint",
    pluginHintKey: "en_lesson_frequency_plugin_hint",
    section: "frequency",
    target: "frequency",
  },
];

/** Отфильтровать уроки по доступным разделам — та же логика, что в LearnMenu. */
export function visibleLessons(sections?: string[] | null): LessonItem[] {
  return LESSONS.filter((item) => {
    if (!sections) return true;
    if (item.id === "phrasal") {
      // Фразовые глаголы доступны, когда есть phrasal или verbs.
      return sections.includes("phrasal") || sections.includes("verbs");
    }
    if (item.id === "word_formation") {
      // Словообразование — рядом с глаголами/фразовыми.
      return (
        sections.includes("word_formation") ||
        sections.includes("verbs") ||
        sections.includes("phrasal")
      );
    }
    return !item.section || sections.includes(item.section);
  });
}

type Props = {
  sections?: string[] | null;
  onOpen: (target: LessonTarget) => void;
  className?: string;
};

export default function LessonsPage({ sections = null, onOpen, className = "" }: Props) {
  const items = visibleLessons(sections);
  const plugin = !!sections && !sections.includes("warehouse");
  return (
    <section
      className={`en-lessons${className ? ` ${className}` : ""}`}
      data-testid="lessons-page"
    >
      <p className="muted en-lessons-lead">{t("en_lessons_lead")}</p>
      <div className="en-lessons-list">
        {items.map((item) => (
          <button
            key={item.id}
            type="button"
            className="en-lesson-card"
            data-lesson-id={item.id}
            onClick={() => onOpen(item.target)}
          >
            <span className="en-lesson-icon" aria-hidden="true">
              {item.icon}
            </span>
            <span className="en-lesson-text">
              <strong className="en-lesson-title">{t(item.titleKey)}</strong>
              <span className="en-lesson-hint">
                {plugin && item.pluginHintKey ? t(item.pluginHintKey) : t(item.hintKey)}
              </span>
            </span>
            <span className="en-lesson-arrow" aria-hidden="true">
              →
            </span>
          </button>
        ))}
      </div>
    </section>
  );
}
