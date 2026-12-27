/** Ex-команды и макросы: диапазоны, :s, :d, запись и проигрывание. */
import { describe, expect, it } from "vitest";
import { gridText, initFromGrid } from "./engine";
import { processKey } from "./operations";

function type(state: ReturnType<typeof initFromGrid>, text: string) {
  for (const ch of text) processKey(state, ch);
}

function run(lines: string[], opts: { command?: string; keys?: string[] } = {}) {
  const state = initFromGrid(lines);
  for (const key of opts.keys ?? []) processKey(state, key);
  if (opts.command) {
    processKey(state, ":");
    type(state, opts.command);
    processKey(state, "return");
  }
  return { state, text: gridText(state), message: state.message };
}

describe("строка команд", () => {
  it(":s/old/new/ заменяет первое вхождение в строке", () => {
    const { text, message } = run(["a a a"], { command: "s/a/b/" });
    expect(text).toEqual(["b a a"]);
    expect(message).toBe("Заменено вхождений: 1");
  });

  it("флаг g заменяет все вхождения, i игнорирует регистр", () => {
    expect(run(["a a a"], { command: "s/a/b/g" }).text).toEqual(["b b b"]);
    expect(run(["Foo foo"], { command: "s/foo/x/gi" }).text).toEqual(["x x"]);
  });

  it("диапазон % работает по всем строкам", () => {
    expect(run(["a", "a", "b"], { command: "%s/a/z/g" }).text).toEqual(["z", "z", "b"]);
  });

  it("числовой диапазон 2,3 правит только эти строки", () => {
    expect(run(["a", "a", "a", "a"], { command: "2,3s/a/z/" }).text).toEqual(["a", "z", "z", "a"]);
  });

  it(":d удаляет строку или диапазон", () => {
    expect(run(["one", "two", "three"], { command: "2d" }).text).toEqual(["one", "three"]);
    expect(run(["one", "two", "three"], { command: "1,2d" }).text).toEqual(["three"]);
  });

  it(":N прыгает на строку", () => {
    const { state, message } = run(["a", "b", "c"], { command: "2" });
    expect(state.y).toBe(1);
    expect(message).toBe("Строка 2");
  });

  it("неизвестная команда честно сообщает, что набрано", () => {
    expect(run(["abc"], { command: "wq" }).message).toBe("Клавиши: :wq");
  });

  it("Esc отменяет ввод команды", () => {
    const state = initFromGrid(["abc"]);
    processKey(state, ":");
    processKey(state, "s");
    processKey(state, "escape");
    expect(state.mode).toBe("NORMAL");
    expect(state.command).toBe("");
  });

  it("/ ищет, n находит следующее", () => {
    const state = initFromGrid(["one", "two", "one"]);
    processKey(state, "/");
    type(state, "one");
    processKey(state, "return");
    expect(state.y).toBe(2);
  });
});

describe("макросы", () => {
  it("q записывает клавиши, @ проигрывает", () => {
    const state = initFromGrid(["abcabc"]);
    processKey(state, "q");
    processKey(state, "x");
    processKey(state, "q");
    expect(state.macros.a).toEqual(["x"]);
    expect(gridText(state)).toEqual(["bcabc"]);
    processKey(state, "@");
    expect(gridText(state)).toEqual(["cabc"]);
    expect(state.macroReplayed).toBe(true);
  });

  it("пустой макрос ничего не делает", () => {
    const state = initFromGrid(["abc"]);
    processKey(state, "@");
    expect(gridText(state)).toEqual(["abc"]);
  });
});
