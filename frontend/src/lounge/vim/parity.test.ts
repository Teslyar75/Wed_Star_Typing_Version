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

  it("целая строка вставляется ниже (p) или выше (P)", () => {
    expect(run(["one", "two"], [..."yyp"]).text).toEqual(["one", "one", "two"]);
    expect(run(["one", "two"], [..."ddp"]).text).toEqual(["two", "one"]);
    expect(run(["one", "two"], [..."jyyP"]).text).toEqual(["one", "two", "two"]);
    expect(run(["ab"], [..."dlp"]).text).toEqual(["ba"]);
    expect(run(["one", "two"], [...'"ayyjyy"ap']).text).toEqual(["one", "two", "one"]);
  });

  it("во вставке цифры, q, @ и ? — обычный текст", () => {
    expect(run(["port 80"], [..."wciw9090?q@", "escape"]).text).toEqual(["port 9090?q@"]);
    expect(run(["v1"], [..."$r2"]).text).toEqual(["v2"]);
  });

  it("счётчик понимает ноль, а одиночный 0 — начало строки", () => {
    const rows = Array.from({ length: 12 }, (_, i) => String(i));
    expect(run(rows, [..."10gg"]).state.y).toBe(9);
    expect(run(["abc"], [..."$0"]).state.x).toBe(0);
  });

  it("точка повторяет изменение вместе с набранным текстом", () => {
    expect(run(["a b", "a b"], [..."cwnew", "escape", ..."j0."]).text).toEqual(["new b", "new b"]);
    expect(run(["f(a, b)", "f(c)"], [..."f(ci(x", "escape", ..."j."]).text).toEqual(["f(x)", "f(x)"]);
  });

  it("клавиши макроса действуют и во время записи", () => {
    expect(run(["ab", "ab"], [..."qxqj@"]).text).toEqual(["b", "b"]);
  });

  it("правки модуля «Каждый день»", () => {
    const enter = "return";
    expect(run(["host: ship", "port: 8080", "mode: test", "debug: on"],
      [..."jwciw9090", "escape", ..."jciwprod", "escape", ..."jciwoff", "escape"]).text)
      .toEqual(["host: ship", "port: 9090", "mode: prod", "debug: off"]);
    expect(run(["start", "old one", "old two", "old three", "end"], [...":2,4s/^/# /", enter]).text)
      .toEqual(["start", "# old one", "# old two", "# old three", "end"]);
    expect(run(["id;name;role", "", "1;Ada;cap", "", "2;Chen;pilot"],
      [...":g/^$/d", enter, ...":%s/;/,/g", enter]).text).toEqual(["id,name,role", "1,Ada,cap", "2,Chen,pilot"]);
    expect(run(["step 2", "step 1", "step 3"], [..."ddpGyyp$r4"]).text)
      .toEqual(["step 1", "step 2", "step 3", "step 4"]);
  });
});
