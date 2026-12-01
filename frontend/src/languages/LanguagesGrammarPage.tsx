/** Страница грамматики для иностранных языков (DE/FR/ES/IT) — вкладки вместо скролла. */
import { useCallback, useEffect, useState } from "react";
import { t } from "../i18n";
import type {
  LanguageProfile,
  LanguageProgress,
  LanguageSettings,
  LanguageGrammarLessonSummary,
  LanguageGrammarLessonDetail,
  LanguageGrammarDrill,
} from "./types";
import {
  fetchGrammarLessons,
  fetchGrammarLessonDetail,
  fetchGrammarTables,
  postGrammarCheck,
} from "./api";

type Props = {
  lang: "de" | "fr" | "es" | "it";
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

type TopTab = "levels" | "lesson" | "selfcheck";
type LessonTab = "theory" | "exercises" | "bridge";

type ExerciseState = {
  given: string;
  correct: boolean;
  checked: boolean;
  showHint: boolean;
};

export default function LanguagesGrammarPage({
  lang,
  progress,
  onBack,
}: Props) {
  // Top-level tabs state
  const [topTab, setTopTab] = useState<TopTab>("levels");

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

  // Lesson sub-tabs
  const [lessonTab, setLessonTab] = useState<LessonTab>("theory");

  // Exercise states
  const [exerciseStates, setExerciseStates] = useState<Record<string, ExerciseState>>({});
  const [showTheorySidebar, setShowTheorySidebar] = useState(false);

  // Self-check state
  const [selfCheckDrills, setSelfCheckDrills] = useState<LanguageGrammarDrill[]>([]);
  const [selfCheckIndex, setSelfCheckIndex] = useState(0);
  const [selfCheckAnswers, setSelfCheckAnswers] = useState<Record<string, ExerciseState>>({});
  const [selfCheckComplete, setSelfCheckComplete] = useState(false);
  const [selfCheckScore, setSelfCheckScore] = useState<{ correct: number; total: number }>({ correct: 0, total: 0 });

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
      setLessonTab("theory");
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

      // Update progress if lesson passed
      if (isCorrect) {
        // Check if all exercises in lesson are correct
        const allExercises = lessonData?.exercises ?? [];
        const allCorrect = allExercises.every((ex) => {
          if (ex.id === drillId) return true;
          return exerciseStates[ex.id]?.correct === true;
        });

        if (allCorrect && lessonData && !progress.cards?.[lessonData.id]?.known) {
          // Mark lesson as worked (would need backend call in real implementation)
          // For now just update local state
        }
      }

      return result;
    } catch (e) {
      console.error(e);
      return { correct: false, feedback: t("check_error"), correct_answer: "", answers: [] };
    }
  };

  // Handle choice exercise
  const handleChoice = (drill: LanguageGrammarDrill, option: string) => {
    checkAnswer(drill, option);
  };

  // Handle fill exercise
  const handleFill = (drill: LanguageGrammarDrill, value: string) => {
    // Don't auto-check on every keystroke, only on blur or Enter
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

  // Handle reorder exercise - word bank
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
    // Re-add to shuffled in deterministic position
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

  // Self-check functionality
  const startSelfCheck = async () => {
    // Collect exercises from completed lessons across all levels
    const completedLessonIds = Object.entries(progress.cards ?? {})
      .filter(([, card]) => card.known)
      .map(([id]) => id);

    if (completedLessonIds.length === 0) return;

    // Load exercises from completed lessons (simplified - load first 12)
    const drills: LanguageGrammarDrill[] = [];
    for (const lessonId of completedLessonIds.slice(0, 6)) {
      try {
        const lesson = await fetchGrammarLessonDetail(lang, lessonId);
        drills.push(...(lesson.exercises ?? []));
        if (drills.length >= 12) break;
      } catch (e) {
        console.error(e);
      }
    }

    // Shuffle and take 12
    const seed = Date.now();
    const rng = mulberry32(seed);
    const shuffled = [...drills].sort(() => rng() - 0.5).slice(0, 12);

    const initialStates: Record<string, ExerciseState> = {};
    shuffled.forEach((ex) => {
      initialStates[ex.id] = { given: "", correct: false, checked: false, showHint: false };
    });

    setSelfCheckDrills(shuffled);
    setSelfCheckAnswers(initialStates);
    setSelfCheckIndex(0);
    setSelfCheckComplete(false);
    setSelfCheckScore({ correct: 0, total: 0 });
    setTopTab("selfcheck");
  };

  const checkSelfAnswer = async (drill: LanguageGrammarDrill, answer: string) => {
    setSelfCheckAnswers((prev) => ({
      ...prev,
      [drill.id]: { ...prev[drill.id], given: answer, checked: true },
    }));

    try {
      const result = await postGrammarCheck(lang, {
        lesson_id: drill.id.split("-")[0], // Approximate lesson ID
        drill_id: drill.id,
        answer,
      });

      setSelfCheckAnswers((prev) => ({
        ...prev,
        [drill.id]: { ...prev[drill.id], correct: result.correct },
      }));

      if (result.correct) {
        setSelfCheckScore((prev) => ({ ...prev, correct: prev.correct + 1 }));
      }
      setSelfCheckScore((prev) => ({ ...prev, total: prev.total + 1 }));
    } catch (e) {
      console.error(e);
    }
  };

  const nextSelfCheck = () => {
    if (selfCheckIndex < selfCheckDrills.length - 1) {
      setSelfCheckIndex((i) => i + 1);
    } else {
      setSelfCheckComplete(true);
    }
  };

  const prevSelfCheck = () => {
    if (selfCheckIndex > 0) {
      setSelfCheckIndex((i) => i - 1);
    }
  };

  // Navigation handlers
  const selectLesson = (lessonId: string) => {
    setSelectedLesson(lessonId);
    setTopTab("lesson");
  };

  const goToBridge = () => {
    if (selectedLesson) setLessonTab("bridge");
  };

  const backToLevels = () => {
    setTopTab("levels");
    setSelectedLesson("");
    setLessonData(null);
    setBridge(null);
  };

  const backToLesson = () => {
    setLessonTab("exercises");
  };

  // Render level/lesson selection view
  if (topTab === "levels") {
    return (
      <div className="lang-grammar" data-testid="lang-grammar">
        <div className="lang-grammar-header">
          <button type="button" className="hud-btn" onClick={onBack}>
            ← {t("back")}
          </button>
          <h2>{t("grammar")}</h2>
        </div>

        <div className="lang-grammar-tabs">
          <button
            type="button"
            className={`hud-btn ${topTab === "levels" ? "amber" : ""}`}
            onClick={() => setTopTab("levels")}
          >
            {t("grammar_tab_levels")}
          </button>
          <button
            type="button"
            className="hud-btn"
            onClick={startSelfCheck}
            disabled={Object.values(progress.cards ?? {}).filter((c) => c.known).length === 0}
          >
            {t("grammar_tab_selfcheck")}
          </button>
        </div>

        <div className="lang-grammar-levels">
          {levels.map((level) => (
            <section key={level.id} className="lang-grammar-level">
              <h3 className="lang-level-title">
                {level.label}
                <span className="muted lang-level-progress">
                  {level.lessons.filter((l) => l.worked).length} / {level.lessons.length}
                </span>
              </h3>
              <div className="lang-lesson-grid">
                {level.lessons.map((lesson) => (
                  <button
                    key={lesson.id}
                    type="button"
                    className={`lang-lesson-card ${lesson.worked ? "done" : lesson.inProgress ? "active" : ""}`}
                    onClick={() => selectLesson(lesson.id)}
                  >
                    <div className="lang-lesson-code">{lesson.id}</div>
                    <div className="lang-lesson-title">{lesson.title}</div>
                    <div className="muted lang-lesson-summary">{lesson.summary}</div>
                    {lesson.worked && <span className="lang-lesson-badge">{t("completed")}</span>}
                    {lesson.inProgress && <span className="lang-lesson-badge active">{t("in_progress")}</span>}
                  </button>
                ))}
              </div>
            </section>
          ))}
        </div>
      </div>
    );
  }

  // Render self-check view
  if (topTab === "selfcheck") {
    const currentDrill = selfCheckDrills[selfCheckIndex];
    const currentState = selfCheckAnswers[currentDrill?.id];
    const isLast = selfCheckIndex === selfCheckDrills.length - 1;

    if (selfCheckComplete) {
      return (
        <div className="lang-grammar" data-testid="lang-grammar-selfcheck-result">
          <div className="lang-grammar-header">
            <button type="button" className="hud-btn" onClick={backToLevels}>← {t("back")}</button>
            <h2>{t("grammar_selfcheck_done")}</h2>
          </div>
          <div className="lang-selfcheck-result">
            <p className="lang-selfcheck-score">
              {t("grammar_selfcheck_score")}: {selfCheckScore.correct} / {selfCheckScore.total}
            </p>
            <p className="muted">{t("grammar_selfcheck_no_grade")}</p>
            <button type="button" className="hud-btn amber" onClick={backToLevels}>
              {t("back_to_levels")}
            </button>
          </div>
        </div>
      );
    }

    if (!currentDrill) {
      return (
        <div className="lang-grammar">
          <div className="lang-grammar-header">
            <button type="button" className="hud-btn" onClick={backToLevels}>← {t("back")}</button>
            <h2>{t("grammar_selfcheck")}</h2>
          </div>
          <div className="lang-loading">{t("loading")}…</div>
        </div>
      );
    }

    return (
      <div className="lang-grammar" data-testid="lang-grammar-selfcheck">
        <div className="lang-grammar-header">
          <button type="button" className="hud-btn" onClick={backToLevels}>← {t("back")}</button>
          <h2>{t("grammar_selfcheck")}</h2>
          <div className="lang-selfcheck-progress">
            {selfCheckIndex + 1} / {selfCheckDrills.length}
          </div>
        </div>

        <div className="lang-selfcheck-exercise">
          <div className="lang-exercise-prompt">{currentDrill.q}</div>

          {currentDrill.type === "choice" && currentDrill.options?.map((opt, j) => (
            <button
              key={j}
              type="button"
              className={`hud-btn lang-exercise-option ${currentState?.checked && currentState.given === opt ? (currentState.correct ? "correct" : "wrong") : ""}`}
              onClick={() => !currentState?.checked && checkSelfAnswer(currentDrill, opt)}
              disabled={currentState?.checked}
            >
              {opt}
            </button>
          ))}

          {currentDrill.type === "fill" && (
            <input
              type="text"
              className="hud-input"
              placeholder={t("type_answer")}
              value={currentState?.given || ""}
              onChange={(e) => setSelfCheckAnswers((prev) => ({ ...prev, [currentDrill.id]: { ...prev[currentDrill.id], given: e.target.value } }))}
              onBlur={() => currentState?.given && checkSelfAnswer(currentDrill, currentState.given)}
              onKeyDown={(e) => e.key === "Enter" && currentState?.given && checkSelfAnswer(currentDrill, currentState.given)}
              disabled={currentState?.checked}
            />
          )}

          {currentDrill.type === "reorder" && (
            <>
              <div className="lang-word-bank">
                {getWordBank(currentDrill.id)?.shuffled.map((w, i) => (
                  <button key={i} type="button" className="hud-btn lang-word-bank-item" onClick={() => handleWordClick(currentDrill, w)}>
                    {w}
                  </button>
                ))}
                {getWordBank(currentDrill.id)?.used.map((w, i) => (
                  <button key={i} type="button" className="hud-btn lang-word-bank-item used" onClick={() => handleWordUnclick(currentDrill, w)}>
                    {w}
                  </button>
                ))}
              </div>
              <div className="lang-reorder-result">{getWordBank(currentDrill.id)?.used.join(" ")}</div>
              <button
                type="button"
                className="hud-btn amber"
                onClick={() => getWordBank(currentDrill.id)?.used.length && checkSelfAnswer(currentDrill, getWordBank(currentDrill.id)!.used.join(" "))}
                disabled={!getWordBank(currentDrill.id)?.used.length}
              >
                {t("check")}
              </button>
            </>
          )}

          {currentState?.checked && currentState.correct && (
            <div className="lang-exercise-feedback correct">{t("correct")}</div>
          )}
          {currentState?.checked && !currentState.correct && (
            <div className="lang-exercise-feedback wrong">
              {t("wrong")} — {t("correct_answer")}: {currentDrill.a?.[0]}
            </div>
          )}

          <div className="lang-selfcheck-nav">
            <button type="button" className="hud-btn" onClick={prevSelfCheck} disabled={selfCheckIndex === 0}>
              ← {t("prev")}
            </button>
            <button type="button" className="hud-btn amber" onClick={nextSelfCheck} disabled={!currentState?.checked}>
              {isLast ? t("finish") : t("next")} →
            </button>
          </div>
        </div>
      </div>
    );
  }

  // Render lesson view with sub-tabs
  if (!lessonData) {
    return (
      <div className="lang-grammar" data-testid="lang-grammar">
        <div className="lang-grammar-header">
          <button type="button" className="hud-btn" onClick={backToLevels}>← {t("back")}</button>
          <h2>{t("grammar")}</h2>
        </div>
        <div className="lang-loading">{t("loading")}…</div>
      </div>
    );
  }

  return (
    <div className="lang-grammar" data-testid="lang-grammar-lesson">
      <div className="lang-grammar-header">
        <button type="button" className="hud-btn" onClick={backToLevels}>← {t("back")}</button>
        <h2>{lessonData.title}</h2>
        <div className="lang-grammar-lesson-actions">
          <button type="button" className="hud-btn" onClick={() => setShowTheorySidebar(!showTheorySidebar)}>
            {showTheorySidebar ? t("hide_theory") : t("show_theory")}
          </button>
          <button type="button" className="hud-btn" onClick={goToBridge}>
            {t("bridge")}
          </button>
        </div>
      </div>

      {/* Lesson sub-tabs */}
      <div className="lang-lesson-tabs">
        <button
          type="button"
          className={`hud-btn ${lessonTab === "theory" ? "amber" : ""}`}
          onClick={() => setLessonTab("theory")}
        >
          {t("grammar_tab_theory")}
        </button>
        <button
          type="button"
          className={`hud-btn ${lessonTab === "exercises" ? "amber" : ""}`}
          onClick={() => setLessonTab("exercises")}
        >
          {t("grammar_tab_exercises")}
        </button>
        <button
          type="button"
          className={`hud-btn ${lessonTab === "bridge" ? "amber" : ""}`}
          onClick={goToBridge}
        >
          {t("bridge")}
        </button>
      </div>

      <div className="lang-lesson-content">
        {/* Theory sidebar */}
        {showTheorySidebar && (
          <aside className="lang-theory-sidebar" data-testid="lang-theory-sidebar">
            <div className="lang-theory-sidebar-header">
              <h3>{t("grammar_tab_theory")}</h3>
              <button type="button" className="hud-btn" onClick={() => setShowTheorySidebar(false)}>✕</button>
            </div>
            <div className="lang-theory-sidebar-content">
              {lessonData.theory.map((block, i) => (
                <div key={i} className="lang-theory-block">
                  {block.h && <h4>{block.h}</h4>}
                  {block.p && <p>{block.p}</p>}
                  {block.table && (
                    <div className="lang-theory-table">
                      <table>
                        <thead>
                          <tr>{block.table.head.map((h, j) => <th key={j}>{h}</th>)}</tr>
                        </thead>
                        <tbody>
                          {block.table.rows.map((row, r) => (
                            <tr key={r}>{row.map((cell, c) => <td key={c}>{cell}</td>)}</tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                  {block.table && !block.table.head.length && block.h && (
                    <button type="button" className="hud-btn" onClick={() => loadTable(block.h!)}>
                      {loadingTables === block.h ? t("loading") : t("load_table")}
                    </button>
                  )}
                </div>
              ))}
              {lessonData.examples && lessonData.examples.length > 0 && (
                <section className="lang-examples-section">
                  <h4>{t("examples")}</h4>
                  {lessonData.examples.map((ex, i) => (
                    <div key={i} className="lang-example">
                      <div className="lang-example-target">{ex.en}</div>
                      <div className="muted lang-example-ru">{ex.ru}</div>
                    </div>
                  ))}
                </section>
              )}
            </div>
          </aside>
        )}

        {/* Main content area */}
        <main className="lang-lesson-main">
          {lessonTab === "theory" && (
            <section className="lang-theory-section">
              {lessonData.theory.map((block, i) => (
                <div key={i} className="lang-theory-block">
                  {block.h && <h4>{block.h}</h4>}
                  {block.p && <p>{block.p}</p>}
                  {block.table && block.table.head.length > 0 && (
                    <div className="lang-theory-table">
                      <table>
                        <thead>
                          <tr>{block.table.head.map((h, j) => <th key={j}>{h}</th>)}</tr>
                        </thead>
                        <tbody>
                          {block.table.rows.map((row, r) => (
                            <tr key={r}>{row.map((cell, c) => <td key={c}>{cell}</td>)}</tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                  {block.table && !block.table.head.length && block.h && (
                    <button type="button" className="hud-btn" onClick={() => loadTable(block.h!)}>
                      {loadingTables === block.h ? t("loading") : t("load_table")}
                    </button>
                  )}
                </div>
              ))}
              {lessonData.examples && lessonData.examples.length > 0 && (
                <section className="lang-examples-section">
                  <h4>{t("examples")}</h4>
                  {lessonData.examples.map((ex, i) => (
                    <div key={i} className="lang-example">
                      <div className="lang-example-target">{ex.en}</div>
                      <div className="muted lang-example-ru">{ex.ru}</div>
                    </div>
                  ))}
                </section>
              )}
            </section>
          )}

          {lessonTab === "exercises" && (
            <section className="lang-exercises-section">
              <h3>{t("exercises")}</h3>
              {lessonData.exercises?.map((ex, i) => {
                const state = exerciseStates[ex.id];
                const isReorder = ex.type === "reorder";
                const isFill = ex.type === "fill";

                // Word bank is initialized globally in useEffect at line 240

                const instruction = getInstruction(ex, lang);

                return (
                  <div key={i} className="lang-exercise-card">
                    <div className="lang-exercise-prompt">{ex.q}</div>
                    <div className="muted lang-exercise-instruction">{instruction}</div>

                    {ex.type === "choice" && ex.options?.map((opt, j) => (
                      <button
                        key={j}
                        type="button"
                        className={`hud-btn lang-exercise-option ${state?.checked && state.given === opt ? (state.correct ? "correct" : "wrong") : ""}`}
                        onClick={() => !state?.checked && handleChoice(ex, opt)}
                        disabled={state?.checked}
                      >
                        {opt}
                      </button>
                    ))}

                    {isFill && (
                      <input
                        type="text"
                        className="hud-input"
                        placeholder={t("type_answer")}
                        value={state?.given || ""}
                        onChange={(e) => handleFill(ex, e.target.value)}
                        onBlur={() => state?.given && handleFillSubmit(ex, state.given)}
                        onKeyDown={(e) => e.key === "Enter" && state?.given && handleFillSubmit(ex, state.given)}
                        disabled={state?.checked}
                      />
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
                          {t("check")}
                        </button>
                      </>
                    )}

                    {state?.checked && state.correct && (
                      <div className="lang-exercise-feedback correct">{t("correct")} — {ex.why}</div>
                    )}
                    {state?.checked && !state.correct && (
                      <div className="lang-exercise-feedback wrong">
                        {t("wrong")} — {t("correct_answer")}: {ex.a?.[0]} — {ex.why}
                      </div>
                    )}

                    {!state?.checked && (
                      <button type="button" className="hud-btn" onClick={() => setExerciseStates((prev) => ({ ...prev, [ex.id]: { ...prev[ex.id], showHint: true } }))}>
                        {t("hint")}
                      </button>
                    )}
                    {state?.showHint && (
                      <div className="lang-exercise-hint">{ex.why || t("hint_unavailable")}</div>
                    )}
                  </div>
                );
              })}
            </section>
          )}

          {lessonTab === "bridge" && bridge && (
            <section className="lang-bridge-content">
              <div className="lang-bridge-section">
                <h3>{t("what_you_will_learn")}</h3>
                <p>{bridge.what_you_will_learn}</p>
              </div>
              <div className="lang-bridge-section">
                <h3>{t("bridge_ru_de")}</h3>
                <p>{bridge.bridge_ru_de}</p>
              </div>
              <div className="lang-bridge-section">
                <h3>{t("trap")}</h3>
                <p className="lang-trap-text">{bridge.trap}</p>
              </div>
              <div className="lang-bridge-actions">
                <button type="button" className="hud-btn amber" onClick={backToLesson}>
                  ▶ {t("start_lesson")}
                </button>
              </div>
            </section>
          )}
        </main>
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

// Get instruction text based on exercise type and language
function getInstruction(drill: LanguageGrammarDrill, lang: string): string {
  const kind = drill.type;
  const prompt = drill.q || "";

  // Check for cyrillic in prompt (translation exercise)
  const hasCyrillic = /[а-яА-ЯёЁіІїЇєЄґҐ]/.test(prompt);

  if (kind === "reorder") {
    return t("grammar_instruction_reorder");
  }
  if (hasCyrillic) {
    if (kind === "fill" || kind === "transform") {
      const key = `grammar_instruction_translate_write_${lang}`;
      return t(key);
    }
    const key = `grammar_instruction_translate_${lang}`;
    return t(key);
  }
  if (kind === "transform") {
    return t("grammar_instruction_transform");
  }
  if (kind === "fill") {
    return t("grammar_instruction_fill");
  }
  return t("grammar_instruction_choice");
}