/** Страница грамматики для иностранных языков (DE/FR/ES/IT) — разметка как у английской грамматики. */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { t } from "../i18n";
import type {
  LangCode,
  LanguageProfile,
  LanguageProgress,
  LanguageSettings,
  LanguageGrammarLessonSummary,
  LanguageGrammarLessonDetail,
  LanguageGrammarDrill,
  LanguageGrammarTheoryBlock,
} from "./types";
import {
  fetchGrammarLessons,
  fetchGrammarLessonDetail,
  fetchGrammarTables,
  postGrammarCheck,
} from "./api";

type Props = {
  lang: LangCode;
  profile: LanguageProfile;
  progress: LanguageProgress;
  settings: LanguageSettings | null;
  onBack: () => void;
};

type LevelMeta = {
  id: string;
  label: string;
  lessons: LessonMeta[];
};

type LessonMeta = {
  id: string;
  level: string;
  title: string;
  summary: string;
  completed: boolean;
  inProgress: boolean;
  worked: boolean;
};

type ExerciseState = {
  given: string;
  correct: boolean;
  checked: boolean;
  showHint: boolean;
};

function tr(key: string, ...args: (string | number)[]): string {
  return args.reduce<string>((text, value, i) => text.replace(`{${i}}`, String(value)), t(key));
}

function arr<T>(value: unknown): T[] {
  return Array.isArray(value) ? (value as T[]) : [];
}

/** Номер урока: 01, 02, … */
function lessonNumber(value: number | string | undefined): string {
  const digits = String(value ?? "").match(/(\d+)$/)?.[1] ?? String(value ?? "");
  return String(Number(digits) || 0).padStart(2, "0");
}

/** Проверка, является ли упражнение выбором варианта. */
function exerciseIsChoice(ex: LanguageGrammarDrill): boolean {
  return ex.type === "choice" || (!!ex.options?.length && ["choice", "identify", "match"].includes(ex.type));
}

function TheoryBlock({ block }: { block: LanguageGrammarTheoryBlock }) {
  return (
    <div className="gram-theory">
      {block.h ? <h4>{block.h}</h4> : null}
      {block.p ? <p>{block.p}</p> : null}
      {block.table ? (
        <div className="gram-table-wrap">
          <table className="gram-table">
            <thead>
              <tr>{block.table.head.map((cell, i) => <th key={i}>{cell}</th>)}</tr>
            </thead>
            <tbody>
              {block.table.rows.map((row, i) => (
                <tr key={i}>{row.map((cell, j) => <td key={j}>{cell}</td>)}</tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
    </div>
  );
}

export default function LanguagesGrammarPage({
  lang,
  progress,
  onBack,
}: Props) {
  // Levels / lessons data
  const [levels, setLevels] = useState<LevelMeta[]>([]);
  const [selectedLevel, setSelectedLevel] = useState<string>("");
  const [selectedLesson, setSelectedLesson] = useState<string>("");
  const [lessonData, setLessonData] = useState<LanguageGrammarLessonDetail | null>(null);
  const [bridge, setBridge] = useState<{
    title: string;
    what_you_will_learn: string;
    bridge_ru_de: string;
    trap: string;
  } | null>(null);
  const [loadingTables, setLoadingTables] = useState<string | null>(null);

  // Exercise states
  const [exerciseStates, setExerciseStates] = useState<Record<string, ExerciseState>>({});
  const [verdicts, setVerdicts] = useState<Record<string, { correct: boolean; correct_answer: string; feedback: string }>>({});
  const [showTheory, setShowTheory] = useState(false);

  // Word banks for reorder exercises (one per drill)
  const [wordBanks, setWordBanks] = useState<Record<string, { words: string[]; shuffled: string[]; used: string[] }>>({});

  // Load levels and lessons
  useEffect(() => {
    let cancelled = false;
    fetchGrammarLessons(lang)
      .then((data) => {
        if (!cancelled) {
          const grouped: Record<string, LessonMeta[]> = {};
          (data.lessons as LanguageGrammarLessonSummary[]).forEach((lesson) => {
            if (!grouped[lesson.level]) grouped[lesson.level] = [];
            const card = progress.cards?.[lesson.id];
            grouped[lesson.level].push({
              id: lesson.id,
              level: lesson.level,
              title: lesson.title,
              summary: lesson.summary || "",
              completed: card?.known || false,
              inProgress: !card?.known && (card?.due ?? Infinity) <= Date.now(),
              worked: card?.known || false,
            });
          });
          const levelOrder = ["A1", "A2", "B1", "B2", "C1", "C2"];
          const ordered = levelOrder
            .filter((l) => grouped[l])
            .map((l) => ({ id: l, label: l, lessons: grouped[l] }));
          setLevels(ordered);
          if (ordered.length && !selectedLevel) setSelectedLevel(ordered[0].id);
        }
      })
      .catch(console.error);
    return () => { cancelled = true; };
  }, [lang, progress.cards, selectedLevel]);

  // Load lesson detail
  const loadLesson = useCallback(async (lessonId: string) => {
    try {
      const lesson = await fetchGrammarLessonDetail(lang, lessonId);
      setLessonData(lesson);
      setBridge(null);
      // Reset exercise states for new lesson
      const initialStates: Record<string, ExerciseState> = {};
      lesson.exercises?.forEach((ex) => {
        initialStates[ex.id] = { given: "", correct: false, checked: false, showHint: false };
      });
      setExerciseStates(initialStates);
      setShowTheory(false);
    } catch (e) {
      console.error(e);
    }
  }, [lang]);

  useEffect(() => {
    if (selectedLesson) {
      loadLesson(selectedLesson);
    }
  }, [selectedLesson, loadLesson]);

  // Lazy load tables
  const loadTable = async (tableRef: string) => {
    if (loadingTables === tableRef) return;
    setLoadingTables(tableRef);
    try {
      const tables = await fetchGrammarTables(lang, selectedLevel);
      const table = tables.find((t) => t.id === tableRef);
      if (table && lessonData) {
        setLessonData((prev) => {
          if (!prev) return prev;
          return {
            ...prev,
            theory: prev.theory.map((block) =>
              block.table && block.table.head.length === 0 && block.h === table.title
                ? { ...block, table: { head: table.columns, rows: table.rows } }
                : block
            ),
          };
        });
      }
    } catch (e) {
      console.error(e);
    } finally {
      setLoadingTables(null);
    }
  };

  // Exercise answer checking
  const checkAnswer = async (drill: LanguageGrammarDrill, answer: string) => {
    const drillId = drill.id;
    setExerciseStates((prev) => ({
      ...prev,
      [drillId]: { ...prev[drillId], given: answer, checked: true },
    }));

    try {
      const result = await postGrammarCheck(lang, {
        lesson_id: selectedLesson,
        drill_id: drillId,
        answer,
      });

      const isCorrect = result.correct;
      setExerciseStates((prev) => ({
        ...prev,
        [drillId]: { ...prev[drillId], correct: isCorrect },
      }));
      setVerdicts((prev) => ({
        ...prev,
        [drillId]: {
          correct: result.correct,
          correct_answer: result.correct_answer,
          feedback: result.feedback,
        },
      }));

      return result;
    } catch (e) {
      console.error(e);
      return { correct: false, feedback: t("en_gram_check"), correct_answer: "", answers: [] };
    }
  };

  // Handle choice exercise
  const handleChoice = (drill: LanguageGrammarDrill, option: string) => {
    checkAnswer(drill, option);
  };

  // Handle fill exercise
  const handleFill = (drill: LanguageGrammarDrill, value: string) => {
    setExerciseStates((prev) => ({
      ...prev,
      [drill.id]: { ...prev[drill.id], given: value },
    }));
  };

  const handleFillSubmit = (drill: LanguageGrammarDrill, value: string) => {
    if (value.trim()) checkAnswer(drill, value);
  };

  // Initialize word banks for all reorder exercises in current lesson
  useEffect(() => {
    if (!lessonData?.exercises) return;
    const reorderDrills = lessonData.exercises.filter((ex) => ex.type === "reorder");
    if (reorderDrills.length === 0) return;

    const newBanks: Record<string, { words: string[]; shuffled: string[]; used: string[] }> = {};
    for (const drill of reorderDrills) {
      const answer = drill.a?.[0] || "";
      const words = answer.split(/\s+/).filter((w) => w.length > 0);
      if (words.length > 0) {
        const seed = drill.id.split("").reduce((a, c) => a + c.charCodeAt(0), 0);
        const rng = mulberry32(seed);
        const shuffled = [...words].sort(() => rng() - 0.5);
        newBanks[drill.id] = { words, shuffled, used: [] };
      }
    }
    setWordBanks(newBanks);
  }, [lessonData?.exercises]);

  const getWordBank = (drillId: string) => wordBanks[drillId];

  const handleWordClick = (drill: LanguageGrammarDrill, word: string) => {
    const bank = wordBanks[drill.id];
    if (!bank) return;
    const newUsed = [...bank.used, word];
    const newShuffled = bank.shuffled.filter((w) => w !== word);
    setWordBanks((prev) => ({ ...prev, [drill.id]: { ...bank, used: newUsed, shuffled: newShuffled } }));
    setExerciseStates((prev) => ({
      ...prev,
      [drill.id]: { ...prev[drill.id], given: newUsed.join(" ") },
    }));
  };

  const handleWordUnclick = (drill: LanguageGrammarDrill, word: string) => {
    const bank = wordBanks[drill.id];
    if (!bank) return;
    const newUsed = bank.used.filter((w) => w !== word);
    const seed = drill.id.split("").reduce((a, c) => a + c.charCodeAt(0), 0);
    const rng = mulberry32(seed);
    const allWords = [...newUsed, word];
    const shuffled = allWords.sort(() => rng() - 0.5).filter((w) => !newUsed.includes(w));
    setWordBanks((prev) => ({ ...prev, [drill.id]: { ...bank, used: newUsed, shuffled } }));
    setExerciseStates((prev) => ({
      ...prev,
      [drill.id]: { ...prev[drill.id], given: newUsed.join(" ") },
    }));
  };

  const handleReorderSubmit = (drill: LanguageGrammarDrill) => {
    const bank = wordBanks[drill.id];
    if (bank?.used.length) {
      checkAnswer(drill, bank.used.join(" "));
    }
  };

  // Navigation helpers
  const visibleRows = useMemo(() => {
    const rows: LessonMeta[] = [];
    for (const level of levels) {
      for (const lesson of level.lessons) {
        if (!selectedLevel || lesson.level.toUpperCase() === selectedLevel.toUpperCase()) {
          rows.push(lesson);
        }
      }
    }
    return rows;
  }, [levels, selectedLevel]);

  const currentPos = visibleRows.findIndex((row) => row.id === selectedLesson);
  const prev = currentPos > 0 ? visibleRows[currentPos - 1] : null;
  const next = currentPos >= 0 && currentPos < visibleRows.length - 1 ? visibleRows[currentPos + 1] : null;

  const restart = () => {
    if (!lessonData) return;
    setExerciseStates((prev) => {
      const next: Record<string, ExerciseState> = {};
      for (const ex of arr<LanguageGrammarDrill>(lessonData.exercises)) {
        next[ex.id] = { given: "", correct: false, checked: false, showHint: false };
      }
      return next;
    });
    setBridge(null);
  };

  const showTheoryHandler = () => {
    setShowTheory(true);
  };

  /* «ЭКРАН»: только контент урока, без навигации и списка.
     Выход — кнопка, Esc или O. */
  const [focusMode, setFocusMode] = useState(false);
  const [menuOpen, setMenuOpen] = useState(true);
  useEffect(() => {
    if (!focusMode) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" || e.key.toLowerCase() === "o" || e.key.toLowerCase() === "щ") {
        e.preventDefault();
        e.stopPropagation();
        setFocusMode(false);
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [focusMode]);

  const exercises = arr<LanguageGrammarDrill>(lessonData?.exercises);
  const answered = exercises.filter((ex) => exerciseStates[ex.id]?.checked).length;
  const correct = exercises.filter((ex) => exerciseStates[ex.id]?.correct).length;

  const grouped = useMemo(() => {
    const byLevel = new Map<string, LessonMeta[]>();
    for (const row of visibleRows) {
      const key = row.level;
      if (!byLevel.has(key)) byLevel.set(key, []);
      byLevel.get(key)?.push(row);
    }
    return [...byLevel.entries()];
  }, [visibleRows]);

  // Render lesson list (sidebar) when no lesson selected
  if (!lessonData) {
    return (
      <div className={`lang-grammar${menuOpen ? "" : " is-menu-closed"}`} data-testid="lang-grammar">
        <div className="gram-toolbar">
          <button
            type="button"
            className={`hud-btn gram-burger${menuOpen ? " on" : ""}`}
            data-gram-burger
            aria-pressed={menuOpen}
            aria-label={t("en_gram_lessons")}
            title={t("en_gram_lessons")}
            onClick={() => setMenuOpen((open) => !open)}
          >
            ☰
          </button>
          <div className="gram-level-tabs">
            {levels.map((lv) => (
              <button
                key={lv.id}
                type="button"
                className={`hud-btn gram-level ${selectedLevel === lv.id ? "on" : ""}`}
                data-gram-level={lv.id}
                onClick={() => setSelectedLevel(lv.id)}
              >
                {lv.id.toUpperCase()}
              </button>
            ))}
          </div>
          <button
            type="button"
            className="hud-btn gram-screen-btn"
            data-gram-screen
            aria-pressed={focusMode}
            onClick={() => setFocusMode((on) => !on)}
            title={t("en_gram_screen_hint")}
          >
            {focusMode ? t("en_gram_screen_exit") : t("en_gram_screen")}
          </button>
          <button
            type="button"
            className="hud-btn"
            onClick={onBack}
          >
            ← {t("back")}
          </button>
        </div>

        <div className="gram-grid">
          <aside className="gram-sidebar">
            <div className="inst-panel gram-list" tabIndex={0}>
              <h3>{t("en_gram_lessons")}</h3>
              {!visibleRows.length ? (
                <p className="muted gram-empty-list">{t("en_gram_empty")}</p>
              ) : null}
              {grouped.map(([levelId, items]) => (
                <section className="gram-module" key={levelId}>
                  <h4>{levelId}</h4>
                  {items.map((row) => {
                    const position = visibleRows.findIndex((item) => item.id === row.id) + 1;
                    return (
                      <button
                        type="button"
                        key={row.id}
                        data-gram-lesson={row.id}
                        className={`gram-lesson ${selectedLesson === row.id ? "on" : ""} ${row.worked ? "done" : ""}`}
                        onClick={() => void setSelectedLesson(row.id)}
                      >
                        <span className="gram-num">{lessonNumber(row.id)}</span>
                        <span className="gram-row-body">
                          <span className="gram-row-title">{row.title}</span>
                          <span className="gram-row-meta">{tr("en_gram_lesson_of", position, visibleRows.length)}</span>
                        </span>
                        {row.worked ? <span className="gram-done">✓</span> : null}
                      </button>
                    );
                  })}
                </section>
              ))}
            </div>
          </aside>

          <section className="gram-work" data-gram-work tabIndex={0}>
            <div className="inst-panel gram-empty">
              {t("en_gram_choose_lesson")}
            </div>
          </section>
        </div>
      </div>
    );
  }

  // Render lesson view
  return (
    <div className={`lang-grammar${focusMode ? " is-focus" : ""}${menuOpen ? "" : " is-menu-closed"}`} data-testid="lang-grammar-lesson">
      <div className="gram-toolbar">
        <button
          type="button"
          className={`hud-btn gram-burger${menuOpen ? " on" : ""}`}
          data-gram-burger
          aria-pressed={menuOpen}
          aria-label={t("en_gram_lessons")}
          title={t("en_gram_lessons")}
          onClick={() => setMenuOpen((open) => !open)}
        >
          ☰
        </button>
        <div className="gram-level-tabs">
          {levels.map((lv) => (
            <button
              key={lv.id}
              type="button"
              className={`hud-btn gram-level ${selectedLevel === lv.id ? "on" : ""}`}
              data-gram-level={lv.id}
              onClick={() => setSelectedLevel(lv.id)}
            >
              {lv.id.toUpperCase()}
            </button>
          ))}
        </div>
        <button
          type="button"
          className="hud-btn gram-screen-btn"
          data-gram-screen
          aria-pressed={focusMode}
          onClick={() => setFocusMode((on) => !on)}
          title={t("en_gram_screen_hint")}
        >
          {focusMode ? t("en_gram_screen_exit") : t("en_gram_screen")}
        </button>
        <button
          type="button"
          className="hud-btn"
          onClick={onBack}
        >
          ← {t("back")}
        </button>
      </div>

      <div className="gram-grid">
        <aside className="gram-sidebar">
          <div className="inst-panel gram-list" tabIndex={0}>
            <h3>{t("en_gram_lessons")}</h3>
            {grouped.map(([levelId, items]) => (
              <section className="gram-module" key={levelId}>
                <h4>{levelId}</h4>
                {items.map((row) => {
                  const position = visibleRows.findIndex((item) => item.id === row.id) + 1;
                  return (
                    <button
                      type="button"
                      key={row.id}
                      data-gram-lesson={row.id}
                      className={`gram-lesson ${selectedLesson === row.id ? "on" : ""} ${row.worked ? "done" : ""}`}
                      onClick={() => void setSelectedLesson(row.id)}
                    >
                      <span className="gram-num">{lessonNumber(row.id)}</span>
                      <span className="gram-row-body">
                        <span className="gram-row-title">{row.title}</span>
                        <span className="gram-row-meta">{tr("en_gram_lesson_of", position, visibleRows.length)}</span>
                      </span>
                      {row.worked ? <span className="gram-done">✓</span> : null}
                    </button>
                  );
                })}
              </section>
            ))}
          </div>
        </aside>

        <section className="gram-work" data-gram-work>
          <article className="inst-panel gram-card gram-head-card">
            <div className="gram-head-row">
              <span className="gram-big-num">{lessonNumber(lessonData.n ?? lessonData.id)}</span>
              <div className="gram-head-text">
                <h2>{lessonData.title}</h2>
                {lessonData.en ? <p className="gram-en">{lessonData.en}</p> : null}
              </div>
              <span className="gram-level-badge">{String(lessonData.level).toUpperCase()}</span>
            </div>
            {lessonData.summary ? <p className="gram-summary">{lessonData.summary}</p> : null}
            <div className="gram-actions">
              <button type="button" className="hud-btn" data-gram-rule onClick={showTheoryHandler}>
                {t("en_gram_rule")}
              </button>
              <button
                type="button"
                className="hud-btn"
                disabled={!prev}
                onClick={() => prev && void setSelectedLesson(prev.id)}
              >
                {t("en_gram_prev")}
              </button>
              <button
                type="button"
                className="hud-btn"
                disabled={!next}
                onClick={() => next && void setSelectedLesson(next.id)}
              >
                {t("en_gram_next")}
              </button>
              <button type="button" className="hud-btn" data-gram-restart onClick={restart}>
                {t("en_gram_restart")}
              </button>
              {lessonData.worked ? <span className="gram-done-label">✓ {t("en_gram_done")}</span> : null}
            </div>
          </article>

          {arr<string>(lessonData.can_do).length ? (
            <div className="inst-panel gram-card">
              <h3 className="gram-card-title">{t("en_gram_goal")}</h3>
              <ul className="gram-goals">
                {arr<string>(lessonData.can_do).map((goal, i) => <li key={i}>▸ {goal}</li>)}
              </ul>
            </div>
          ) : null}

          {showTheory && (
            <div className="inst-panel gram-card gram-rules">
              <h3 className="gram-card-title">{t("en_gram_rules")}</h3>
              {arr<LanguageGrammarTheoryBlock>(lessonData.theory).map((block, i) => (
                <TheoryBlock key={i} block={block} />
              ))}
            </div>
          )}

          {arr<{ en?: string; ru?: string }>(lessonData.examples).length ? (
            <div className="inst-panel gram-card">
              <h3 className="gram-card-title">{t("en_gram_examples")}</h3>
              {arr<{ en?: string; ru?: string }>(lessonData.examples).map((row, i) => (
                <div className="gram-example" key={i}>
                  <span className="gram-example-en">{row.en}</span>
                  {row.ru ? <span className="muted">{row.ru}</span> : null}
                </div>
              ))}
            </div>
          ) : null}

          {arr<{ bad?: string; good?: string; why?: string }>(lessonData.traps).length ? (
            <div className="inst-panel gram-card">
              <h3 className="gram-card-title">{t("en_gram_traps")}</h3>
              {arr<{ bad?: string; good?: string; why?: string }>(lessonData.traps).map((row, i) => (
                <div className="gram-trap" key={i}>
                  {row.bad ? <span className="bad">✕ {row.bad}</span> : null}
                  {row.good ? <span className="ok">✓ {row.good}</span> : null}
                  {row.why ? <span className="muted">{row.why}</span> : null}
                </div>
              ))}
            </div>
          ) : null}

          {exercises.length ? (
            <div className="gram-exercises">
              <div className="gram-ex-head">
                <h3>{t("en_gram_exercises")}</h3>
                <span className="muted">{tr("en_gram_score", correct, exercises.length)}</span>
              </div>
              {exercises.map((ex, i) => {
                const state = exerciseStates[ex.id];
                const isReorder = ex.type === "reorder";
                const isFill = ex.type === "fill";
                const choice = exerciseIsChoice(ex);
                const options = arr<string>(ex.options);
                const value = state?.given ?? "";
                const verdict = verdicts[ex.id];

                return (
                  <article className="inst-panel gram-exercise" key={ex.id} data-gram-drill={ex.id}>
                    <div className="gram-ex-top">
                      <span className="gram-ex-num">{i + 1}.</span>
                      <p>{ex.q}</p>
                    </div>
                    {ex.why && !choice ? <p className="muted gram-instruction">{ex.why}</p> : null}
                    {choice ? (
                      <div className="gram-options">
                        {options.map((option, j) => (
                          <button
                            key={j}
                            type="button"
                            className={`gram-option ${verdict && j === Number(ex.a) ? "right" : ""} ${verdict && !verdict.correct && option === value ? "wrong" : ""}`}
                            disabled={!!state?.checked}
                            onClick={() => {
                              setExerciseStates((prev) => ({
                                ...prev,
                                [ex.id]: { ...prev[ex.id], given: option },
                              }));
                              void handleChoice(ex, option);
                            }}
                          >
                            <span>{j + 1}</span> {option}
                          </button>
                        ))}
                      </div>
                    ) : (
                      <form
                        className="gram-answer-row"
                        onSubmit={(event) => {
                          event.preventDefault();
                          void handleFillSubmit(ex, value);
                        }}
                      >
                        <input
                          className="gram-answer"
                          value={value}
                          disabled={!!state?.checked}
                          onChange={(event) =>
                            setExerciseStates((prev) => ({
                              ...prev,
                              [ex.id]: { ...prev[ex.id], given: event.target.value },
                            }))
                          }
                          aria-label={ex.q}
                        />
                        <button
                          className="hud-btn"
                          type="submit"
                          disabled={!!state?.checked || !value.trim()}
                        >
                          {t("en_gram_check")}
                        </button>
                      </form>
                    )}
                    {isReorder && (
                      <>
                        <div className="lang-word-bank">
                          {getWordBank(ex.id)?.shuffled.map((w, j) => (
                            <button key={j} type="button" className="hud-btn lang-word-bank-item" onClick={() => handleWordClick(ex, w)}>
                              {w}
                            </button>
                          ))}
                          {getWordBank(ex.id)?.used.map((w, j) => (
                            <button key={j} type="button" className="hud-btn lang-word-bank-item used" onClick={() => handleWordUnclick(ex, w)}>
                              {w}
                            </button>
                          ))}
                        </div>
                        <div className="lang-reorder-result">{getWordBank(ex.id)?.used.join(" ")}</div>
                        <button
                          type="button"
                          className="hud-btn amber"
                          onClick={() => getWordBank(ex.id)?.used.length && handleReorderSubmit(ex)}
                          disabled={!getWordBank(ex.id)?.used.length}
                        >
                          {t("en_gram_check")}
                        </button>
                      </>
                    )}
                    {!verdict && (
                      <>
                        <button type="button" className="hud-btn" onClick={() => setExerciseStates((prev) => ({
                          ...prev,
                          [ex.id]: { ...prev[ex.id], showHint: true },
                        }))}>
                          {t("en_gram_rule")}
                        </button>
                        {state?.showHint && (
                          <div className="lang-exercise-hint">{ex.why || t("hint_unavailable")}</div>
                        )}
                      </>
                    )}
                    {verdict && verdict.correct && (
                      <>
                        <div className="lang-exercise-feedback correct">{t("en_gram_correct")} — {ex.why}</div>
                        <p className={`gram-verdict ok`}>{t("en_gram_correct")}</p>
                      </>
                    )}
                    {verdict && !verdict.correct && (
                      <>
                        <div className="lang-exercise-feedback wrong">
                          {t("en_gram_wrong")} — {tr("en_gram_answer", verdict.correct_answer ?? "")}: {ex.a?.[0]} — {ex.why}
                        </div>
                        <p className={`gram-verdict bad`}>
                          {t("en_gram_wrong")} · {tr("en_gram_answer", verdict.correct_answer ?? "")} · {verdict.feedback}
                        </p>
                      </>
                    )}
                  </article>
                );
              })}
              {answered === exercises.length && exercises.length > 0 ? (
                <p className={`gram-finish ${correct * 5 >= exercises.length * 4 ? "ok" : "again"}`}>
                  {tr(
                    correct * 5 >= exercises.length * 4 ? "en_gram_passed" : "en_gram_again",
                    correct,
                    exercises.length,
                  )}
                </p>
              ) : null}
            </div>
          ) : null}
        </section>
      </div>
    </div>
  );
}

// Deterministic PRNG for word bank shuffle
function mulberry32(a: number) {
  return function () {
    let t = (a += 0x6d2b79f5);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
