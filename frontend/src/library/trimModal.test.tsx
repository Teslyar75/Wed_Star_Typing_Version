import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { initI18n } from "../i18n/setup";
import TrimModal from "./TrimModal";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const ITEMS = [
  { kind: "publisher", ranges: [[0, 2]], words: 11, preview: "ISBN 978", sure: true },
  { kind: "preface", ranges: [[3, 9]], words: 300, preview: "От автора", sure: false },
  { kind: "pages", ranges: [[12, 12], [14, 14]], words: 4, preview: "— 12 —", sure: true },
];
const json = (v: unknown, status = 200) => Promise.resolve(new Response(JSON.stringify(v), { status }));
let root: Root;
let plan: (body: Record<string, unknown>) => Promise<Response>;
const bodies: Record<string, unknown>[] = [];
const flush = () => act(() => new Promise((r) => setTimeout(r, 20)));
const button = (text: string) => [...document.querySelectorAll<HTMLButtonElement>("[data-testid=trim-dialog] button")].find((b) => b.textContent!.includes(text))!;

beforeAll(async () => {
  vi.stubGlobal("fetch", vi.fn(() => json({}, 404)));
  await initI18n("ru");
});
beforeEach(() => {
  bodies.length = 0;
  vi.stubGlobal("fetch", vi.fn((url: string, init?: RequestInit) => {
    if (url === "/api/orion/config") return json({ mode: "guide", pilot: "Ada" });
    if (url === "/api/orion/agents") return json({ active: "orion", items: [] });
    const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
    bodies.push(body);
    return plan(body);
  }));
  root = createRoot(document.createElement("div"));
});
afterEach(() => {
  act(() => root.unmount());
  vi.unstubAllGlobals();
});

describe("окно «Убрать лишнее»", () => {
  it("отмечает уверенное, убирает выбранное", async () => {
    plan = () => json({ items: ITEMS, by: "ai", agent: "Кит", blocks: 40, words: 9000, reason: "" });
    const onApply = vi.fn(() => Promise.resolve());
    act(() => root.render(<TrimModal source={{ textId: 7, title: "Дорога" }} onClose={() => undefined} onApply={onApply} />));
    await flush();
    expect(bodies).toMatchObject([{ text_id: 7, title: "Дорога", ai: true }]);
    const box = document.querySelector("[data-testid=trim-dialog]")!;
    expect(box.textContent).toContain("Нашёл Кит");
    const ticks = [...box.querySelectorAll<HTMLInputElement>("input")];
    expect(ticks.map((x) => x.checked)).toEqual([true, false, true]);
    expect(button("Убрать выбранное").textContent).toContain("15");
    act(() => ticks[0]!.click());
    act(() => ticks[1]!.click());
    act(() => button("Убрать выбранное").click());
    await flush();
    expect(onApply).toHaveBeenCalledWith([[3, 9], [12, 12], [14, 14]]);
  });

  it("не ждёт ИИ по просьбе и при обрыве ищет по признакам", async () => {
    plan = (b) => (b.ai ? new Promise(() => undefined) : json({ items: [], by: "rules", agent: "", blocks: 9, words: 90, reason: "" }));
    act(() => root.render(<TrimModal source={{ text: "a\n\nb" }} onClose={() => undefined} onApply={() => Promise.resolve()} />));
    await flush();
    expect(button("Не ждать ИИ")).toBeTruthy();
    act(() => button("Не ждать ИИ").click());
    await flush();
    expect(bodies.map((b) => b.ai)).toEqual([true, false]);
    expect(document.querySelector("[data-testid=trim-dialog]")!.textContent).toContain("Лишнего не найдено");
    act(() => root.unmount());

    root = createRoot(document.createElement("div"));
    plan = (b) => (b.ai ? json({}, 504) : json({ items: ITEMS, by: "rules", agent: "", blocks: 9, words: 90, reason: "" }));
    act(() => root.render(<TrimModal source={{ text: "a\n\nb" }} onClose={() => undefined} onApply={() => Promise.reject(new Error("x"))} />));
    await flush();
    expect(document.querySelector("[data-testid=trim-dialog]")!.textContent).toContain("Без ИИ");
    act(() => button("Убрать выбранное").click());
    await flush();
    expect(document.querySelector("[role=alert]")).toBeTruthy();
    expect(button("Убрать выбранное").disabled).toBe(false);
  });
});
