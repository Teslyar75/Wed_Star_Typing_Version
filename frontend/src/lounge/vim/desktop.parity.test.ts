/** Каждый урок десктопа решается в веб-движке теми же клавишами.
 * desktopLessons.json — уроки и эталонные решения из тестов My_Stamina. */
import { describe, expect, it } from "vitest";
import lessons from "./desktopLessons.json";
import { gridText } from "./engine";
import { press, startSession, type SessionLesson } from "./session";

const type = (text: string): string[] => [...text].map((ch) => (ch === " " ? "space" : ch));

function play(lesson: SessionLesson, keys: string[]) {
  const s = startSession(lesson);
  const results = keys.map((key) => (key === "ctrl+r" ? press(s, "r", true) : press(s, key)));
  return { s, done: results.filter((r) => r === "done").length };
}

describe("уроки десктопа в веб-движке", () => {
  for (const lesson of lessons as unknown as (SessionLesson & { id: string; keys: string[] })[]) {
    it(lesson.id, () => {
      const { s, done } = play(lesson, lesson.keys);
      expect({ done, rows: gridText(s.state) }).toEqual({ done: 1, rows: gridText(s.state) });
    });
  }
});

describe("уроки 1–12 засчитываются по своей цели", () => {
  const cases: [string, SessionLesson, string[]][] = [
    ["движение", { grid: ["....", ".@.."], target: "MOVE_CURSOR", goal_pos: [3, 1] }, ["l", "l"]],
    ["слова", { grid: ["ab cd ef"], target: "WORD_MOTION", word_targets: [[3, 0], [6, 0]] }, ["w", "w"]],
    ["строка", { grid: ["  abc"], cursor: [3, 0], target: "LINE_MOTION", line_targets: [[0, 0], [2, 0], [4, 0]] }, ["0", "^", "$"]],
    ["символы", { grid: ["ab.."], target: "DELETE_CHAR", delete_targets: [[0, 0], [1, 0]] }, ["x", "x"]],
    ["удаление слов", { grid: ["ab cd", "..."], target: "DELETE_WORD" }, ["d", "w", "d", "w"]],
    ["удаление строк", { grid: ["1", "2", "3", "4"], target: "DELETE_LINE" }, ["2", "d", "d"]],
    ["вставка", { grid: ["hello world", "..."], cursor: [5, 0], target: "INSERT_MODE" },
      ["i", ...type(" beautiful"), "escape", "A", "!", "escape", "o", ...type("new line below")]],
    ["замена", { grid: ["replace this word", "change whole line"], target: "CHANGE_OPERATOR" },
      ["c", "w", ...type("it"), "escape", "j", "c", "c", ...type("new line")]],
    ["поиск", { grid: ["a vim b", "vim c vim"], target: "SEARCH_REPLACE" }, ["/", ..."vim", "return", "n", "n"]],
    ["отмена", { grid: ["abc"], target: "UNDO_REDO" }, ["x", "u", "ctrl+r"]],
    ["счётчик", { grid: ["1", "2", "3"], target: "REPEAT_COUNT" }, ["2", "j"]],
  ];
  for (const [name, lesson, keys] of cases) {
    it(name, () => {
      expect(play(lesson, keys.slice(0, -1)).done).toBe(0);
      expect(play(lesson, keys).done).toBe(1);
    });
  }
});
