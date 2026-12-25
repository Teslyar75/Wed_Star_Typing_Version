/** Операторы, регистры, вставка и диспетчер клавиш — продолжение `engine.ts`. */
import {
  COUNTED,
  MOTIONS,
  type Mode,
  type VimState,
  clampCursor,
  gridText,
  saveState,
} from "./engine";

const isWord = (ch: string): boolean => /[0-9A-Za-zА-Яа-яЁё_]/.test(ch);
const isBlank = (row: string[] | undefined): boolean => !(row ?? []).join("").trim();

export function wordBounds(state: VimState, includeSpace = false): [number, number] {
  const row = state.grid[state.y]!;
  let x = state.x;
  while (x < row.length && !isWord(row[x]!)) x += 1;
  let left = x;
  while (left > 0 && isWord(row[left - 1]!)) left -= 1;
  let right = x;
  while (right < row.length && isWord(row[right]!)) right += 1;
  if (includeSpace) {
    if (right < row.length && row[right] === " ") right += 1;
    else if (left > 0 && row[left - 1] === " ") left -= 1;
  }
  return [left, right];
}

export function wordUnderCursor(state: VimState): string {
  const [left, right] = wordBounds(state);
  if (left === right) return "";
  return state.grid[state.y]!.slice(left, right).join("");
}

export function storeRegister(state: VimState, lines: string[], linewise = false): void {
  const name = state.pendingRegister || '"';
  const rest = state.linewise.filter((reg) => reg !== name && reg !== '"');
  state.linewise = linewise ? [...rest, name, '"'] : rest;
  state.registers[name] = lines.slice();
  state.registers['"'] = lines.slice();
  state.pendingRegister = "";
}

function caseChar(ch: string, op: string): string {
  if (op === "gU") return ch.toUpperCase();
  if (op === "gu") return ch.toLowerCase();
  return ch === ch.toUpperCase() ? ch.toLowerCase() : ch.toUpperCase();
}

function deleteRange(state: VimState, y1: number, x1: number, y2: number, x2: number): string[] {
  const deleted: string[] = [];
  if (y1 === y2) {
    const row = state.grid[y1]!;
    deleted.push(row.slice(x1, x2).join(""));
    row.splice(x1, x2 - x1);
    return deleted;
  }
  const first = state.grid[y1]!;
  deleted.push(first.slice(x1).join(""));
  first.splice(x1);
  for (let y = y1 + 1; y < y2; y++) {
    if (y < state.grid.length) {
      deleted.push(state.grid[y]!.join(""));
      state.grid[y] = [];
    }
  }
  if (y2 < state.grid.length) {
    const last = state.grid[y2]!;
    deleted.push(last.slice(0, x2).join(""));
    last.splice(0, x2);
  }
  return deleted;
}

function yankRange(state: VimState, y1: number, x1: number, y2: number, x2: number): string[] {
  const out: string[] = [];
  if (y1 === y2) {
    out.push(state.grid[y1]!.slice(x1, x2).join(""));
    return out;
  }
  out.push(state.grid[y1]!.slice(x1).join(""));
  for (let y = y1 + 1; y < y2; y++) {
    if (y < state.grid.length) out.push(state.grid[y]!.join(""));
  }
  if (y2 < state.grid.length) out.push(state.grid[y2]!.slice(0, x2).join(""));
  return out;
}

function applyRange(state: VimState, op: string, y1: number, x1: number, y2: number, x2: number): void {
  if (op === "gU" || op === "gu" || op === "g~") {
    saveState(state);
    for (let y = y1; y <= y2 && y < state.grid.length; y++) {
      const row = state.grid[y]!;
      const from = y === y1 ? x1 : 0;
      const to = y === y2 ? Math.min(x2, row.length) : row.length;
      for (let i = from; i < to; i++) row[i] = caseChar(row[i]!, op);
    }
    state.x = x1;
    state.y = y1;
    clampCursor(state);
    return;
  }
  saveState(state);
  if (op === "d") {
    storeRegister(state, deleteRange(state, y1, x1, y2, x2));
    state.x = x1;
    state.y = y1;
  } else if (op === "c") {
    storeRegister(state, deleteRange(state, y1, x1, y2, x2));
    state.x = x1;
    state.y = y1;
    state.mode = "INSERT";
  } else if (op === "y") {
    storeRegister(state, yankRange(state, y1, x1, y2, x2));
  }
  clampCursor(state);
}

function applyLinewise(state: VimState, op: string, y1: number, y2: number): void {
  const from = Math.max(0, Math.min(y1, state.grid.length - 1));
  const to = Math.max(from + 1, Math.min(y2, state.grid.length));
  saveState(state);
  if (op === "gU" || op === "gu" || op === "g~") {
    for (let y = from; y < to; y++) state.grid[y] = state.grid[y]!.map((ch) => caseChar(ch, op));
    state.y = from;
    state.x = 0;
    clampCursor(state);
    return;
  }
  const lines = state.grid.slice(from, to).map((row) => row.join(""));
  if (op === "d" || op === "c") {
    storeRegister(state, lines, true);
    state.grid.splice(from, to - from);
    if (!state.grid.length) state.grid.push([]);
    if (op === "c") state.grid.splice(from, 0, []);
    state.y = Math.min(from, state.grid.length - 1);
    state.x = 0;
    if (op === "c") state.mode = "INSERT";
  } else if (op === "y") {
    storeRegister(state, lines, true);
    state.y = from;
    state.x = 0;
  }
  clampCursor(state);
}

function paragraphBounds(state: VimState, includeBlank: boolean): [number, number] | null {
  const rows = state.grid;
  if (!rows.length) return null;
  const blank = isBlank(rows[state.y]);
  let y1 = state.y;
  let y2 = state.y;
  while (y1 > 0 && isBlank(rows[y1 - 1]) === blank) y1 -= 1;
  while (y2 + 1 < rows.length && isBlank(rows[y2 + 1]) === blank) y2 += 1;
  if (includeBlank) {
    const blockEnd = y2;
    while (y2 + 1 < rows.length && isBlank(rows[y2 + 1])) y2 += 1;
    if (y2 === blockEnd) while (y1 > 0 && isBlank(rows[y1 - 1])) y1 -= 1;
  }
  return [y1, y2];
}

/** Пара скобок вокруг курсора — как `_bracket_pair` на десктопе. */
function bracketPair(row: string[], x: number, open: string, close: string): [number, number] | null {
  for (let start = Math.min(x, row.length - 1); start >= 0; start -= 1) {
    if (row[start] !== open) continue;
    let depth = 0;
    for (let i = start; i < row.length; i += 1) {
      if (row[i] === open) depth += 1;
      else if (row[i] === close) depth -= 1;
      if (depth === 0) {
        if (x <= i) return [start, i];
        break;
      }
    }
  }
  return null;
}

function charObjectBounds(
  state: VimState,
  kind: string,
  inner: boolean,
): [number, number, number, number] | null {
  const row = state.grid[state.y]!;
  const x = state.x;
  if (kind === "w" || kind === "W") {
    const [left, right] = wordBounds(state, !inner);
    if (left === right) return null;
    return [state.y, left, state.y, right];
  }
  const quote = kind === '"' || kind === "'" ? kind : "";
  if (quote) {
    const positions: number[] = [];
    for (let i = 0; i < row.length; i++) if (row[i] === quote) positions.push(i);
    for (let i = 0; i + 1 < positions.length; i += 2) {
      const [a, b] = [positions[i]!, positions[i + 1]!];
      if (x >= a && x <= b) {
        return inner ? [state.y, a + 1, state.y, b] : [state.y, a, state.y, b + 1];
      }
    }
    return null;
  }
  const kinds: Record<string, string> = { "(": "()", ")": "()", b: "()", "[": "[]", "]": "[]", "{": "{}", "}": "{}", B: "{}" };
  const pair = kinds[kind] && bracketPair(row, x, kinds[kind]![0]!, kinds[kind]![1]!);
  if (!pair) return null;
  return inner ? [state.y, pair[0] + 1, state.y, pair[1]] : [state.y, pair[0], state.y, pair[1] + 1];
}

export function applyTextObject(state: VimState, op: string, inner: boolean, kind = "w"): void {
  if (kind === "p") {
    const bounds = paragraphBounds(state, !inner);
    if (bounds) applyLinewise(state, op, bounds[0], bounds[1] + 1);
    return;
  }
  const bounds = charObjectBounds(state, kind, inner);
  if (bounds) applyRange(state, op, ...bounds);
}

function applyOperator(state: VimState, op: string, motion: string, count: number): void {
  if (!MOTIONS[motion]) return;
  const startX = state.x;
  const startY = state.y;
  const fn = MOTIONS[motion]!;
  if (COUNTED.has(motion)) fn(state, count, true);
  else fn(state);

  const endX = state.x;
  const endY = state.y;

  if (motion === "{" || motion === "}") {
    if (endY > startY) {
      const end = isBlank(state.grid[endY]) ? endY : endY + 1;
      applyLinewise(state, op, startY, end);
    } else if (endY < startY) {
      const start = isBlank(state.grid[endY]) ? endY + 1 : endY;
      applyLinewise(state, op, start, startY + 1);
    } else {
      applyLinewise(state, op, startY, startY + 1);
    }
    return;
  }
  if (endY === startY && endX < startX) applyRange(state, op, endY, endX, startY, startX);
  else applyRange(state, op, startY, startX, endY, endX);
}

function findChar(state: VimState, char: string, kind: string): void {
  const row = state.grid[state.y]!;
  const forward = kind === "f" || kind === "t";
  const before = kind === "t" || kind === "T";
  const positions: number[] = [];
  row.forEach((c, i) => {
    if (c === char) positions.push(i);
  });
  if (!positions.length) return;
  let pos: number;
  if (forward) {
    const candidates = positions.filter((i) => i > state.x);
    pos = candidates.length ? candidates[0]! : positions[0]!;
    if (before) pos = Math.max(0, pos - 1);
  } else {
    const candidates = positions.filter((i) => i < state.x);
    pos = candidates.length ? candidates[candidates.length - 1]! : positions[positions.length - 1]!;
    if (before) pos = Math.min(row.length - 1, pos + 1);
  }
  state.x = pos;
  state.lastFind = [kind, char];
}

function matchingBracket(state: VimState): void {
  const pairs: Record<string, string> = { "(": ")", "{": "}", "[": "]" };
  const reverse: Record<string, string> = { ")": "(", "}": "{", "]": "[" };
  const row = state.grid[state.y]!;
  let start = state.x;
  while (start < row.length && !pairs[row[start]!] && !reverse[row[start]!]) start += 1;
  if (start >= row.length) return;
  const ch = row[start]!;
  const forward = Boolean(pairs[ch]);
  const want = forward ? pairs[ch]! : reverse[ch]!;
  let depth = 0;
  if (forward) {
    for (let i = start + 1; i < row.length; i++) {
      if (row[i] === ch) depth += 1;
      else if (row[i] === want) {
        if (depth === 0) {
          state.x = i;
          return;
        }
        depth -= 1;
      }
    }
  } else {
    for (let i = start - 1; i >= 0; i--) {
      if (row[i] === ch) depth += 1;
      else if (row[i] === want) {
        if (depth === 0) {
          state.x = i;
          return;
        }
        depth -= 1;
      }
    }
  }
}

function indentLine(state: VimState, delta: number): void {
  saveState(state);
  const row = state.grid[state.y]!;
  if (delta > 0) {
    state.grid[state.y] = [" ", " ", ...row];
    state.x += 2;
  } else {
    let cut = 0;
    while (cut < Math.min(2, row.length) && row[cut] === " ") cut += 1;
    state.grid[state.y] = row.slice(cut);
    state.x = Math.max(0, state.x - cut);
  }
  clampCursor(state);
}

function deleteLine(state: VimState, count = 1): void {
  const n = Math.max(1, count);
  saveState(state);
  const start = Math.min(state.y, state.grid.length - 1);
  const end = Math.min(start + n, state.grid.length);
  storeRegister(state, state.grid.slice(start, end).map((row) => row.join("")), true);
  state.grid.splice(start, end - start);
  if (!state.grid.length) state.grid.push([]);
  state.y = Math.min(start, state.grid.length - 1);
  state.x = 0;
  clampCursor(state);
}

function changeLine(state: VimState, count = 1): void {
  const n = Math.max(1, count);
  saveState(state);
  const start = Math.min(state.y, state.grid.length - 1);
  const end = Math.min(start + n, state.grid.length);
  storeRegister(state, state.grid.slice(start, end).map((row) => row.join("")), true);
  state.grid.splice(start, start === state.grid.length ? 0 : end - start, []);
  if (!state.grid.length) state.grid.push([]);
  state.y = Math.min(start, state.grid.length - 1);
  state.x = 0;
  state.mode = "INSERT";
}

function yankLine(state: VimState, count = 1): string[] {
  const n = Math.max(1, count);
  return state.grid.slice(state.y, Math.min(state.y + n, state.grid.length)).map((row) => row.join(""));
}

function put(state: VimState, after: boolean): void {
  const name = state.registers[state.pendingRegister]?.length ? state.pendingRegister : '"';
  state.pendingRegister = "";
  const lines = state.registers[name] ?? [];
  if (!lines.length) return;
  saveState(state);
  if (state.linewise.includes(name)) {
    const at = after ? state.y + 1 : state.y;
    state.grid.splice(at, 0, ...lines.map((line) => line.split("")));
    state.y = Math.min(at, state.grid.length - 1);
    state.x = 0;
  } else if (lines.length > 1) {
    const row = state.grid[state.y]!;
    const at = after ? Math.min(state.x + 1, row.length) : state.x;
    const tail = lines.slice(1).map((line) => line.split(""));
    state.grid[state.y] = [...row.slice(0, at), ...lines[0]!.split(""), ...row.slice(at)];
    state.grid.splice(state.y + 1, 0, ...tail);
    state.y += tail.length;
    state.x = Math.max(0, tail[tail.length - 1]!.length - 1);
  } else {
    const row = state.grid[state.y]!;
    const text = lines[0]!;
    const at = after ? Math.min(state.x + 1, row.length) : state.x;
    row.splice(at, 0, ...text.split(""));
    state.x = at + Math.max(0, text.length - 1);
  }
  clampCursor(state);
}

/** cw / cW: от курсора до конца слова, пробел за словом остаётся (в отличие от dw). */
function changeWord(state: VimState, kind: string, count: number): void {
  saveState(state);
  const row = state.grid[state.y]!;
  const group = (ch: string): number => (ch === " " ? 0 : kind === "W" || /[\p{L}\p{N}_]/u.test(ch) ? 1 : 2);
  let end = state.x;
  for (let n = 0; n < count; n += 1) {
    while (n && end < row.length && row[end] === " ") end += 1;
    if (end < row.length) {
      const g = group(row[end]!);
      while (end < row.length && group(row[end]!) === g) end += 1;
    }
  }
  storeRegister(state, [row.slice(state.x, end).join("")]);
  row.splice(state.x, end - state.x);
  state.mode = "INSERT";
}

/** Во вставке и после r/f/F/t/T клавиша — это текст, а не счётчик, макрос или подсказка. */
export function expectsText(state: VimState): boolean {
  return state.mode === "INSERT" || /[rfFtT]$/.test(state.seq);
}

function enterInsert(state: VimState, pos: string): void {
  saveState(state);
  if (pos === "a") {
    const row = state.grid[state.y]!;
    if (state.x < row.length) state.x += 1;
  } else if (pos === "A") {
    state.x = state.grid[state.y]!.length;
  } else if (pos === "I") {
    const row = state.grid[state.y]!;
    const first = row.findIndex((ch) => ch !== " " && ch !== "\t");
    state.x = first < 0 ? 0 : first;
  } else if (pos === "o") {
    state.grid.splice(state.y + 1, 0, []);
    state.y += 1;
    state.x = 0;
  } else if (pos === "O") {
    state.grid.splice(state.y, 0, []);
    state.x = 0;
  }
  state.mode = "INSERT";
  clampCursor(state);
}

function handleEscape(state: VimState): void {
  if (state.mode === "INSERT" && state.x > 0) state.x -= 1;
  state.mode = "NORMAL";
  state.visualStart = null;
  clampCursor(state);
}

export function insertChar(state: VimState, ch: string): void {
  if (state.mode !== "INSERT") return;
  if (state.y >= state.grid.length) state.grid.push([]);
  const row = state.grid[state.y]!;
  if (state.x > row.length) state.x = row.length;
  row.splice(state.x, 0, ch);
  state.x += 1;
}

function handleBackspace(state: VimState): void {
  if (state.x > 0) {
    const row = state.grid[state.y]!;
    if (state.x <= row.length) {
      row.splice(state.x - 1, 1);
      state.x -= 1;
    }
  } else if (state.y > 0) {
    const prev = state.grid[state.y - 1]!;
    const curr = state.grid[state.y]!;
    state.x = prev.length;
    prev.push(...curr);
    state.grid.splice(state.y, 1);
    state.y -= 1;
  }
}

function handleEnter(state: VimState): void {
  const row = state.grid[state.y]!;
  const tail = row.splice(state.x);
  state.grid.splice(state.y + 1, 0, tail);
  state.y += 1;
  state.x = 0;
}

function undo(state: VimState): void {
  const prev = state.undo.pop();
  if (!prev) return;
  state.redo.push([state.grid.map((row) => row.slice()), state.x, state.y]);
  [state.grid, state.x, state.y] = [prev[0], prev[1], prev[2]];
  clampCursor(state);
}

function redo(state: VimState): void {
  const next = state.redo.pop();
  if (!next) return;
  state.undo.push([state.grid.map((row) => row.slice()), state.x, state.y]);
  [state.grid, state.x, state.y] = [next[0], next[1], next[2]];
  clampCursor(state);
}

function visualRange(state: VimState): [number, number, number, number] {
  let [y1, x1] = state.visualStart ?? [state.y, state.x];
  let [y2, x2] = [state.y, state.x];
  if (y1 > y2 || (y1 === y2 && x1 > x2)) {
    [y1, y2] = [y2, y1];
    [x1, x2] = [x2, x1];
  }
  if (y1 === y2) x2 += 1;
  return [y1, x1, y2, x2];
}

function deleteVisual(state: VimState): void {
  if (!state.visualStart) return;
  saveState(state);
  const [y1, x1, y2, x2] = visualRange(state);
  storeRegister(state, deleteRange(state, y1, x1, y2, x2));
  state.x = x1;
  state.y = y1;
  state.mode = "NORMAL";
  state.visualStart = null;
  clampCursor(state);
}

function yankVisual(state: VimState): void {
  if (!state.visualStart) return;
  const [y1, x1, y2, x2] = visualRange(state);
  storeRegister(state, yankRange(state, y1, x1, y2, x2));
}

function changeVisual(state: VimState): void {
  if (!state.visualStart) return;
  saveState(state);
  const [y1, x1, y2, x2] = visualRange(state);
  deleteRange(state, y1, x1, y2, x2);
  state.x = x1;
  state.y = y1;
  state.mode = "INSERT";
  state.visualStart = null;
  clampCursor(state);
}

function visualTextObject(state: VimState, inner: boolean, kind: string): void {
  if (kind === "p") {
    const bounds = paragraphBounds(state, !inner);
    if (!bounds) return;
    state.mode = "VISUAL_LINE";
    state.visualStart = [bounds[0], 0];
    state.y = bounds[1];
    state.x = 0;
    clampCursor(state);
    return;
  }
  const bounds = charObjectBounds(state, kind, inner);
  if (!bounds) return;
  const [y1, x1, y2, x2] = bounds;
  state.visualStart = [y1, x1];
  state.y = y2;
  state.x = Math.max(x1, x2 - 1);
  clampCursor(state);
}

function caseVisual(state: VimState, op: string): void {
  const [y1, x1, y2, x2] = visualRange(state);
  applyRange(state, op, y1, x1, y2, x2);
  state.mode = "NORMAL";
  state.visualStart = null;
}

/** Основной диспетчер. `key` — одна клавиша, спецклавиши в нижнем регистре. */
export function processKey(
  state: VimState,
  key: string,
  ctrl = false,
  shift = false,
): void {
  // Законченное изменение запоминается целиком — от первой клавиши до возврата в NORMAL:
  // точка повторяет и `cwновое<Esc>`, и `ci(…`, и `3dd`, как в настоящем VIM и на десктопе.
  const idle = (): boolean => state.mode === "NORMAL" && !state.seq && !state.lastOp && !state.pendingRegister;
  const wasIdle = idle();
  const counting = /^\d$/.test(key) && (key !== "0" || Boolean(state.pendingCount));
  if (wasIdle && !counting) {
    state.recording = [...state.pendingCount, key];
    state.recordBase = gridText(state).join("\n");
  } else if (state.recording.length) {
    state.recording.push(key);
  }
  if (ctrl || (wasIdle && [".", "u", "U", "q", "@", ":", "/"].includes(key))) state.recording = [];
  processKeyImpl(state, key, ctrl, shift);
  if (state.recording.length && idle()) {
    if (gridText(state).join("\n") !== state.recordBase && state.recording.length <= 300) {
      state.lastChange = state.recording;
    }
    state.recording = [];
  }
}

function processKeyImpl(state: VimState, key: string, ctrl = false, shift = false): void {
  // Строка команд ': ' и '/' — Esc отменяет, Enter исполняет, Backspace стирает.
  if (state.mode === "COMMAND") {
    if (key === "escape") {
      state.command = "";
      state.commandPrefix = "";
      state.mode = "NORMAL";
      return;
    }
    if (key === "backspace") {
      state.command = state.command.slice(0, -1);
      return;
    }
    if (key === "return" || key === "enter") {
      runCommand(state);
      return;
    }
    if (key === "space") {
      state.command += " ";
      return;
    }
    if (key.length === 1) state.command += key;
    return;
  }

  const literal = expectsText(state);
  if (state.macroRecording && (literal || key !== "q")) {
    state.macroKeys.push(key);               // клавиша и записывается, и сразу действует
  } else if (state.macroRecording) {
    state.macros.a = [...state.macroKeys];
    state.macroRecording = false;
    state.message = `macro:${state.macros.a.length}`;
    return;
  }

  if (!literal && key === "?") {
    state.message = "hint";
    return;
  }

  if (!literal && key === "q" && !ctrl) {
    state.macroRecording = true;
    state.macroKeys = [];
    return;
  }

  if (!literal && key === "@") {
    const replay = state.macros.a ?? [];
    if (replay.length) {
      state.macroReplayed = true;
      for (const token of [...replay]) processKey(state, token);
    }
    return;
  }

  if (!literal && /^\d$/.test(key) && (key !== "0" || state.pendingCount)) {
    state.pendingCount += key;
    return;
  }
  let count = state.pendingCount ? Number.parseInt(state.pendingCount, 10) : 1;
  state.pendingCount = "";

  if (state.mode === "VISUAL") {
    if (state.seq) {
      const first = state.seq;
      state.seq = "";
      if (first === "i" || first === "a") visualTextObject(state, first === "i", key);
      return;
    }
    if (key === "escape") handleEscape(state);
    else if (key === "i" || key === "a") state.seq = key;
    else if (MOTIONS[key]) {
      const fn = MOTIONS[key]!;
      if (COUNTED.has(key)) fn(state, count);
      else fn(state);
      clampCursor(state);
    } else if (key === "d" || key === "x") deleteVisual(state);
    else if (key === "y") {
      yankVisual(state);
      handleEscape(state);
    } else if (key === "c") changeVisual(state);
    else if (key === "U" || key === "u" || key === "~") {
      caseVisual(state, key === "U" ? "gU" : key === "u" ? "gu" : "g~");
    }
    return;
  }

  if (state.mode === "VISUAL_LINE") {
    if (key === "escape") handleEscape(state);
    else if (["j", "k", "down", "up"].includes(key)) {
      const mapped = key === "down" ? "j" : key === "up" ? "k" : key;
      MOTIONS[mapped]!(state, count);
      clampCursor(state);
    } else if (key === "d" || key === "x") {
      if (!state.visualStart) return;
      const y1 = Math.min(state.visualStart[0], state.y);
      const y2 = Math.max(state.visualStart[0], state.y);
      applyLinewise(state, "d", y1, y2 + 1);
      state.mode = "NORMAL";
      state.visualStart = null;
    } else if (key === "y") {
      if (!state.visualStart) return;
      const from = Math.min(state.visualStart[0], state.y);
      const to = Math.max(state.visualStart[0], state.y);
      storeRegister(state, state.grid.slice(from, to + 1).map((row) => row.join("")), true);
      state.y = from;
      state.x = 0;
      handleEscape(state);
    }
    return;
  }

  if (state.mode === "INSERT") {
    if (key === "escape") handleEscape(state);
    else if (key === "backspace") handleBackspace(state);
    else if (key === "return" || key === "enter") handleEnter(state);
    else if (key === "space") insertChar(state, " ");
    else if (key.length === 1) insertChar(state, key);
    return;
  }

  if (state.seq) {
    const first = state.seq;
    state.seq = "";
    const seqCount = state.seqCount;
    state.seqCount = 0;
    if (first === "g") {
      if (seqCount) count = seqCount;
      if (key === "g") {
        // 10gg — на десятую строку; без числа — в начало файла
        state.x = 0;
        state.y = Math.min(Math.max(1, count), state.grid.length) - 1;
      } else if (key === "j") MOTIONS.j!(state, count);
      else if (key === "k") MOTIONS.k!(state, count);
      else if (key === "e") {
        MOTIONS.b!(state);
        MOTIONS.e!(state);
      } else if (key === "U" || key === "u" || key === "~") {
        state.lastOp = `g${key}`;
        state.lastCount = count;
      }
      return;
    }
    if (first === "Z") {
      if (key === "Z") state.saved = true;
      return;
    }
    if (["f", "F", "t", "T"].includes(first)) {
      findChar(state, key, first);
      return;
    }
    if (first === "r" && key.length === 1) {
      saveState(state);
      const row = state.grid[state.y]!;
      if (state.x < row.length) row[state.x] = key;
      return;
    }
    if (first === "m") {
      state.marks[key] = [state.x, state.y];
      return;
    }
    if (first === "'" || first === "`") {
      const pos = state.marks[key];
      if (pos) {
        state.x = pos[0];
        state.y = pos[1];
        clampCursor(state);
      }
      return;
    }
    if (first === '"') {
      state.pendingRegister = key;
      return;
    }
    if ((first === ">" || first === "<") && key === first) {
      indentLine(state, first === ">" ? 1 : -1);
      return;
    }
    if ((first === "i" || first === "a") && state.lastOp) {
      applyTextObject(state, state.lastOp, first === "i", key);
      state.lastOp = "";
      state.lastCount = 0;
    }
    return;
  }

  if ((state.lastOp === "gU" || state.lastOp === "gu" || state.lastOp === "g~") && key === state.lastOp.slice(-1)) {
    applyLinewise(state, state.lastOp, state.y, state.y + Math.max(count, state.lastCount || 0));
    state.lastOp = "";
    state.lastCount = 0;
    return;
  }

  if (key === "*" || key === "#") {
    const word = wordUnderCursor(state);
    if (word) {
      state.searchPattern = word;
      state.searchForward = key === "*";
      // Уже стоя на слове — это совпадение; сообщаем только когда слова нет нигде.
      const lines = gridText(state);
      const present = lines.some((line) => line.includes(word));
      if (!present) {
        state.message = "Совпадений не найдено";
      } else {
        // Совпадение есть всегда — хотя бы под курсором; сообщение фиксирует поиск.
        searchNextFrom(state, state.searchForward);
        state.message = `/${word}`;
      }
    }
    return;
  }

  if (key === ":" || key === "/") {
    state.command = "";
    state.commandPrefix = key;
    state.mode = "COMMAND";
    return;
  }

  if (["g", "Z", "f", "F", "t", "T", "r", "m", "'", "`", '"', ">", "<"].includes(key) && !ctrl) {
    state.seq = key;
    state.seqCount = count;
    return;
  }

  if ((key === ";" || key === ",") && state.lastFind) {
    const [kind, char] = state.lastFind;
    const flip: Record<string, string> = { f: "F", F: "f", t: "T", T: "t" };
    findChar(state, char, key === ";" ? kind : flip[kind]!);
    return;
  }

  if (state.lastOp && (key === "i" || key === "a")) {
    state.seq = key;
    state.seqCount = count;
    return;
  }

  if (key === "u" || key === "U") {
    undo(state);
    return;
  }
  if (ctrl && key === "r") {
    redo(state);
    return;
  }

  if (key === "d" && state.lastOp === "d") {
    deleteLine(state, Math.max(count, state.lastCount || 0));
    state.lastOp = "";
    state.lastCount = 0;
    return;
  }
  if (key === "c" && state.lastOp === "c") {
    changeLine(state, Math.max(count, state.lastCount || 0));
    state.lastOp = "";
    state.lastCount = 0;
    return;
  }
  if (key === "y" && state.lastOp === "y") {
    storeRegister(state, yankLine(state, Math.max(count, state.lastCount || 0)), true);
    state.lastOp = "";
    state.lastCount = 0;
    return;
  }

  if (key === "d" || key === "c" || key === "y") {
    state.lastOp = key;
    state.lastCount = count;
    return;
  }

  if (state.lastOp === "c" && (key === "w" || key === "W") && (state.grid[state.y]![state.x] ?? " ") !== " ") {
    changeWord(state, key, Math.max(count, state.lastCount || 0));
    state.lastOp = "";
    state.lastCount = 0;
    return;
  }

  if (state.lastOp && MOTIONS[key]) {
    applyOperator(state, state.lastOp, key, Math.max(count, state.lastCount || 0));
    state.lastOp = "";
    state.lastCount = 0;
    return;
  }

  if (key === "p" || key === "P") {
    put(state, key === "p");
    return;
  }

  if (key === "v") {
    state.mode = "VISUAL";
    state.visualStart = [state.y, state.x];
    return;
  }
  if (key === "V") {
    state.mode = "VISUAL_LINE";
    state.visualStart = [state.y, state.x];
    return;
  }

  if (["i", "a", "A", "I", "o", "O"].includes(key)) {
    enterInsert(state, key);
    return;
  }

  if (key === "x" || key === "X") {
    const row = state.grid[state.y]!;
    const at = key === "x" ? state.x : state.x - 1;
    if (at >= 0 && at < row.length) {
      saveState(state);
      storeRegister(state, [row[at]!]);
      row.splice(at, 1);
      if (key === "X") state.x -= 1;
      clampCursor(state);
    }
    return;
  }

  if (key === "D" || (shift && key === "d")) {
    saveState(state);
    const row = state.grid[state.y]!;
    storeRegister(state, [row.slice(state.x).join("")]);
    row.splice(state.x);
    clampCursor(state);
    return;
  }

  if (key === "C" || (shift && key === "c")) {
    saveState(state);
    const row = state.grid[state.y]!;
    storeRegister(state, [row.slice(state.x).join("")]);
    row.splice(state.x);
    state.mode = "INSERT";
    clampCursor(state);
    return;
  }

  if (key === "Y" || (shift && key === "y")) {
    storeRegister(state, yankLine(state, 1), true);
    return;
  }

  if (key === "s") {
    saveState(state);
    const row = state.grid[state.y]!;
    storeRegister(state, [row[state.x] ?? ""]);
    row.splice(state.x, 1);
    state.mode = "INSERT";
    return;
  }

  if (key === "S") {
    // Заменить строки, сохранив отступ: как _substitute_line на десктопе.
    saveState(state);
    const n = Math.max(1, count);
    for (let i = 0; i < n && state.y + i < state.grid.length; i++) {
      const row = state.grid[state.y + i]!;
      const text = row.join("");
      const indent = text.length - text.replace(/^[ \t]+/, "").length;
      state.grid[state.y + i] = row.slice(0, indent);
    }
    state.x = state.grid[state.y]!.length;
    state.mode = "INSERT";
    clampCursor(state);
    return;
  }

  if (key === "~") {
    const row = state.grid[state.y]!;
    if (state.x < row.length) {
      saveState(state);
      const ch = row[state.x]!;
      row[state.x] = caseChar(ch, "g~");
    }
    return;
  }

  if (key === "%") {
    matchingBracket(state);
    return;
  }

  if (key === "J") {
    // 3J склеивает три строки, то есть делает две склейки
    saveState(state);
    for (let i = 0; i < Math.max(1, count - 1) && state.y + 1 < state.grid.length; i++) {
      const parts = [state.grid[state.y]!.join("").trimEnd(), state.grid[state.y + 1]!.join("").trimStart()];
      state.grid.splice(state.y, 2, parts.filter(Boolean).join(" ").split(""));
    }
    clampCursor(state);
    return;
  }

  if (key === "G") {
    const line = Math.max(0, (count > 1 ? count : state.grid.length) - 1);
    state.y = Math.min(line, state.grid.length - 1);
    const row = state.grid[state.y]!;
    state.x = row.findIndex((ch) => ch !== " ") >= 0 ? row.findIndex((ch) => ch !== " ") : 0;
    return;
  }

  if (key === "." && state.lastChange.length) {
    for (const token of [...state.lastChange]) processKey(state, token);
    return;
  }

  if ((key === "n" || key === "N") && state.searchPattern) {
    const forward = key === "n" ? state.searchForward : !state.searchForward;
    searchNext(state, forward, count);
    return;
  }

  if (ctrl && (key === "a" || key === "x")) {
    changeNumber(state, key === "a" ? 1 : -1, count);
    return;
  }

  if (MOTIONS[key]) {
    const fn = MOTIONS[key]!;
    if (COUNTED.has(key)) fn(state, count);
    else fn(state);
    clampCursor(state);
  }
}

function changeNumber(state: VimState, delta: number, count = 1): void {
  const row = state.grid[state.y]!;
  let start = state.x;
  while (start > 0 && /\d/.test(row[start - 1]!)) start -= 1;
  let end = start;
  while (end < row.length && /\d/.test(row[end]!)) end += 1;
  if (start === end) return;
  const current = Number.parseInt(row.slice(start, end).join(""), 10);
  const next = String(current + delta * Math.max(1, count));
  saveState(state);
  row.splice(start, end - start, ...next.split(""));
  state.x = start + next.length - 1;
  clampCursor(state);
}

/** n / N: следующее вхождение, в том числе в этой же строке, с переходом через край файла. */
function searchNext(state: VimState, forward: boolean, count = 1): void {
  const pattern = state.searchPattern;
  if (!pattern) return;
  const hits: Array<[number, number]> = [];
  for (const [y, row] of gridText(state).entries()) {
    for (let x = row.indexOf(pattern); x >= 0; x = row.indexOf(pattern, x + 1)) hits.push([y, x]);
  }
  if (!hits.length) return;
  for (let i = 0; i < Math.max(1, count); i++) {
    const after = ([y, x]: [number, number]): number => y - state.y || x - state.x;
    const next = forward
      ? hits.find((hit) => after(hit) > 0) ?? hits[0]!
      : [...hits].reverse().find((hit) => after(hit) < 0) ?? hits[hits.length - 1]!;
    [state.y, state.x] = next;
  }
  clampCursor(state);
}

/** Диапазон строк из адреса `:%`, `:2,5`, `:$`, `:3`. */
function parseRange(state: VimState, addr: string): [number, number] {
  const last = Math.max(0, state.grid.length - 1);
  const lineOf = (token: string): number => {
    const text = token.trim();
    if (!text || text === ".") return state.y;
    if (text === "$") return last;
    const n = Number.parseInt(text, 10);
    return Number.isNaN(n) ? state.y : n - 1;
  };
  const clamp = (line: number): number => Math.max(0, Math.min(line, last));
  const text = addr.trim();
  if (!text) return [state.y, state.y];
  if (text === "%") return [0, last];
  if (text.includes(",")) {
    const [left, right] = text.split(",", 2) as [string, string];
    const a = clamp(lineOf(left));
    const b = clamp(lineOf(right));
    return a <= b ? [a, b] : [b, a];
  }
  const one = clamp(lineOf(text));
  return [one, one];
}

function takeAddress(raw: string): [string, string] {
  let i = 0;
  while (i < raw.length && /[0-9.,$%]/.test(raw[i]!)) i += 1;
  return [raw.slice(0, i), raw.slice(i).trim()];
}

/** `s/old/new/flags` — как `_parse_substitution` на десктопе. */
function parseSubstitution(text: string): [string, string, string] | null {
  if (!text.startsWith("s/")) return null;
  const rest = text.slice(2);
  const parts: string[] = [];
  let current = "";
  for (let i = 0; i < rest.length; i++) {
    const ch = rest[i]!;
    if (ch === "\\" && i + 1 < rest.length) {
      current += "\\" + rest[i + 1];
      i += 1;
      continue;
    }
    if (ch === "/") {
      parts.push(current);
      current = "";
      continue;
    }
    current += ch;
  }
  parts.push(current);
  if (parts.length < 2) return null;
  return [parts[0]!, parts[1]!, parts[2] ?? ""];
}

/** Разделить по «/», не трогая экранированные `\\/`. */
function splitUnescaped(text: string): string[] {
  return text.match(/(?:\\.|[^/\\])*(?:\/|$)/g)!.slice(0, text.endsWith("/") ? undefined : -1)
    .map((part) => part.replace(/\/$/, ""));
}

/** Шаблон VIM → RegExp: `\\<`, `\\>`, `\\+`, `\\?`, как `_vim_pattern` на десктопе. */
function compilePattern(pattern: string, flags: string): RegExp | null {
  const source = pattern.replace(/\\(.)/g, (whole, ch: string) =>
    ch === "<" || ch === ">" ? "\\b" : ch === "+" ? "+" : ch === "?" || ch === "=" ? "?" : whole);
  try {
    return new RegExp(source, /i/i.test(flags) ? "i" : "");
  } catch {
    return null;
  }
}

/** `:s` по выбранным строкам; `&` в замене — всё совпадение. */
function substitute(state: VimState, [old, replacement, flags]: [string, string, string], lines: number[]): string {
  const once = compilePattern(old, flags);
  if (!once) return "Ошибка шаблона";
  const pattern = /g/i.test(flags) ? new RegExp(once.source, `${once.flags}g`) : once;
  const insert = (match: string): string =>
    replacement.replace(/\\(.)|&/g, (whole, ch?: string) => (ch ?? (whole === "&" ? match : whole)));
  let total = 0;
  const changes: Array<[number, string]> = [];
  for (const y of lines) {
    const row = state.grid[y]?.join("");
    if (row === undefined) continue;
    let hits = 0;
    const next = row.replace(pattern, (match) => {
      hits += 1;
      return insert(match);
    });
    if (hits) changes.push([y, next]);
    total += hits;
  }
  if (!total) return "Совпадений не найдено";
  saveState(state);
  for (const [y, next] of changes) state.grid[y] = next.split("");
  return `Заменено вхождений: ${total}`;
}

/** Выполнить строку команд. Возвращает сообщение; состояние приводится в NORMAL. */
export function runCommand(state: VimState): string {
  const prefix = state.commandPrefix;
  const text = state.command.trim();
  const typed = `${prefix}${text}`;
  state.mode = "NORMAL";
  state.command = "";
  state.commandPrefix = "";
  if (!text) return "";

  if (prefix === "/") {
    state.searchPattern = text;
    state.searchForward = true;
    const found = searchNextFrom(state, true);
    state.message = found ? `/${text}` : "Совпадений не найдено";
    return state.message;
  }

  const finish = (message: string): string => {
    clampCursor(state);
    state.message = message;
    return message;
  };

  const global = /^(g!?|v)\/(.*)$/.exec(text);
  if (global) {
    const [, verb, body] = global;
    const parts = splitUnescaped(body!);
    const pattern = compilePattern(parts[0]!, "");
    if (!pattern || parts.length < 2) return finish("Ошибка шаблона");
    const inverted = verb !== "g";
    const lines = gridText(state).flatMap((row, y) => (pattern.test(row) !== inverted ? [y] : []));
    const action = parts.slice(1).join("/").trim();
    if (!action) return finish(`Строк с совпадением: ${lines.length}`);
    if (action === "d") {
      if (!lines.length) return finish("Совпадений не найдено");
      saveState(state);
      state.grid = state.grid.filter((_, y) => !lines.includes(y));
      if (!state.grid.length) state.grid.push([]);
      state.y = Math.min(lines[0]!, state.grid.length - 1);
      state.x = 0;
      return finish(`Удалено строк: ${lines.length}`);
    }
    const parsed = parseSubstitution(action);
    return finish(parsed ? substitute(state, parsed, lines) : `Ошибка команды: ${text}`);
  }

  const normal = /^([\d.,$%\s]*)normal(?:\s(.*))?$/.exec(text);
  if (normal) {
    const [start, end] = parseRange(state, normal[1]!);
    const base = state.undo.length;
    const snapshot: [string[][], number, number] = [state.grid.map((row) => [...row]), state.x, state.y];
    for (let y = start; y <= end && y < state.grid.length; y++) {
      state.x = 0;
      state.y = y;
      for (const ch of normal[2] ?? "") processKey(state, ch === " " ? "space" : ch);
      if (state.mode !== "NORMAL") processKey(state, "escape");
    }
    state.undo = [...state.undo.slice(0, base), snapshot];      // u отменит всё разом
    return finish(`Выполнено для строк: ${end - start + 1}`);
  }

  const [addr, rest] = takeAddress(text);

  const copyTo = /^t\s*([.$]|\d+)?$/.exec(rest);
  if (copyTo) {
    const [start, end] = parseRange(state, addr);
    const [target] = parseRange(state, copyTo[1] ?? ".");
    const rows = state.grid.slice(start, end + 1).map((row) => [...row]);
    saveState(state);
    state.grid.splice(target + 1, 0, ...rows);
    state.y = target + rows.length;
    state.x = 0;
    return finish(`Скопировано строк: ${rows.length}`);
  }

  if (rest.startsWith("s/")) {
    const parsed = parseSubstitution(rest);
    if (!parsed) return finish("Ошибка команды: s");
    const [start, end] = parseRange(state, addr);
    return finish(substitute(state, parsed, Array.from({ length: end - start + 1 }, (_, i) => start + i)));
  }

  if (rest === "d") {
    const [start, end] = parseRange(state, addr);
    saveState(state);
    storeRegister(state, state.grid.slice(start, end + 1).map((row) => row.join("")), true);
    state.grid.splice(start, end - start + 1);
    if (!state.grid.length) state.grid.push([]);
    state.y = Math.min(start, state.grid.length - 1);
    state.x = 0;
    clampCursor(state);
    state.message = `Удалено строк: ${end - start + 1}`;
    return state.message;
  }

  if (!rest && /^\d+$/.test(addr)) {
    const line = Number.parseInt(addr, 10) - 1;
    if (line < 0 || line >= state.grid.length) {
      state.message = `Строка ${addr} вне диапазона`;
      return state.message;
    }
    state.y = line;
    state.x = 0;
    clampCursor(state);
    state.message = `Строка ${addr}`;
    return state.message;
  }

  state.message = `Клавиши: ${typed}`;
  return state.message;
}

function searchNextFrom(state: VimState, forward: boolean): boolean {
  if (!gridText(state).some((row) => row.includes(state.searchPattern))) return false;
  searchNext(state, forward);
  return true;
}

export type { Mode };
