/**
 * Грамматика английского: те же две книги, что на десктопе.
 * Мёрфи A1–B2 и Advanced Grammar in Use C1/C2 открываются вкладками;
 * уровень C1/C2 — по 10 уроков, без процентной блокировки.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { usePlace } from "../shell/place";
import { t } from "../i18n";
import { createEpoch, isAbortError } from "../shell/requestEpoch";
import SpeakButton from "./SpeakButton";
import type {
  GrammarCheck,
  GrammarExercise,
  GrammarIndex,
  GrammarLesson,
  GrammarLessonRow,
  GrammarSource,
  GrammarTheory,
} from "./grammarTypes";

const SOURCES: GrammarSource[] = ["murphy", "advanced"];
const SOURCE_LABEL: Record<GrammarSource, string> = {
  murphy: "en_gram_source_murphy",
  advanced: "en_gram_source_advanced",
};

function tr(key: string, ...args: (string | number)[]): string {
  return args.reduce<string>((text, value, i) => text.replace(`{${i}}`, String(value)), t(key));
}

function arr<T>(value: unknown): T[] {
  return Array.isArray(value) ? (value as T[]) : [];
}

/** Мёрфи хранит номер числом, Advanced — строкой `adv001`; на экране оба — `01`. */
function lessonNumber(value: number | string | undefined): string {
  const digits = String(value ?? "").match(/(\d+)$/)?.[1] ?? String(value ?? "");
  return String(Number(digits) || 0).padStart(2, "0");
}

async function json<T>(url: string, signal: AbortSignal): Promise<T> {
  const res = await fetch(url, { credentials: "include", signal });
  if (!res.ok) throw new Error(await res.text());
  return (await res.json()) as T;
}

function exerciseIsChoice(ex: GrammarExercise): boolean {
  return (
    ex.type === "choice" ||
    (!!ex.options?.length && ["choice", "identify", "match"].includes(ex.type))
  );
}

function TheoryBlock({ block }: { block: GrammarTheory }) {
  const head = arr<string>(block.table?.head ?? block.table?.columns);
  return (
    <div className="gram-theory">
      {block.h ? <h4>{block.h}</h4> : null}
      {block.p ? <p>{block.p}</p> : null}
      {block.formula ? <p className="gram-formula">{block.formula}</p> : null}
      {block.table ? (
        <div className="gram-table-wrap">
          <table className="gram-table">
            {head.length ? (
              <thead>
                <tr>{head.map((cell, i) => <th key={i}>{cell}</th>)}</tr>
              </thead>
            ) : null}
            <tbody>
              {arr<string[]>(block.table.rows).map((row, i) => (
                <tr key={i}>{row.map((cell, j) => <td key={j}>{cell}</td>)}</tr>
              ))}
            </tbody>
          </table>
          {block.table.note ? <p className="muted gram-table-note">{block.table.note}</p> : null}
        </div>
      ) : null}
      {block.table_ref ? (
        <p className="muted gram-table-ref">
          {tr("en_gram_table", block.table_title || block.table_ref)}
        </p>
      ) : null}
    </div>
  );
}

export default function GrammarPage() {
  const [source, setSource] = useState<GrammarSource>("murphy");
  const [levels, setLevels] = useState<string[]>([]);
  const [level, setLevel] = useState("");
  const [rows, setRows] = useState<GrammarLessonRow[]>([]);
  const [modules, setModules] = useState<GrammarIndex["modules"]>([]);
  const [selected, setSelected] = useState("");
  const [lesson, setLesson] = useState<GrammarLesson | null>(null);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [verdicts, setVerdicts] = useState<Record<string, GrammarCheck>>({});
  const [checking, setChecking] = useState("");
  const [indexLoading, setIndexLoading] = useState(true);
  const [lessonLoading, setLessonLoading] = useState(false);
  const [indexError, setIndexError] = useState("");
  const [lessonError, setLessonError] = useState("");
  const [showRules, setShowRules] = useState(false);
  const epoch = useRef(createEpoch());
  const indexAc = useRef<AbortController | null>(null);
  const lessonAc = useRef<AbortController | null>(null);
  const rulesRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const acIndex = indexAc.current;
    const acLesson = lessonAc.current;
    return () => {
      epoch.current.invalidate();
      acIndex?.abort();
      acLesson?.abort();
    };
  }, []);

  const openLesson = useCallback(
    async (row: GrammarLessonRow) => {
      const gen = epoch.current.next();
      lessonAc.current?.abort();
      const ac = new AbortController();
      lessonAc.current = ac;
      setSelected(row.id);
      setLesson(null);
      setLessonLoading(true);
      setLessonError("");
      setDrafts({});
      setVerdicts({});
      setShowRules(false);
      try {
        const data = await json<GrammarLesson>(
          `/api/english/grammar/lessons/${encodeURIComponent(row.id)}?source=${source}`,
          ac.signal,
        );
        if (!epoch.current.is(gen)) return;
        setLesson(data);
        const initial: Record<string, string> = {};
        for (const ex of arr<GrammarExercise>(data.exercises)) initial[ex.id] = "";
        setDrafts(initial);
      } catch (err) {
        if (isAbortError(err) || !epoch.current.is(gen)) return;
        setLessonError(tr("en_gram_load_error", err instanceof Error ? err.message : String(err)));
      } finally {
        if (epoch.current.is(gen)) setLessonLoading(false);
      }
    },
    [source],
  );

  useEffect(() => {
    const gen = epoch.current.next();
    indexAc.current?.abort();
    const ac = new AbortController();
    indexAc.current = ac;
    setIndexLoading(true);
    setIndexError("");
    setRows([]);
    setModules([]);
    setLevels([]);
    setLevel("");
    setSelected("");
    setLesson(null);
    setDrafts({});
    setVerdicts({});
    void (async () => {
      try {
        const data = await json<GrammarIndex>(
          `/api/english/grammar/index?source=${source}`,
          ac.signal,
        );
        if (!epoch.current.is(gen)) return;
        const lessonRows = arr<GrammarLessonRow>(data.lessons);
        const found = arr<string>(data.levels);
        setRows(lessonRows);
        setModules(arr<GrammarIndex["modules"][number]>(data.modules));
        setLevels(found);
        setLevel(found[0] || "");
      } catch (err) {
        if (isAbortError(err) || !epoch.current.is(gen)) return;
        setIndexError(tr("en_gram_load_error", err instanceof Error ? err.message : String(err)));
      } finally {
        if (epoch.current.is(gen)) setIndexLoading(false);
      }
    })();
    return () => ac.abort();
  }, [source]);

  usePlace("grammar", ([lv]) => setLevel(levels.find((x) => x.toUpperCase() === lv) ?? level), levels.length > 0);

  const visibleRows = useMemo(
    () => rows.filter((row) => !level || row.level.toUpperCase() === level.toUpperCase()),
    [rows, level],
  );

  useEffect(() => {
    if (!visibleRows.length || visibleRows.some((row) => row.id === selected)) return;
    void openLesson(visibleRows[0]);
  }, [visibleRows, selected, openLesson]);

  const grouped = useMemo(() => {
    const byModule = new Map<string, GrammarLessonRow[]>();
    for (const row of visibleRows) {
      const key = row.module || "—";
      if (!byModule.has(key)) byModule.set(key, []);
      byModule.get(key)?.push(row);
    }
    return [...byModule.entries()];
  }, [visibleRows]);

  const moduleTitle = (id: string) =>
    modules.find(
      (row) => row.id === id && (!level || String(row.level ?? "").toUpperCase() === level.toUpperCase()),
    )?.title || id;

  const currentPos = visibleRows.findIndex((row) => row.id === lesson?.id);
  const prev = currentPos > 0 ? visibleRows[currentPos - 1] : null;
  const next = currentPos >= 0 && currentPos < visibleRows.length - 1 ? visibleRows[currentPos + 1] : null;

  const restart = () => {
    if (!lesson) return;
    // Поздний ответ проверки не должен вернуть старый вердикт после «Заново».
    epoch.current.next();
    const initial: Record<string, string> = {};
    for (const ex of arr<GrammarExercise>(lesson.exercises)) initial[ex.id] = "";
    setDrafts(initial);
    setVerdicts({});
    setChecking("");
  };

  const showTheory = () => {
    const el = rulesRef.current;
    if (el && typeof el.scrollIntoView === "function") {
      el.scrollIntoView({ behavior: "smooth", block: "start" });
    }
    setShowRules(true);
  };

  const checkExercise = async (ex: GrammarExercise, answer: string) => {
    if (!lesson || verdicts[ex.id] || checking === ex.id) return;
    const gen = epoch.current.next();
    setChecking(ex.id);
    try {
      const res = await fetch("/api/english/grammar/check", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          lesson_id: lesson.id,
          drill_id: ex.id,
          answer,
          source: lesson.source,
        }),
      });
      if (!res.ok) throw new Error(await res.text());
      const verdict = (await res.json()) as GrammarCheck;
      if (epoch.current.is(gen)) setVerdicts((old) => ({ ...old, [ex.id]: verdict }));
    } catch (err) {
      if (!isAbortError(err) && epoch.current.is(gen)) {
        setVerdicts((old) => ({
          ...old,
          [ex.id]: {
            correct: false,
            score: 0,
            feedback: err instanceof Error ? err.message : String(err),
            correct_answer: "",
            answers: [],
          },
        }));
      }
    } finally {
      if (epoch.current.is(gen)) setChecking("");
    }
  };

  /* «ЭКРАН»: как на десктопе — только контент урока, без навигации и списка.
     Выход — кнопка, Esc или двойной Esc; состояние только у этой страницы. */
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

  const exercises = arr<GrammarExercise>(lesson?.exercises);
  const answered = exercises.filter((ex) => verdicts[ex.id]).length;
  const correct = exercises.filter((ex) => verdicts[ex.id]?.correct).length;

  return (
    <div className={`en-grammar${focusMode ? " is-focus" : ""}${menuOpen ? "" : " is-menu-closed"}`} data-testid="grammar-page">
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
        <div className="gram-source-tabs" role="tablist" aria-label={t("en_grammar_tab")}>
          {SOURCES.map((id) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={source === id}
              className={`hud-btn gram-source ${source === id ? "amber" : ""}`}
              data-gram-source={id}
              onClick={() => setSource(id)}
            >
              {t(SOURCE_LABEL[id])}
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
        <div className="gram-level-tabs">
          {levels.map((code) => (
            <button
              key={code}
              type="button"
              className={`hud-btn gram-level ${level === code ? "on" : ""}`}
              data-gram-level={code}
              onClick={() => setLevel(code)}
            >
              {code.toUpperCase()}
            </button>
          ))}
        </div>
      </div>

      {indexError ? <p className="gram-error">{indexError}</p> : null}
      {indexLoading ? <p className="muted gram-loading">{t("en_gram_loading")}</p> : null}

      <div className="gram-grid">
        <aside className="gram-sidebar">
          <div className="inst-panel gram-list">
            <h3>{t("en_gram_lessons")}</h3>
            {!indexLoading && !visibleRows.length ? (
              <p className="muted gram-empty-list">{t("en_gram_empty")}</p>
            ) : null}
            {grouped.map(([moduleId, items]) => (
              <section className="gram-module" key={moduleId}>
                <h4>{moduleTitle(moduleId)}</h4>
                {items.map((row) => {
                  const position = visibleRows.findIndex((item) => item.id === row.id) + 1;
                  return (
                    <button
                      type="button"
                      key={row.id}
                      data-gram-lesson={row.id}
                      className={`gram-lesson ${selected === row.id ? "on" : ""}`}
                      onClick={() => void openLesson(row)}
                    >
                      <span className="gram-num">{lessonNumber(row.number ?? row.n)}</span>
                      <span className="gram-row-body">
                        <span className="gram-row-title">{row.title}</span>
                        <span className="gram-row-meta">
                          {tr("en_gram_lesson_of", position, visibleRows.length)}
                        </span>
                      </span>
                      {row.id === lesson?.id && lesson.worked ? (
                        <span className="gram-done">✓</span>
                      ) : null}
                    </button>
                  );
                })}
              </section>
            ))}
          </div>
        </aside>

        <section className="gram-work" data-gram-work>
          {!lesson && !lessonLoading ? (
            <div className="inst-panel gram-empty">
              {lessonError || t("en_gram_choose_lesson")}
            </div>
          ) : null}
          {lessonLoading ? (
            <div className="inst-panel gram-empty">{t("en_gram_loading")}</div>
          ) : null}
          {lesson && !lessonLoading ? (
            <>
              <article className="inst-panel gram-card gram-head-card">
                <div className="gram-head-row">
                  <span className="gram-big-num">{lessonNumber(lesson.number ?? lesson.n)}</span>
                  <div className="gram-head-text">
                    <h2>{lesson.title}</h2>
                    {lesson.en ? <p className="gram-en">{lesson.en}</p> : null}
                  </div>
                  <span className="gram-level-badge">{String(lesson.level).toUpperCase()}</span>
                </div>
                {lesson.summary ? <p className="gram-summary">{lesson.summary}</p> : null}
                <div className="gram-actions">
                  <button type="button" className="hud-btn" data-gram-rule onClick={showTheory}>
                    {t("en_gram_rule")}
                  </button>
                  <button
                    type="button"
                    className="hud-btn"
                    disabled={!prev}
                    onClick={() => prev && void openLesson(prev)}
                  >
                    {t("en_gram_prev")}
                  </button>
                  <button
                    type="button"
                    className="hud-btn"
                    disabled={!next}
                    onClick={() => next && void openLesson(next)}
                  >
                    {t("en_gram_next")}
                  </button>
                  <button type="button" className="hud-btn" data-gram-restart onClick={restart}>
                    {t("en_gram_restart")}
                  </button>
                  {lesson.worked ? <span className="gram-done-label">✓ {t("en_gram_done")}</span> : null}
                </div>
              </article>

              {arr<{ word?: string; lemma?: string; ru?: string; translation?: string; pronunciation?: string; ipa?: string; respelling?: string }>(lesson.vocabulary).length > 0 ? (
                <div className="inst-panel gram-card gram-vocab" data-testid="grammar-vocab">
                  <h3 className="gram-card-title">{t("en_gram_vocab_title")}</h3>
                  <div className="gram-table-wrap">
                    <table className="gram-table gram-vocab-table">
                      <thead>
                        <tr>
                          <th>{t("en_gram_vocab_th_speak")}</th>
                          <th>{t("en_gram_vocab_th_word")}</th>
                          <th>{t("en_gram_vocab_th_pron")}</th>
                          <th>{t("en_gram_vocab_th_ru")}</th>
                        </tr>
                      </thead>
                      <tbody>
                        {arr<{ word?: string; lemma?: string; ru?: string; translation?: string; pronunciation?: string; ipa?: string; respelling?: string }>(lesson.vocabulary).map((v, i) => {
                          const w = (v.lemma || v.word || "").trim();
                          const trRu = (v.translation || v.ru || "").trim();
                          const pron = (v.pronunciation || v.ipa || v.respelling || "").trim();
                          return (
                            <tr key={`${w}-${i}`}>
                              <td>{w ? <SpeakButton text={w} label="🔊" className="hud-btn gram-vocab-speak" /> : null}</td>
                              <td>{w || "—"}</td>
                              <td>{pron || "—"}</td>
                              <td>{trRu || "—"}</td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>
              ) : null}

              {lesson.attribution ? (
                <p className="muted gram-attribution">{lesson.attribution}</p>
              ) : null}
              {lesson.bridge ? (
                <div className="inst-panel gram-card gram-bridge">{lesson.bridge}</div>
              ) : null}
              {lesson.trap_text ? (
                <div className="inst-panel gram-card gram-trap-text">{lesson.trap_text}</div>
              ) : null}

              {arr<string>(lesson.can_do).length ? (
                <div className="inst-panel gram-card">
                  <h3 className="gram-card-title">{t("en_gram_goal")}</h3>
                  <ul className="gram-goals">
                    {arr<string>(lesson.can_do).map((goal, i) => <li key={i}>▸ {goal}</li>)}
                  </ul>
                </div>
              ) : null}

              {showRules && (
                <div className="inst-panel gram-card gram-rules" ref={rulesRef}>
                  <h3 className="gram-card-title">{t("en_gram_rules")}</h3>
                  {arr<GrammarTheory>(lesson.theory).map((block, i) => (
                    <TheoryBlock key={i} block={block} />
                  ))}
                </div>
              )}

              {arr<{ en?: string; ru?: string }>(lesson.examples).length ? (
                <div className="inst-panel gram-card">
                  <h3 className="gram-card-title">{t("en_gram_examples")}</h3>
                  {arr<{ en?: string; ru?: string }>(lesson.examples).map((row, i) => (
                    <div className="gram-example" key={i}>
                      <span className="gram-example-en">{row.en}</span>
                      {row.ru ? <span className="muted">{row.ru}</span> : null}
                    </div>
                  ))}
                </div>
              ) : null}

              {arr<{ bad?: string; good?: string; why?: string }>(lesson.traps).length ? (
                <div className="inst-panel gram-card">
                  <h3 className="gram-card-title">{t("en_gram_traps")}</h3>
                  {arr<{ bad?: string; good?: string; why?: string }>(lesson.traps).map((row, i) => (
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
                    const verdict = verdicts[ex.id];
                    const choice = exerciseIsChoice(ex);
                    const options = arr<string>(ex.options);
                    const value = drafts[ex.id] ?? "";
                    return (
                      <article className="inst-panel gram-exercise" key={ex.id} data-gram-drill={ex.id}>
                        <div className="gram-ex-top">
                          <span className="gram-ex-num">{i + 1}.</span>
                          <p>{ex.q}</p>
                        </div>
                        {ex.instruction ? <p className="muted gram-instruction">{ex.instruction}</p> : null}
                        {choice ? (
                          <div className="gram-options">
                            {options.map((option, j) => (
                              <button
                                key={j}
                                type="button"
                                className={`gram-option ${verdict && j === Number(ex.a) ? "right" : ""} ${
                                  verdict && !verdict.correct && option === value ? "wrong" : ""
                                }`}
                                disabled={!!verdict || checking === ex.id}
                                onClick={() => {
                                  setDrafts((old) => ({ ...old, [ex.id]: option }));
                                  void checkExercise(ex, option);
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
                              void checkExercise(ex, value);
                            }}
                          >
                            <input
                              className="gram-answer"
                              value={value}
                              disabled={!!verdict}
                              onChange={(event) =>
                                setDrafts((old) => ({ ...old, [ex.id]: event.target.value }))
                              }
                              aria-label={ex.q}
                            />
                            <button
                              className="hud-btn"
                              type="submit"
                              disabled={!!verdict || checking === ex.id || !value.trim()}
                            >
                              {t("en_gram_check")}
                            </button>
                            {ex.hint ? (
                              <span className="muted gram-hint">{ex.hint}</span>
                            ) : null}
                          </form>
                        )}
                        {verdict ? (
                          <p className={`gram-verdict ${verdict.correct ? "ok" : "bad"}`}>
                            {verdict.correct ? t("en_gram_correct") : t("en_gram_wrong")}
                            {verdict.correct ? "" : ` · ${tr("en_gram_answer", verdict.correct_answer)}`}
                            {verdict.feedback ? ` · ${verdict.feedback}` : ""}
                          </p>
                        ) : null}
                      </article>
                    );
                  })}
                  {answered === exercises.length ? (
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
            </>
          ) : null}
        </section>
      </div>
    </div>
  );
}
