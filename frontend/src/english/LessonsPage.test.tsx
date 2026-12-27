// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { initI18n } from "../i18n/setup";
import LessonsPage, {
  EN_SECTIONS,
  LESSONS,
  PLUGIN_SECTIONS,
  visibleLessons,
  type LessonTarget,
} from "./LessonsPage";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let el: HTMLDivElement;
let root: Root;

beforeAll(async () => {
  globalThis.fetch = (async () => new Response("{}", { status: 404 })) as typeof fetch;
  await initI18n("ru");
});

beforeEach(() => {
  el = document.createElement("div");
  document.body.appendChild(el);
  root = createRoot(el);
});

afterEach(() => {
  act(() => root.unmount());
  el.remove();
});

describe("LessonsPage — разбивка уроков как в «Мобильном модуле»", () => {
  it("английский показывает все 9 уроков в порядке LearnMenu", () => {
    expect(visibleLessons(EN_SECTIONS).map((x) => x.id)).toEqual([
      "search",
      "warehouse",
      "books",
      "grammar",
      "verbs",
      "phrasal",
      "word_formation",
      "cefr",
      "frequency",
    ]);
  });

  it("язык-плагин показывает только доступные уроки и подсказки плагина", () => {
    expect(visibleLessons(PLUGIN_SECTIONS).map((x) => x.id)).toEqual([
      "search",
      "grammar",
      "cefr",
      "frequency",
    ]);
    expect(visibleLessons(["words"]).map((x) => x.id)).toEqual(["search"]);
    expect(visibleLessons([])).toEqual([]);
    expect(visibleLessons(null).map((x) => x.id)).toHaveLength(9);
    expect(LESSONS).toHaveLength(9);
  });

  it("клик по карточке отдаёт цель перехода", async () => {
    const opened: LessonTarget[] = [];
    await act(async () => {
      root.render(<LessonsPage sections={EN_SECTIONS} onOpen={(t) => opened.push(t)} />);
    });
    const cards = Array.from(el.querySelectorAll<HTMLButtonElement>("[data-lesson-id]"));
    expect(cards).toHaveLength(9);
    expect(el.querySelector("[data-lesson-id=cefr]")?.textContent).toContain("Наборы слов A1 — C2");
    await act(async () => {
      cards.find((c) => c.dataset.lessonId === "verbs")?.click();
      cards.find((c) => c.dataset.lessonId === "word_formation")?.click();
    });
    expect(opened).toEqual(["verbs", "word_formation"]);
  });

  it("для плагина карточка CEFR берёт подсказку из плагина", async () => {
    await act(async () => {
      root.render(<LessonsPage sections={PLUGIN_SECTIONS} onOpen={vi.fn()} />);
    });
    const ids = Array.from(el.querySelectorAll<HTMLElement>("[data-lesson-id]")).map(
      (n) => n.dataset.lessonId,
    );
    expect(ids).toEqual(["search", "grammar", "cefr", "frequency"]);
    expect(el.querySelector("[data-lesson-id=cefr]")?.textContent).toContain(
      "Слова приходят из плагина",
    );
  });
});
