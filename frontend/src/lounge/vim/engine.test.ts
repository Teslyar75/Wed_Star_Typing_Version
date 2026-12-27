/** Движок VIM в вебе: поведение сверяется с десктопным `vim_engine.py`. */
import { describe, expect, it } from "vitest";
import { cursorPos, gridText, initFromGrid } from "./engine";
import { processKey } from "./operations";

function run(lines: string[], keys: string[]) {
  const state = initFromGrid(lines);
  for (const key of keys) processKey(state, key);
  return { state, text: gridText(state), pos: cursorPos(state) };
}

describe("движение", () => {
  it("h/j/k/l водят курсор по сетке", () => {
    expect(run(["....", ".@..", "...."], ["l", "l", "j", "h"]).pos).toEqual([2, 2]);
  });

  it("0 и $ прыгают в начало и конец строки", () => {
    expect(run(["hello world"], ["$"]).pos).toEqual([10, 0]);
    expect(run(["hello world"], ["$", "0"]).pos).toEqual([0, 0]);
  });

  it("w и b ходят по словам", () => {
    expect(run(["one two three"], ["w", "w"]).pos).toEqual([8, 0]);
    expect(run(["one two three"], ["$", "b"]).pos).toEqual([8, 0]);
  });

  it("H/M/L берут строки экрана", () => {
    const lines = ["a", "b", "c", "d", "e"];
    expect(run(lines, ["L"]).pos).toEqual([0, 4]);
    expect(run(lines, ["L", "M"]).pos).toEqual([0, 2]);
    expect(run(lines, ["L", "H"]).pos).toEqual([0, 0]);
  });

  it("} и { ходят по абзацам", () => {
    const lines = ["a", "b", "", "c", "d"];
    expect(run(lines, ["}"]).pos[1]).toBe(2);
    expect(run(lines, ["L", "{"]).pos[1]).toBe(2);
  });
});

describe("правка", () => {
  it("x удаляет символ под курсором", () => {
    expect(run(["abc"], ["x"]).text).toEqual(["bc"]);
  });

  it("dd удаляет строку", () => {
    expect(run(["one", "two"], ["d", "d"]).text).toEqual(["two"]);
  });

  it("dw удаляет слово", () => {
    expect(run(["one two"], ["d", "w"]).text).toEqual(["two"]);
  });

  it("i/a/o входят во вставку и пишут текст", () => {
    expect(run(["bc"], ["i", "a"]).text).toEqual(["abc"]);
    expect(run(["x"], ["o", "y"]).text).toEqual(["x", "y"]);
  });

  it("r заменяет один символ", () => {
    expect(run(["abc"], ["r", "Z"]).text).toEqual(["Zbc"]);
  });

  it("ciw меняет слово под курсором", () => {
    const { text, state } = run(["one two"], ["w", "c", "i", "w", "x"]);
    expect(text).toEqual(["one x"]);
    expect(state.mode).toBe("INSERT");
  });
});

describe("регистры и отмена", () => {
  it("yyp кладёт копию строки ниже — как в настоящем VIM и на десктопе", () => {
    expect(run(["copy", "next"], ["y", "y", "p"]).text).toEqual(["copy", "copy", "next"]);
  });

  it("u отменяет, Ctrl+r возвращает", () => {
    expect(run(["abc"], ["x", "u"]).text).toEqual(["abc"]);
    const state = initFromGrid(["abc"]);
    processKey(state, "x");
    processKey(state, "u");
    processKey(state, "r", true);
    expect(gridText(state)).toEqual(["bc"]);
  });
});

describe("счётчики и режимы", () => {
  it("показывает границы поведения десктопа: x игнорирует счётчик", () => {
    expect(run(["abcd"], ["3", "x"]).text).toEqual(["bcd"]);
  });

  it("v и d удаляют выделение", () => {
    const { text, state } = run(["abcdef"], ["v", "l", "l", "d"]);
    expect(text).toEqual(["def"]);
    expect(state.mode).toBe("NORMAL");
  });

  it("esc выводит из вставки на символ назад", () => {
    const { state } = run(["ab"], ["i", "x", "escape"]);
    expect(state.mode).toBe("NORMAL");
    expect(state.x).toBe(0);
  });

  it("точка повторяет последнее изменение", () => {
    expect(run(["aaaa"], ["x", "."]).text).toEqual(["aa"]);
  });
});
