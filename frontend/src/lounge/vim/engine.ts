/**
 * Движок VIM для веба — порт `stamina/lounge/vim_engine.py`.
 * Десктоп является референсом: поведение, движения и проверки совпадают.
 * Чистые функции над состоянием, без React и DOM.
 */

export type Mode = "NORMAL" | "INSERT" | "VISUAL" | "VISUAL_LINE" | "COMMAND";

export type VimState = {
  grid: string[][];
  x: number;
  y: number;
  mode: Mode;
  visualStart: [number, number] | null;
  undo: Array<[string[][], number, number]>;
  redo: Array<[string[][], number, number]>;
  lastOp: string;
  lastMotion: string;
  lastCount: number;
  pendingCount: string;
  seq: string;
  seqCount: number;
  marks: Record<string, [number, number]>;
  registers: Record<string, string[]>;
  /** Регистры с целыми строками (yy, dd, V): p кладёт их отдельной строкой. */
  linewise: string[];
  pendingRegister: string;
  lastFind: [string, string] | null;
  lastChange: string[];
  /** Клавиши текущей команды — для точки. */
  recording: string[];
  recordBase: string;
  searchPattern: string;
  searchForward: boolean;
  saved: boolean;
  /** Строка команд `:` / `/` — как на десктопе, режим COMMAND. */
  command: string;
  commandPrefix: ":" | "/" | "";
  /** Подсветка найденного: индексы строк и позиции. */
  searchHits: Array<[number, number]>;
  /** Сообщение последней команды (`Урок пройден`, результаты `:s` и т.п.). */
  message: string;
  /** Запись макроса в регистр a: q — начать, q — остановить, @ — проиграть. */
  macroRecording: boolean;
  macroKeys: string[];
  macros: Record<string, string[]>;
  macroReplayed: boolean;
};

const isWord = (ch: string): boolean => /[0-9A-Za-zА-Яа-яЁё_]/.test(ch);

function copyGrid(grid: string[][]): string[][] {
  return grid.map((row) => row.slice());
}

export function initFromGrid(lines: string[]): VimState {
  const grid = lines.map((row) => row.split(""));
  const state: VimState = {
    grid,
    x: 0,
    y: 0,
    mode: "NORMAL",
    visualStart: null,
    undo: [],
    redo: [],
    lastOp: "",
    lastMotion: "",
    lastCount: 0,
    pendingCount: "",
    seq: "",
    seqCount: 0,
    marks: {},
    registers: {},
    linewise: [],
    pendingRegister: "",
    lastFind: null,
    lastChange: [],
    recording: [],
    recordBase: "",
    searchPattern: "",
    searchForward: true,
    saved: false,
    command: "",
    commandPrefix: "",
    searchHits: [],
    message: "",
    macroRecording: false,
    macroKeys: [],
    macros: {},
    macroReplayed: false,
  };
  for (let y = 0; y < grid.length; y++) {
    for (let x = 0; x < grid[y]!.length; x++) {
      if (grid[y]![x] === "@") {
        grid[y]![x] = " ";
        state.x = x;
        state.y = y;
        clampCursor(state);
        return state;
      }
    }
  }
  clampCursor(state);
  return state;
}

export function saveState(state: VimState): void {
  state.undo.push([copyGrid(state.grid), state.x, state.y]);
  if (state.undo.length > 1000) state.undo.shift();
  state.redo = [];
}

export function clampCursor(state: VimState): void {
  if (state.y < 0) state.y = 0;
  if (state.y >= state.grid.length) state.y = Math.max(0, state.grid.length - 1);
  const row = state.grid[state.y];
  if (!row) return;
  if (state.x < 0) state.x = 0;
  const maxX = state.mode === "NORMAL" ? Math.max(0, row.length - 1) : row.length;
  if (state.x > maxX) state.x = maxX;
}

export function gridText(state: VimState): string[] {
  return state.grid.map((row) => row.join(""));
}

export function cursorPos(state: VimState): [number, number] {
  return [state.x, state.y];
}

const isBlank = (row: string[] | undefined): boolean => !(row ?? []).join("").trim();

type Motion = (state: VimState, count?: number, forOperator?: boolean) => void;

const moveLeft: Motion = (s, count = 1) => {
  for (let i = 0; i < count; i++) if (s.x > 0) s.x -= 1;
};

const moveRight: Motion = (s, count = 1) => {
  for (let i = 0; i < count; i++) {
    const row = s.grid[s.y]!;
    const maxX = s.mode === "NORMAL" ? row.length - 1 : row.length;
    if (s.x < maxX) s.x += 1;
  }
};

const moveUp: Motion = (s, count = 1) => {
  s.y = Math.max(0, s.y - count);
  const row = s.grid[s.y]!;
  s.x = Math.min(s.x, s.mode === "NORMAL" ? row.length - 1 : row.length);
};

const moveDown: Motion = (s, count = 1) => {
  s.y = Math.min(s.grid.length - 1, s.y + count);
  const row = s.grid[s.y]!;
  s.x = Math.min(s.x, s.mode === "NORMAL" ? row.length - 1 : row.length);
};

const moveWordForward: Motion = (s, count = 1, forOperator = false) => {
  for (let i = 0; i < count; i++) {
    const row = s.grid[s.y]!;
    let pos = s.x;
    while (pos < row.length && isWord(row[pos]!)) pos += 1;
    while (pos < row.length && !isWord(row[pos]!)) pos += 1;
    const maxX = forOperator ? row.length : s.mode === "NORMAL" ? row.length - 1 : row.length;
    s.x = Math.min(pos, maxX);
  }
};

const moveWordBackward: Motion = (s, count = 1) => {
  for (let i = 0; i < count; i++) {
    const row = s.grid[s.y]!;
    let pos = s.x;
    while (pos > 0 && !isWord(row[pos - 1]!)) pos -= 1;
    while (pos > 0 && isWord(row[pos - 1]!)) pos -= 1;
    s.x = pos;
  }
};

const moveWordEnd: Motion = (s, count = 1) => {
  for (let i = 0; i < count; i++) {
    const row = s.grid[s.y]!;
    let pos = s.x;
    while (pos < row.length - 1 && isWord(row[pos + 1]!)) pos += 1;
    const maxX = s.mode === "NORMAL" ? row.length - 1 : row.length;
    s.x = Math.min(pos, maxX);
  }
};

const moveLineStart: Motion = (s) => {
  s.x = 0;
};

const moveFirstNonblank: Motion = (s) => {
  const row = s.grid[s.y]!;
  for (let i = 0; i < row.length; i++) {
    if (row[i] !== " " && row[i] !== "\t") {
      s.x = i;
      return;
    }
  }
  s.x = 0;
};

const moveLineEnd: Motion = (s) => {
  const row = s.grid[s.y]!;
  s.x = Math.max(0, row.length - 1);
};

const moveWORDForward: Motion = (s, count = 1, forOperator = false) => {
  for (let i = 0; i < count; i++) {
    const row = s.grid[s.y]!;
    let pos = s.x;
    while (pos < row.length && !/\s/.test(row[pos]!)) pos += 1;
    while (pos < row.length && /\s/.test(row[pos]!)) pos += 1;
    const maxX = forOperator ? row.length : Math.max(0, row.length - 1);
    s.x = Math.min(pos, maxX);
  }
};

const moveWORDBackward: Motion = (s, count = 1) => {
  for (let i = 0; i < count; i++) {
    const row = s.grid[s.y]!;
    let pos = s.x;
    while (pos > 0 && /\s/.test(row[pos - 1]!)) pos -= 1;
    while (pos > 0 && !/\s/.test(row[pos - 1]!)) pos -= 1;
    s.x = pos;
  }
};

const moveWORDEnd: Motion = (s, count = 1) => {
  for (let i = 0; i < count; i++) {
    const row = s.grid[s.y]!;
    let pos = s.x;
    while (pos < row.length - 1 && !/\s/.test(row[pos + 1]!)) pos += 1;
    s.x = pos;
  }
};

const moveParagraphForward: Motion = (s, count = 1) => {
  for (let i = 0; i < count; i++) {
    let y = s.y + 1;
    while (y < s.grid.length && !isBlank(s.grid[y])) y += 1;
    s.y = Math.min(y, s.grid.length - 1);
    s.x = 0;
  }
};

const moveParagraphBackward: Motion = (s, count = 1) => {
  for (let i = 0; i < count; i++) {
    let y = s.y - 1;
    while (y > 0 && !isBlank(s.grid[y])) y -= 1;
    s.y = Math.max(0, y);
    s.x = 0;
  }
};

const moveScreenTop: Motion = (s) => {
  s.y = 0;
  moveFirstNonblank(s);
};

const moveScreenMiddle: Motion = (s) => {
  s.y = Math.max(0, Math.floor((s.grid.length - 1) / 2));
  moveFirstNonblank(s);
};

const moveScreenBottom: Motion = (s) => {
  s.y = Math.max(0, s.grid.length - 1);
  moveFirstNonblank(s);
};

export const MOTIONS: Record<string, Motion> = {
  h: moveLeft,
  j: moveDown,
  k: moveUp,
  l: moveRight,
  w: moveWordForward,
  b: moveWordBackward,
  e: moveWordEnd,
  W: moveWORDForward,
  B: moveWORDBackward,
  E: moveWORDEnd,
  "{": moveParagraphBackward,
  "}": moveParagraphForward,
  H: moveScreenTop,
  M: moveScreenMiddle,
  L: moveScreenBottom,
  "0": moveLineStart,
  "^": moveFirstNonblank,
  $: moveLineEnd,
};

export const COUNTED = new Set([
  "h", "j", "k", "l", "w", "b", "e", "W", "B", "E", "{", "}", "H", "M", "L",
]);
