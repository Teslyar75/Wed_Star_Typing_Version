import { expect, it } from "vitest";
import { BOOK_TEXTS } from "./bookI18n";
import { findAll, pageStarts, pieces, segments, wordAt } from "./bookText";
import { paginateBookText } from "./bookPaginate";

const BOOK = ["Глава 1", ...Array.from({ length: 60 }, (_, i) => `Ещё один вечер номер ${i}. Старый паромщик зажёг фонарь и сел у воды.`)].join("\n\n");

it("фразы стоят на своих местах и покрывают всю книгу", () => {
  const segs = segments(BOOK);
  for (const s of segs) expect(BOOK.slice(s.a, s.b)).toBe(s.text);
  expect(segs.map((s) => s.text).join("").replace(/\s/g, "")).toBe(BOOK.replace(/\s/g, ""));
  const long = "Он говорил долго, " + "и всё никак не мог остановиться, ".repeat(20) + "пока не устал.";
  expect(segments(long).every((s) => s.b - s.a <= 320)).toBe(true);
});

it("поиск: регистр, ё и пробелы не важны", () => {
  expect(findAll(BOOK, "еще  ОДИН")).toHaveLength(60);
  expect(findAll("a+b a+b", "a+b")).toHaveLength(2);
  expect(findAll(BOOK, " ")).toEqual([]);
});

it("страницы — точные куски книги в любом режиме", () => {
  for (const mode of ["page", "spread", "bilingual"] as const) {
    const pages = paginateBookText(BOOK, mode);
    const at = pageStarts(BOOK, pages);
    pages.forEach((p, i) => expect(BOOK.startsWith(p, at[i])).toBe(true));
  }
});

it("слово под курсором и разрезание по отметкам", () => {
  expect(wordAt("«Кто-то» идёт", 2)).toEqual({ a: 1, b: 7 });
  expect(wordAt("a b", 1)).toBeNull();
  expect(pieces("abcdef", 10, [{ a: 12, b: 14, cls: "x" }])).toEqual([["ab", 10, ""], ["cd", 12, "x"], ["ef", 14, ""]]);
});

it("тексты есть на семи языках", () => {
  const keys = Object.keys(BOOK_TEXTS.ru!).sort();
  expect(Object.keys(BOOK_TEXTS)).toHaveLength(7);
  for (const d of Object.values(BOOK_TEXTS)) expect(Object.keys(d).sort()).toEqual(keys);
});
