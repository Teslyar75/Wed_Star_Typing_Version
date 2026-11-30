// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { initI18n } from "../i18n/setup";
import GrammarPage from "./GrammarPage";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const rows = Array.from({ length: 20 }, (_, i) => ({
  id: `adv${String(i + 1).padStart(3, "0")}`,
  n: `adv${String(i + 1).padStart(3, "0")}`,
  number: (i % 10) + 1,
  level: i < 10 ? "C1" : "C2",
  module: i < 5 ? "c1-frame" : i < 10 ? "c1-time" : i < 15 ? "c2-focus" : "c2-compact",
  title: `Урок ${i + 1}`,
  source: "advanced",
  exercise_count: 2,
}));

const index = {
  total: 20,
  levels: ["C1", "C2"],
  sources: [{ id: "advanced", total: 20, levels: ["C1", "C2"] }],
  modules: [
    { id: "c1-frame", title: "Каркас предложения", source: "advanced", level: "C1" },
    { id: "c1-time", title: "Время и глагольные модели", source: "advanced", level: "C1" },
    { id: "c2-focus", title: "Акцент и порядок слов", source: "advanced", level: "C2" },
    { id: "c2-compact", title: "Сжатие", source: "advanced", level: "C2" },
  ],
  lessons: rows,
};

function detail(id: string, level: string) {
  return {
    id,
    n: id,
    number: level === "C1" ? 1 : 1,
    source: "advanced",
    level,
    module: level === "C1" ? "c1-frame" : "c2-focus",
    title: level === "C1" ? "Сложное подлежащее" : "Отрицательная инверсия",
    can_do: ["Найти главную пару"],
    attribution: "По темам Advanced Grammar in Use",
    theory: [{ h: "Главная пара", p: "Подлежащее и сказуемое." }],
    examples: [{ en: "The plan was abandoned.", ru: "План был отвергнут." }],
    exercises: [
      {
        id: "e1",
        type: "choice",
        q: "The proposal ___ last week has been approved.",
        options: ["discussing", "discussed", "was discussed"],
        a: 1,
      },
      { id: "e2", type: "gap", q: "The decision ___ delay the hearing.", a: ["to"] },
    ],
  };
}

function ok(data: unknown) {
  return Promise.resolve({ ok: true, status: 200, json: async () => data } as Response);
}

function stubFetch() {
  return vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    if (url.includes("/grammar/index?")) return ok(url.includes("source=advanced") ? index : { ...index, lessons: [] });
    if (url.includes("/grammar/lessons/adv001")) return ok(detail("adv001", "C1"));
    if (url.includes("/grammar/lessons/adv011")) return ok(detail("adv011", "C2"));
    if (url.includes("/grammar/check") && init?.method === "POST") {
      const body = JSON.parse(String(init.body)) as { answer: string };
      const correct = ["discussed", "to.", "to"].includes(body.answer);
      return ok({
        correct,
        score: correct ? 1 : 0,
        feedback: correct ? "" : "Проверьте порядок слов",
        correct_answer: correct ? body.answer : "discussed",
        answers: [correct ? body.answer : "discussed"],
      });
    }
    return ok({});
  });
}

async function flush() {
  await act(async () => {
    await Promise.resolve();
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}

describe("GrammarPage — Advanced C1/C2", () => {
  let el: HTMLDivElement;
  let root: Root;
  let mounted = false;

  beforeAll(async () => {
    const prev = globalThis.fetch;
    globalThis.fetch = (async () => new Response("{}", { status: 404 })) as typeof fetch;
    await initI18n("ru");
    globalThis.fetch = prev;
  });

  beforeEach(async () => {
    vi.stubGlobal("fetch", stubFetch());
    el = document.createElement("div");
    document.body.appendChild(el);
    root = createRoot(el);
    mounted = true;
    await act(async () => {
      root.render(<GrammarPage />);
    });
    await flush();
  });

  afterEach(() => {
    if (mounted) {
      root.unmount();
      mounted = false;
    }
    el.remove();
    vi.unstubAllGlobals();
  });

  it("shows 10 lessons per level and never mixes C1 with C2", async () => {
    await act(async () => {
      (el.querySelector('[data-gram-source="advanced"]') as HTMLButtonElement).click();
    });
    await flush();

    expect(el.querySelector('[data-gram-level="C1"]')).not.toBeNull();
    expect(el.querySelector('[data-gram-level="C2"]')).not.toBeNull();
    expect(el.querySelectorAll("[data-gram-lesson]")).toHaveLength(10);
    expect(el.querySelector('[data-gram-lesson="adv001"]')).not.toBeNull();
    expect(el.querySelector('[data-gram-lesson="adv011"]')).toBeNull();

    await act(async () => {
      (el.querySelector('[data-gram-level="C2"]') as HTMLButtonElement).click();
    });
    await flush();
    expect(el.querySelectorAll("[data-gram-lesson]")).toHaveLength(10);
    expect(el.querySelector('[data-gram-lesson="adv011"]')).not.toBeNull();
    expect(el.querySelector('[data-gram-lesson="adv001"]')).toBeNull();
    expect(el.textContent).toContain("Отрицательная инверсия");
  });

  it("opens rules and checks exact option text through the API", async () => {
    await act(async () => {
      (el.querySelector('[data-gram-source="advanced"]') as HTMLButtonElement).click();
    });
    await flush();

    await act(async () => {
      (el.querySelector('[data-gram-rule]') as HTMLButtonElement).click();
    });
    expect(el.textContent).toContain("ПРАВИЛА И ТАБЛИЦЫ");
    expect(el.textContent).toContain("Главная пара");

    const option = [...el.querySelectorAll(".gram-option")].find((node) =>
      node.textContent?.includes("discussed"),
    ) as HTMLButtonElement | undefined;
    expect(option).toBeTruthy();
    await act(async () => {
      option?.click();
    });
    await flush();

    const post = (globalThis.fetch as ReturnType<typeof stubFetch>).mock.calls.find(
      (call) => String(call[0]).includes("/grammar/check"),
    );
    expect(post).toBeTruthy();
    expect(JSON.parse(String(post?.[1]?.body))).toMatchObject({
      lesson_id: "adv001",
      source: "advanced",
      answer: "discussed",
    });
    expect(el.querySelector(".gram-verdict.ok")).not.toBeNull();

    await act(async () => {
      (el.querySelector("[data-gram-restart]") as HTMLButtonElement).click();
    });
    expect(el.querySelector(".gram-verdict")).toBeNull();
    expect((el.querySelector(".gram-answer") as HTMLInputElement).value).toBe("");
  });
});
