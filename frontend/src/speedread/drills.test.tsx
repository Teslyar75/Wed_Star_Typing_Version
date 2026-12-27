// @vitest-environment jsdom
/** Тренажёры скорочтения: проходим каждый вид экрана до результата. */
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { initI18n } from "../i18n/setup";
import { bestText, Ladder, wordGroups, type DrillInfo, type DrillTask } from "./drillApi";
import DrillView from "./DrillView";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const info = (code: string, kind: DrillInfo["kind"]): DrillInfo => ({
  code, kind, group: "read", minutes: 1, title: "Имя", short: "кратко", why: "зачем", how: "как", best: null,
});
const QUIZ = [
  { q: "Была ли в отрывке эта фраза?", text: "Да.", options: ["ДА, БЫЛА", "НЕТ, НЕ БЫЛА"], answer: 1, tr: true },
  { q: "Какое слово здесь стояло?", text: "_____", options: ["a", "b", "c", "d"], answer: 2, tr: false },
];
const RESULT = { result: 1, stars: 2, lines: [["Понимание", "100%"]], advice: "совет", best: null, record: false, saved: true };

let root: Root;
let host: HTMLDivElement;
let sent: { url: string; body: Record<string, unknown> } | null = null;
let exits = 0;

const key = (k: string) =>
  act(async () => void window.dispatchEvent(new KeyboardEvent("keydown", { key: k, bubbles: true, cancelable: true })));
const pass = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));
async function open(code: string, kind: DrillInfo["kind"], task: Partial<DrillTask>) {
  vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
    if (init?.method === "POST") {
      sent = { url, body: JSON.parse(String(init.body)) };
      return new Response(JSON.stringify(RESULT));
    }
    return new Response(JSON.stringify({ code, kind, own: true, ...task }));
  });
  await act(async () => root.render(<DrillView info={info(code, kind)} textId={null} onExit={() => (exits += 1)} />));
  expect(host.textContent).toContain("зачем");
  await key("Enter");
  await pass(1);
}

beforeEach(async () => {
  vi.stubGlobal("fetch", async () => new Response("{}", { status: 404 }));
  await initI18n("ru");
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval", "performance"] });
  localStorage.clear();
  sent = null;
  exits = 0;
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("тренажёры скорочтения", () => {
  it("тройной разгон: три прохода, вопросы, результат", async () => {
    await open("E-RR", "read", { text: "one two three four.", words: 4, passes: 3, limit: 0, pace: 0, quiz: QUIZ });
    for (let i = 0; i < 3; i++) {
      await pass(3000);
      await key("Enter");
      if (i < 2) await key("Enter");
    }
    await key("2");
    await pass(800);
    await key("1");
    await pass(1600);
    expect(sent?.url).toContain("/E-RR/finish");
    expect(sent?.body).toMatchObject({ words: 4, right: 1, total: 2 });
    expect((sent?.body.secs as number[]).length).toBe(3);
    expect(host.textContent).toContain("совет");
    await key("Escape");
    expect(exits).toBe(1);
  });

  it("указка сама доводит отрывок до конца в заданном темпе", async () => {
    await open("E-PCR", "read", { text: "one two three four five six", words: 6, passes: 1, limit: 0, pace: 120, quiz: QUIZ });
    await key("ArrowUp");
    expect(host.textContent).toContain("130 сл/мин");
    expect(host.querySelector(".on")?.textContent).toBe("one two three");
    await pass(3000);
    expect(host.textContent).toContain("Вопрос 1 из 2");
  });

  it("вспышка: крестик, показ, маска; ответ раньше маски не принимается", async () => {
    const items = [{ text: "big red", options: ["big bed", "big red", "a b", "c d"], answer: 1 }];
    const levels = [300, 200].map((ms, i) => ({ ms, size: 2, score: i + 1, items }));
    await open("E-TAC", "ladder", { layout: "center", rounds: 4, levels });
    for (let i = 0; i < 4; i++) {
      await key("2");
      expect(host.querySelector(".drill-word")).toBeNull();
      await pass(710);
      expect(host.querySelector(".drill-word")?.textContent).toBe("big red");
      await pass(310);
      expect(host.querySelector(".drill-word")?.textContent).toBe("#######");
      await key("2");
      await pass(160);
    }
    expect(sent?.body).toEqual({ level: 1 });
  });

  it("слово или нет: стрелки и число верных", async () => {
    await open("E-LEX", "trial", {
      layout: "text", options: ["СЛОВО", "НЕ СЛОВО"], items: [{ text: "cat", answer: 0 }, { text: "cxt", answer: 1 }],
    });
    await pass(500);
    await key("ArrowLeft");
    await pass(200);
    await key("ArrowLeft");
    await pass(950);
    expect(sent?.body).toMatchObject({ right: 1, total: 2 });
  });

  it("поиск слов: промах считается, слово нигде не подсвечено заранее", async () => {
    await open("E-FND", "find", { tokens: ["One,", "two", "three."], cores: ["one", "two", "three"], targets: ["three", "one"] });
    expect(host.querySelector(".hit")).toBeNull();
    const click = (i: number) => act(async () => host.querySelector<HTMLElement>(`[data-token="${i}"]`)!.click());
    await click(1);
    await click(2);
    await click(0);
    await pass(1);
    expect(sent?.body).toMatchObject({ found: 2, errors: 1 });
  });

  it("подбор трудности, группы слов и подписи рекордов — как на десктопе", () => {
    const x = new Ladder(3);
    [true, true, true, false].forEach((ok) => x.answer(ok));
    expect([x.best, x.level]).toEqual([0, 0]);
    expect(wordGroups("a b c d, e").map((g) => g.text)).toEqual(["a b c", "d,", "e"]);
    expect(bestText("E-TAC", 2600, (k) => k)).toBe("3 сл · 400 мс");
  });
});
