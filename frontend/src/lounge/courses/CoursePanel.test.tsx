import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import CoursePanel from "./CoursePanel";

const COURSE = {
  id: "sql", lang: "sql", lesson: "", drafts: { "a.2": "SELECT 1" }, done: ["a.1"], due: [], score: 5, saved: true,
  lessons: [
    { id: "a", title: "Первый", module: "М1", theory: "## Тема\n**жирно** `код`\n- пункт", items: [
      { id: "a.1", kind: "quiz", prompt: "Вопрос", xp: 5, options: ["нет", "да"] },
      { id: "a.2", kind: "code", prompt: "Условие", xp: 10, title: "Задание", start: "", need: [], hints: 1 }] },
    { id: "b", title: "Второй", module: "М1", theory: "т", items: [{ id: "b.1", kind: "answer", prompt: "?", xp: 5 }] },
  ],
};

let root: Root;
let host: HTMLElement;
let calls: { url: string; body: Record<string, unknown> }[];
const replies: Record<string, unknown> = {
  "/answer": { ok: true, explain: "потому что", xp_gained: 5, done: ["a.1"], due: [], score: 5, saved: true },
  "/run": { output: "x\n1", error: "", ok: true, message: "", image: "", after: "разбор", xp_gained: 10, done: ["a.1", "a.2"], due: [], score: 15, saved: true },
};

beforeEach(async () => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  calls = [];
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    const body = init?.body ? JSON.parse(String(init.body)) : {};
    calls.push({ url, body });
    const end = url.slice(url.lastIndexOf("/"));
    const reply = end === "/hint"
      ? { hints: ["намёк"], total: 1, solution: body.level > 1 ? "SELECT ответ" : "" }
      : replies[end] ?? (end === "/sql" ? COURSE : { ok: true });
    return new Response(JSON.stringify(reply), { status: 200 });
  }));
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  await act(async () => root.render(<CoursePanel id="sql" onLobby={() => undefined} />));
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});

const button = (text: string) => [...host.querySelectorAll("button")].find((b) => b.textContent!.includes(text))!;
const click = (el: Element) => act(async () => (el as HTMLElement).click());

describe("CoursePanel", () => {
  it("показывает теорию первого непройденного урока с разметкой", () => {
    expect(host.querySelector(".course-page h3")!.textContent).toBe("Первый");
    expect(host.querySelector(".course-md h4")!.textContent).toBe("Тема");
    expect(host.querySelector(".course-md strong")!.textContent).toBe("жирно");
    expect(host.querySelector(".course-md li")!.textContent).toBe("пункт");
  });

  it("отправляет ответ на вопрос и показывает разбор", async () => {
    await click(host.querySelectorAll(".course-steps button")[1]!);
    await click(button("2. да"));
    expect(calls.at(-1)).toMatchObject({ url: expect.stringContaining("/sql/answer"), body: { item: "a.1", value: 1 } });
    expect(host.textContent).toContain("потому что");
  });

  it("проверяет код из черновика и засчитывает задание", async () => {
    await click(host.querySelectorAll(".course-steps button")[2]!);
    const editor = host.querySelector<HTMLTextAreaElement>("[data-testid=course-editor]")!;
    expect(editor.value).toBe("SELECT 1");
    await click(host.querySelector("[data-testid=course-check]")!);
    expect(calls.find((c) => c.url.endsWith("/run"))!.body).toEqual({ code: "SELECT 1", item: "a.2" });
    expect(host.querySelector("[data-testid=course-output]")!.textContent).toContain("разбор");
    expect(host.querySelector(".course-score")!.textContent).toBe("XP 15");
  });

  it("подсказки идут по одной, решение — последним и не исчезает", async () => {
    await click(host.querySelectorAll(".course-steps button")[2]!);
    const hint = host.querySelector("[data-testid=course-hint]")!;
    const output = () => host.querySelector("[data-testid=course-output]")!.textContent;
    await click(hint);
    expect(output()).toContain("намёк");
    expect(output()).not.toContain("SELECT ответ");
    await click(hint);
    await click(hint);
    expect(output()).toContain("SELECT ответ");
    expect(calls.filter((c) => c.url.endsWith("/hint")).map((c) => c.body.level)).toEqual([1, 2]);
  });
});
