/** Ход урока VIM без React: клавиши → движок → проверка. Порт логики `vim_trainer.py`. */
import { gridText, initFromGrid, type VimState } from "./engine";
import { checkExpect, type CheckContext, type Expect } from "./lessons";
import { expectsText, processKey } from "./operations";

type Pos = [number, number];

export type SessionLesson = {
  grid: string[];
  cursor?: Pos | null;
  expect?: Expect | null;
  target?: string;
  goal_pos?: Pos;
  word_targets?: Pos[];
  line_targets?: Pos[];
  delete_targets?: Pos[];
};

export type Session = {
  lesson: SessionLesson;
  state: VimState;
  ctx: CheckContext;
  /** Клетки, которые осталось посетить (уроки 2 и 3). */
  toVisit: Set<string>;
  found: Set<string>;
  undoRedo: boolean;
  usedCount: boolean;
  pending: string;
  strokes: number;
  done: boolean;
};

export function startSession(lesson: SessionLesson): Session {
  const state = initFromGrid(lesson.grid ?? []);
  for (const [y, row] of (lesson.grid ?? []).entries()) {
    const x = row.indexOf("@");
    if (x >= 0 && !lesson.cursor) {
      state.x = x;
      state.y = y;
      break;
    }
  }
  if (lesson.cursor) [state.x, state.y] = lesson.cursor;
  const cells = lesson.target === "WORD_MOTION" ? lesson.word_targets
    : lesson.target === "LINE_MOTION" ? lesson.line_targets : [];
  return {
    lesson,
    state,
    ctx: { state, targets: [], keyLog: [], typedCommands: [], macros: state.macros, macroReplayed: false },
    toVisit: new Set((cells ?? []).map(String)),
    found: new Set(),
    undoRedo: false,
    usedCount: false,
    pending: "",
    strokes: 0,
    done: false,
  };
}

/** Уроки 1–12 заданы целью, а не общим `expect` — как `_check_lesson_complete` на десктопе. */
function targetReached(s: Session): boolean {
  const { lesson, state } = s;
  const rows = gridText(state);
  switch (lesson.target) {
    case "MOVE_CURSOR":
      return Boolean(lesson.goal_pos) && state.x >= lesson.goal_pos![0] && state.y === lesson.goal_pos![1];
    case "WORD_MOTION":
    case "LINE_MOTION":
      s.toVisit.delete(String([state.x, state.y]));
      return s.toVisit.size === 0;
    case "DELETE_CHAR":
      return (lesson.delete_targets ?? []).every(([x, y]) => [undefined, " ", "."].includes(rows[y]?.[x]));
    case "DELETE_WORD":
      return !/[\p{L}\p{N}]/u.test(rows[0] ?? "");
    case "DELETE_LINE":
      return rows.length <= 2;
    case "INSERT_MODE":
      return /beautiful/.test(rows[0] ?? "") && (rows[0] ?? "").includes("!") && (rows[1] ?? "").includes("new line below");
    case "CHANGE_OPERATOR":
      return (rows[0] ?? "").includes("it") && (rows[1] ?? "").includes("new line");
    case "VISUAL_MODE":
      return !(rows[0] ?? "").includes("select") && rows.length <= 2;
    case "SEARCH_REPLACE":
      return s.found.size >= 3;
    case "UNDO_REDO":
      return s.undoRedo;
    case "REPEAT_COUNT":
      return s.usedCount;
    default:
      return false;
  }
}

export type Pressed = "hint" | "done" | "";

/** Одна клавиша. "done" возвращается один раз — когда урок решён впервые в этом проходе. */
export function press(s: Session, key: string, ctrl = false): Pressed {
  const { state, ctx } = s;
  const text = expectsText(state) || state.mode === "COMMAND";
  if (key === "?" && !text) return "hint";
  s.strokes += 1;

  // Счётчик — как на десктопе: цифры копятся до команды, одиночный 0 — начало строки
  if (!text && !ctrl && /^\d$/.test(key) && (key !== "0" || s.pending)) {
    s.pending += key;
    return "";
  }
  if (Number(s.pending) > 1) s.usedCount = true;
  state.pendingCount = text ? "" : s.pending;
  s.pending = "";

  const command = state.mode === "COMMAND" && (key === "return" || key === "enter")
    ? `${state.commandPrefix}${state.command.trim()}` : "";
  if (command.length > 1) ctx.typedCommands.push(command);
  ctx.keyLog.push(key);
  processKey(state, key, ctrl);
  if (ctrl && key === "r") s.undoRedo = true;
  if (state.searchPattern && (command.startsWith("/") || (!text && ["n", "N", "*", "#"].includes(key)))) {
    if ((gridText(state)[state.y] ?? "").startsWith(state.searchPattern, state.x)) s.found.add(String([state.x, state.y]));
  }
  ctx.macros = state.macros;
  ctx.macroReplayed = state.macroReplayed;

  const { expect } = s.lesson;
  const ok = expect ? checkExpect(expect, ctx) : targetReached(s);
  if (!ok || s.done) return "";
  s.done = true;
  return "done";
}
