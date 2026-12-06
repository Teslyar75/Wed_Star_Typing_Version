/** Добор паритета: S, поиск по слову, повтор через n. */
import { describe, expect, it } from "vitest";
import { gridText, initFromGrid } from "./engine";
import { processKey } from "./operations";

function run(lines: string[], keys: string[]) {
  const state = initFromGrid(lines);
  for (const key of keys) processKey(state, key);
  return { state, text: gridText(state) };
}

describe("добор паритета", () => {
  it("S заменяет строку, оставляя отступ", () => {
    const state = initFromGrid(["  indented text"]);
    processKey(state, "S");
    for (const ch of "new") processKey(state, ch);
    expect(gridText(state)).toEqual(["  new"]);
    expect(state.mode).toBe("INSERT");
  });

  it("* ищет слово под курсором и переходит к следующему", () => {
    const { state } = run(["word other", "filler", "word again"], ["*"]);
    expect(state.y).toBe(2);
    expect(state.searchPattern).toBe("word");
  });

  it("n повторяет поиск вперёд", () => {
    const { state } = run(["w a", "w b", "w c"], ["*", "n"]);
    expect(state.y).toBe(2);
  });

  it("единственное вхождение не считается ошибкой поиска", () => {
    const { state } = run(["unique"], ["*"]);
    expect(state.message).toBe("/unique");
  });

  it("S с count заменяет несколько строк", () => {
    const { text } = run(["aa", "bb", "cc"], ["2", "S"]);
    expect(text).toEqual(["", "", "cc"]);
  });
});
