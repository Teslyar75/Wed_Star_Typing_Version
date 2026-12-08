/** Проверка уроков VIM — порт `_check_expect` из `vim_trainer.py`. */
import { cursorPos, gridText, type VimState } from "./engine";

export type Expect = {
  kind?: string;
  targets?: Array<[number, number]>;
  rows?: string[];
  any?: string[];
  of?: Expect[];
  pos?: [number, number];
  mode?: string;
  name?: string;
  lines?: string[];
  seq?: string[];
  require_commands?: string[];
};

export type CheckContext = {
  state: VimState;
  /** Позиции, которые ещё нужно посетить: мутируется по мере прохождения. */
  targets: Array<[number, number]>;
  keyLog: string[];
  typedCommands: string[];
  macros: Record<string, string[]>;
  macroReplayed: boolean;
};

const same = (a: ArrayLike<number>, b: ArrayLike<number>): boolean => a[0] === b[0] && a[1] === b[1];

export function checkExpect(expect: Expect, ctx: CheckContext): boolean {
  const state = ctx.state;
  const [x, y] = cursorPos(state);

  for (const cmd of expect.require_commands ?? []) {
    if (!ctx.typedCommands.some((typed) => typed === cmd || typed.includes(cmd))) return false;
  }

  switch (expect.kind) {
    case "visit": {
      const wanted = expect.targets ?? [];
      if (!wanted.length) return false;
      // Первый заход — запомнить цели, чтобы порядок посещения не имел значения.
      if (!ctx.targets.length) ctx.targets.push(...wanted);
      const hit = ctx.targets.findIndex((target) => same(target, [x, y]));
      if (hit >= 0) ctx.targets.splice(hit, 1);
      return ctx.targets.length === 0;
    }
    case "text": {
      const rows = expect.rows ?? [];
      const actual = gridText(state);
      return rows.length > 0 && rows.every((row, i) => actual[i] === row);
    }
    case "commands":
      return (expect.any ?? []).some((cmd) =>
        ctx.typedCommands.some((typed) => typed === cmd || typed.includes(cmd)),
      );
    case "all":
      return (expect.of ?? []).length > 0 && (expect.of ?? []).every((part) => checkExpect(part, ctx));
    case "cursor":
      return Boolean(expect.pos) && same(expect.pos!, [x, y]);
    case "mode":
      return state.mode === expect.mode;
    case "register": {
      const stored = state.registers[expect.name ?? '"'];
      const lines = expect.lines;
      if (!stored || !lines) return false;
      return lines.length === stored.length && lines.every((line, i) => line === stored[i]);
    }
    case "keys": {
      const seq = expect.seq ?? [];
      if (!seq.length || seq.length > ctx.keyLog.length) return false;
      for (let i = 0; i + seq.length <= ctx.keyLog.length; i++) {
        if (seq.every((key, j) => ctx.keyLog[i + j] === key)) return true;
      }
      return false;
    }
    case "macro":
      return Boolean(ctx.macros.a?.length) && ctx.macroReplayed;
    default:
      return false;
  }
}

export function initialTargets(expect: Expect | undefined): Array<[number, number]> {
  if (!expect || expect.kind !== "visit") return [];
  return [];
}
