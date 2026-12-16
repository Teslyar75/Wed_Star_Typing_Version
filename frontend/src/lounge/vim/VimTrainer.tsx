/** Тренажёр VIM в вебе — паритет `stamina/lounge/vim_trainer.py`.
 * Уроки приходят из общей базы (`/api/lounge/trainers/vim/lessons`).
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { t } from "../../i18n";
import GameShell from "../GameShell";
import { useFieldSize } from "../useFieldSize";
import { gridText, initFromGrid, type VimState } from "./engine";
import { processKey } from "./operations";
import { checkExpect, type CheckContext, type Expect } from "./lessons";
import VimReference, { type VimTopic } from "./VimReference";
import "./vim.css";

export type VimLesson = {
  id: string;
  title: string;
  keys?: string;
  desc?: string;
  grid: string[];
  hint?: string;
  tasks?: string[];
  focus?: string[];
  expect?: Expect;
  goal_pos?: [number, number];
  target?: string;
  exam?: boolean;
  hints?: string[];
};

/** Песочница — копия PRACTICE_GRID из десктопа: без цели и оценки. */
const PRACTICE_LESSON: VimLesson = {
  id: "practice",
  title: "ПЕСОЧНИЦА · СВОБОДНАЯ ТРЕНИРОВКА",
  keys: "h j k l · w b e · gg/G · f/t/% · x/r/~ · i Esc · v Esc · yy/p · . · q/@ · / :",
  hint: "Попробуй любые команды. Цели и оценки нет; F2 — справка, F3 — изоляция Esc.",
  grid: [
    "the quick brown ",
    "fox (jumps) over",
    "  the lazy dog  ",
    "find f/t, % here",
    "one two three   ",
    "  indented line ",
    "@ move: hjkl w b",
    "try q-record @a ",
  ],
  tasks: [],
};

const MODULES = [
  { size: 6, title: "Выживание" },
  { size: 6, title: "Базовое редактирование" },
  { size: 6, title: "Уверенное движение" },
  { size: 6, title: "Инструменты мастера" },
  { size: 6, title: "Быстрое движение" },
  { size: 8, title: "Редактирование как язык" },
  { size: 4, title: "Визуальные режимы" },
  { size: 5, title: "Поиск и замена" },
  { size: 4, title: "Автоматизация" },
  { size: 4, title: "Практикум и экзамен" },
];

type Props = {
  lessons: VimLesson[];
  topics?: VimTopic[];
  completed: number[];
  onComplete: (lessonIndex: number) => void;
  onLobby: () => void;
};

const SPECIAL: Record<string, string> = {
  Escape: "escape",
  Backspace: "backspace",
  Enter: "return",
  " ": "space",
};

export default function VimTrainer({ lessons, topics = [], completed, onComplete, onLobby }: Props) {
  const [index, setIndex] = useState(0);
  const [reference, setReference] = useState(false);
  const [sandbox, setSandbox] = useState(false);
  const [paused, setPaused] = useState(false);
  const [escIsolated, setEscIsolated] = useState(true);
  const [hintIndex, setHintIndex] = useState(0);
  const [message, setMessage] = useState("");
  const [messageOk, setMessageOk] = useState(false);
  const [version, setVersion] = useState(0); // перерисовка сетки
  const gridRef = useRef<HTMLDivElement>(null);
  const field = useFieldSize(gridRef);
  const lesson = sandbox ? PRACTICE_LESSON : lessons[index];
  const isExam = Boolean(lesson?.exam);
  const stateRef = useRef<VimState | null>(null);
  const ctxRef = useRef<CheckContext | null>(null);
  const pendingCount = useRef("");
  const handlerRef = useRef<(e: KeyboardEvent) => void>(() => undefined);

  const resetLesson = useCallback(
    (item: VimLesson | undefined) => {
      if (!item) return;
      const state = initFromGrid(item.grid ?? []);
      stateRef.current = state;
      ctxRef.current = {
        state,
        targets: [],
        keyLog: [],
        typedCommands: [],
        macros: {},
        macroReplayed: false,
      };
      pendingCount.current = "";
      setMessage(item.hint ?? "");
      setMessageOk(false);
      setVersion((v) => v + 1);
    },
    [],
  );

  useEffect(() => {
    resetLesson(lesson);
    setHintIndex(0);
  }, [lesson, resetLesson]);

  const finish = useCallback(() => {
    if (!lesson) return;
    setMessage(t("vim_lesson_done"));
    setMessageOk(true);
    onComplete(index);
  }, [lesson, onComplete]);

  const showHint = useCallback(() => {
    if (isExam) {
      setMessage(t("vim_exam_no_hints"));
      setMessageOk(false);
      return;
    }
    const hints = lesson?.hints?.length ? lesson.hints : [lesson?.hint ?? ""].filter(Boolean);
    if (!hints.length) {
      setMessage(t("vim_no_hints"));
      setMessageOk(false);
      return;
    }
    const idx = hintIndex % hints.length;
    setHintIndex((value) => value + 1);
    setMessage(t("vim_hint_n").replace("{0}", String(idx + 1)).replace("{1}", String(hints.length)).replace("{2}", hints[idx]!));
    setMessageOk(false);
  }, [isExam, lesson, hintIndex]);

  const applyKey = useCallback(
    (raw: string, ctrl: boolean) => {
      const state = stateRef.current;
      const ctx = ctxRef.current;
      if (!state || !ctx || !lesson) return;

      const key = SPECIAL[raw] ?? raw;
      if (!key) return;

      if (key === "?" && state.mode === "NORMAL") {
        showHint();
        return;
      }

      // Счётчик — как на десктопе: цифры копятся до команды.
      if (/^[1-9]$/.test(key)) {
        pendingCount.current += key;
        state.pendingCount = pendingCount.current;
        setVersion((v) => v + 1);
        return;
      }
      state.pendingCount = pendingCount.current;
      pendingCount.current = "";

      ctx.keyLog.push(key);
      if (/^[a-zA-Z]$/.test(key) || key.length > 1) ctx.typedCommands.push(key);
      processKey(state, key, ctrl);
      setVersion((v) => v + 1);

      if (completed.includes(index)) return;
      if (checkExpect(lesson.expect ?? {}, ctx)) finish();
    },
    [lesson, index, completed, finish],
  );

  const onKey = (e: KeyboardEvent) => {
      if (e.metaKey) return;
      if (e.key === "F2") {
        e.preventDefault();
        setReference((open) => !open);
        return;
      }
      if (e.key === "F3") {
        e.preventDefault();
        setMessage(escIsolated ? t("vim_esc_free") : t("vim_esc_isolated"));
        setMessageOk(false);
        setEscIsolated((value) => !value);
        return;
      }
      if (reference) {
        if (e.key === "Escape") {
          e.preventDefault();
          setReference(false);
        }
        return;
      }
      if (paused) {
        if (e.key === "Escape") {
          e.preventDefault();
          setPaused(false);
        }
        return;
      }
      if (e.key === "Escape" && e.ctrlKey) {
        e.preventDefault();
        onLobby();
        return;
      }
      // Служебные клавиши браузера не отбираем, кроме тех, что нужны VIM.
      const usable =
        e.ctrlKey ||
        SPECIAL[e.key] !== undefined ||
        e.key.length === 1;
      if (!usable) return;
      e.preventDefault();
      applyKey(e.key, e.ctrlKey);
  };

  // Обработчик хранится в ref: слушатель ставится один раз и всегда вызывает свежую версию.
  handlerRef.current = onKey;
  useEffect(() => {
    const listener = (e: KeyboardEvent) => handlerRef.current(e);
    window.addEventListener("keydown", listener);
    return () => window.removeEventListener("keydown", listener);
  }, []);

  const state = stateRef.current;
  const rows = useMemo(() => (state ? gridText(state) : []), [state, version]);
  const pos = state ? [state.x, state.y] : [0, 0];
  const mode = state?.mode ?? "NORMAL";
  const moduleIndex = MODULES.findIndex((module, idx) => {
    const start = MODULES.slice(0, idx).reduce((sum, value) => sum + value.size, 0);
    return index >= start && index < start + module.size;
  });
  const moduleStart = MODULES.slice(0, Math.max(0, moduleIndex)).reduce((sum, value) => sum + value.size, 0);
  const moduleEnd = moduleStart + (MODULES[moduleIndex]?.size ?? lessons.length);
  const moduleTitle = moduleIndex >= 0
    ? `Модуль ${moduleIndex + 1}: ${MODULES[moduleIndex]?.title}`
    : "Экзамен";

  const restart = () => resetLesson(lesson);
  const handleRestart = () => {
    setPaused(false);
    restart();
  };
  const next = () => setIndex((i) => Math.min(lessons.length - 1, i + 1));

  if (!lesson) {
    return (
      <GameShell
        title={t("vim_title")}
        hint={t("vim_loading")}
        score={completed.length}
        record={completed.length}
        paused={false}
        over={false}
        onTogglePause={() => undefined}
        onRestart={() => undefined}
        onLobby={onLobby}
      >
        <div className="vim-empty muted">{t("vim_loading")}</div>
      </GameShell>
    );
  }

  const cell = Math.max(
    9,
    Math.min(
      26,
      Math.floor((field.w - 24) / Math.max(1, ...rows.map((row) => row.length))),
      Math.floor((field.h - 24) / Math.max(1, rows.length)),
    ),
  );
  const keyCaps = [
    "Esc", "h", "j", "k", "l", "w", "b", "e", "gg", "f", "t", "%", "x", "r",
    "~", "d", "y", "p", "i", "v", "/", ":", "u", ".", "q", "@", "?",
  ];
  const focusKeys = new Set(lesson.focus ?? []);
  const isoLabel = escIsolated
    ? "ИЗОЛЯЦИЯ ESC: ВКЛ · F3 — разрешить выход"
    : "ИЗОЛЯЦИЯ ESC: ВЫКЛ · F3 — изолировать · Esc Esc — выход";

  return (
    <GameShell
      className="game-shell-vim"
      title={`${sandbox ? "Песочница" : `${moduleTitle} · Урок ${index + 1} из ${lessons.length}`} · ${lesson.title}`}
      hint={lesson.keys || ""}
      score={completed.length}
      record={lessons.length}
      paused={paused}
      over={false}
      onTogglePause={() => setPaused((value) => !value)}
      onRestart={handleRestart}
      onLobby={onLobby}
      secondaryToolbar={
        <div className="vim-tools" data-nav-group="vim-tools">
          <button type="button" className="hud-btn amber" onClick={() => setReference((open) => !open)}>
            {t("vim_reference_title")}
          </button>
          <button type="button" className="hud-btn" onClick={next} disabled={index >= lessons.length - 1}>
            СЛЕДУЮЩИЙ УРОК ▶
          </button>
          <button
            type="button"
            className={`hud-btn${sandbox ? " vim-sandbox-active" : ""}`}
            onClick={() => setSandbox((on) => !on)}
            data-testid="vim-sandbox-toggle"
          >
            {t("vim_sandbox")}
          </button>
          <button
            type="button"
            className={`hud-btn${escIsolated ? " amber" : ""}`}
            onClick={() => {
              setMessage(escIsolated ? t("vim_esc_free") : t("vim_esc_isolated"));
              setMessageOk(false);
              setEscIsolated((value) => !value);
            }}
            data-testid="vim-esc-isolation"
            aria-pressed={escIsolated}
          >
            {isoLabel}
          </button>
          <span className="muted vim-tools-note">Клавиши, примеры и теория по темам · F2 в игре</span>
        </div>
      }
      footer={
        <div className="vim-footer">
          <div className="vim-keyboard" aria-label="Клавиши VIM">
            {keyCaps.map((key) => (
              <span key={key} className={`vim-keycap${focusKeys.has(key) ? " hot" : ""}`}>
                {key}
              </span>
            ))}
          </div>
          <div className="vim-status">
            <div className="vim-status-mode">
              <strong>Режим: {mode}</strong>
              <span>Урок {index + 1}/{lessons.length}</span>
              <span className={escIsolated ? "vim-iso-on" : "vim-iso-off"}>{isoLabel}</span>
            </div>
            <span className="vim-pos">@ {pos[0]},{pos[1]}</span>
            <span className="vim-status-position">Клавиши: {lesson.keys}</span>
            <div className="vim-progress" aria-label={`${moduleTitle}: уроки ${moduleStart + 1}–${Math.min(moduleEnd, lessons.length)}`}>
              <span className="vim-progress-label">{moduleTitle}</span>
              {lessons.slice(moduleStart, moduleEnd).map((item, pageIndex) => {
                const lessonIndex = moduleStart + pageIndex;
                return (
                <span
                  key={item.id}
                  className={`vim-progress-dot${completed.includes(lessonIndex) ? " done" : ""}${lessonIndex === index ? " current" : ""}`}
                />
                );
              })}
            </div>
          </div>
          <p className="vim-footer-hint">{lesson.hint || ""}</p>
        </div>
      }
    >
      <div className="game-shell-field-fill vim-field" data-nav-lock>
        {paused && (
          <div className="vim-paused-overlay" role="status">
            {t("lounge_pause")}
          </div>
        )}
        <div className="vim-play-area">
          <div className="vim-board" ref={gridRef}>
            {mode === "COMMAND" && (
              <div className="vim-cmdline" data-testid="vim-cmdline">
                {state?.commandPrefix}
                {state?.command}
                <span className="vim-cmd-cursor">▏</span>
              </div>
            )}
            <pre
              className="vim-grid"
              style={{ fontSize: `${cell}px`, lineHeight: `${cell + 2}px` }}
              aria-label="vim grid"
            >
              {rows.map((row, y) => (
                <div key={y} className="vim-row">
                  {row.split("").map((ch, x) => {
                    const isCursor = x === pos[0] && y === pos[1];
                    const selected =
                      state?.visualStart != null &&
                      ((y > Math.min(state.visualStart[0], pos[1]) &&
                        y < Math.max(state.visualStart[0], pos[1])) ||
                        (y === state.visualStart[0] &&
                          y === pos[1] &&
                          x >= Math.min(state.visualStart[1], pos[0]) &&
                          x <= Math.max(state.visualStart[1], pos[0])));
                    return (
                      <span
                        key={x}
                        className={`vim-cell${isCursor ? " cursor" : ""}${selected ? " selected" : ""}`}
                      >
                        {ch === " " ? "\u00a0" : ch}
                      </span>
                    );
                  })}
                </div>
              ))}
            </pre>
          </div>
          <section className="vim-lesson-panel">
            <h3>{sandbox ? lesson.title : `${moduleTitle} · ${lesson.title}`}</h3>
            <p>{lesson.desc}</p>
            <strong className="vim-lesson-keys">Клавиши урока: {lesson.keys}</strong>
            <p className="vim-lesson-hint">{lesson.hint}</p>
            {(lesson.tasks ?? []).length > 0 ? (
              <div className="vim-lesson-tasks">
                <strong>Задания:</strong>
                <ol>
                  {(lesson.tasks ?? []).map((task) => <li key={task}>{task.replace(/^\d+\.\s*/, "")}</li>)}
                </ol>
              </div>
            ) : null}
            {isExam ? <span className="vim-exam">{t("vim_exam")}</span> : null}
          </section>
        </div>
        <div className={`vim-message-line${messageOk ? " ok" : ""}`} data-testid="vim-message">{message}</div>
        {reference && (
          <VimReference
            topics={topics}
            onClose={() => setReference(false)}
            onOpenLesson={(lessonId) => {
              const target = lessons.findIndex((item) => item.id === lessonId);
              if (target >= 0) setIndex(target);
              setReference(false);
            }}
          />
        )}
      </div>
    </GameShell>
  );
}
