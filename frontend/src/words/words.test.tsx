import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { initI18n } from "../i18n/setup";
import { PROGRESS_EVENT } from "../mobileModule/moduleBridge";
import { lemmaCandidates } from "./lemma";
import { useWordHold, wordIn } from "./useWordHold";
import WordPopup, { placeCard } from "./WordPopup";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const json = (v: unknown, status = 200) => Promise.resolve(new Response(JSON.stringify(v), { status }));
const flush = () => act(() => new Promise((r) => setTimeout(r, 20)));

/** Те же примеры, что в tests/test_word_card.py десктопа. */
describe("начальная форма", () => {
  it.each([["running", "run"], ["Children’s", "child"], ["tried", "try"], ["making", "make"], ["best", "good"], ["don't", "do"]])("%s → %s", (raw, base) => {
    expect(lemmaCandidates(raw)).toContain(base);
  });
  it("у других языков — само слово", () => expect(lemmaCandidates("Häuser", "de")).toEqual(["häuser"]));
  it("слово под буквой", () => {
    expect(wordIn("It isn’t late.", 5)).toBe("isn’t");
    expect(wordIn("It isn’t late.", 2)).toBe("");
    expect(wordIn("Привет", 2)).toBe("");
  });
});

describe("окошко на экране", () => {
  it("не уходит за нижний и правый край", () => {
    for (const [x, y] of [[0, 0], [1000, 590], [1010, 300], [500, 420]] as const) {
      const { left, top } = placeCard(x, y, 250, 330, 1024, 600);
      expect(left).toBeGreaterThanOrEqual(0);
      expect(top).toBeGreaterThanOrEqual(0);
      expect(left + 250).toBeLessThanOrEqual(1024);
      expect(top + 330).toBeLessThanOrEqual(600);
    }
  });
});

describe("«Знаю / Не знаю»", () => {
  let root: Root;
  let marks: unknown[];
  let status: number;
  const button = (s: string) => [...document.querySelectorAll<HTMLButtonElement>("[data-testid=word-sort] button")].find((b) => b.textContent!.includes(s))!;
  beforeAll(async () => {
    vi.stubGlobal("fetch", vi.fn(() => json({}, 404)));
    await initI18n("ru");
  });
  beforeEach(() => {
    marks = [];
    status = 200;
    vi.stubGlobal("fetch", vi.fn((url: string, init?: RequestInit) => {
      if (url.endsWith("/mark")) { marks.push([url, JSON.parse(String(init?.body))]); return json({}, status); }
      if (url.includes("lookup?q=run")) return json(url.endsWith("=run") ? { id: 7, slug: "run", word: "run", mark: "" } : { id: 9, slug: "runner", word: "runner" });
      return json({}, 404);
    }));
    root = createRoot(document.createElement("div"));
  });
  afterEach(() => { act(() => root.unmount()); vi.unstubAllGlobals(); });

  it("кладёт начальную форму, повторное нажатие возвращает", async () => {
    const seen = vi.fn();
    window.addEventListener(PROGRESS_EVENT, seen);
    act(() => root.render(<WordPopup word="running" lang="en" x={5} y={5} onClose={() => undefined} />));
    await flush();
    expect(document.querySelector("[data-testid=word-sort]")!.textContent).toContain("run");
    act(() => button("НЕ ЗНАЮ").click());
    await flush();
    act(() => button("НЕ ЗНАЮ").click());
    await flush();
    expect(marks).toEqual(["unknown", ""].map((mark) => ["/api/english/mark", { word_id: 7, slug: "run", mark }]));
    expect(seen).toHaveBeenCalledTimes(2);
    window.removeEventListener(PROGRESS_EVENT, seen);
  });

  it("похожее слово не подменяет настоящее; у русской книги отметок нет", async () => {
    act(() => root.render(<WordPopup word="runn" lang="de" x={5} y={5} onClose={() => undefined} />));
    await flush();
    expect(button("НЕ ЗНАЮ").disabled).toBe(true);
    act(() => root.render(<WordPopup word="дом" lang="ru" x={5} y={5} onClose={() => undefined} />));
    expect(document.querySelector("[data-testid=word-sort]")).toBeNull();
  });

  it("без входа говорит, что нужен вход", async () => {
    status = 401;
    act(() => root.render(<WordPopup word="run" lang="de" x={5} y={5} onClose={() => undefined} />));
    await flush();
    act(() => button("✓").click());
    await flush();
    expect(document.querySelector("[data-testid=word-sort] [role=alert]")!.textContent).toContain("Войдите");
    expect(button("✓").getAttribute("aria-pressed")).toBe("false");
  });

  it("удержание открывает карточку, а первое нажатие в ней не теряется", async () => {
    const page = document.body.appendChild(document.createElement("div"));
    const own = createRoot(page);
    const clicked = vi.fn();
    const Page = () => { const h = useWordHold("de"); return <div {...h.on}>{h.card}<p onClick={clicked}>Ich mag run</p></div>; };
    act(() => own.render(<Page />));
    const p = page.querySelector("p")!;
    const range = { getClientRects: () => [{ left: 0, right: 99, top: 0, bottom: 99 }], setStart: () => undefined, setEnd: () => undefined };
    Object.assign(document, { caretPositionFromPoint: () => ({ offsetNode: p.firstChild, offset: 9 }) });
    const create = vi.spyOn(document, "createRange").mockReturnValue(range as unknown as Range);
    const press = async (ms: number) => {
      act(() => { p.dispatchEvent(new MouseEvent("pointerdown", { bubbles: true, button: 0, clientX: 5, clientY: 5 })); });
      await act(() => new Promise((r) => setTimeout(r, ms)));
      act(() => { p.dispatchEvent(new MouseEvent("pointerup", { bubbles: true })); });
    };
    await press(60);
    await act(() => new Promise((r) => setTimeout(r, 450)));
    expect(document.querySelector(".sr-book-word")).toBeNull();
    await press(480);
    await flush();
    expect(document.querySelector(".sr-book-word strong")!.textContent).toBe("run");
    act(() => button("НЕ ЗНАЮ").click());                       // отпустили в стороне: щелчка по слову не было
    await flush();
    expect(marks).toEqual([["/api/languages/de/mark", { slug: "run", mark: "unknown" }]]);
    act(() => document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" })));
    expect(document.querySelector(".sr-book-word")).toBeNull();
    await press(480);
    act(() => p.click());                                       // отпустили на слове: страница щелчка не видит
    expect(clicked).not.toHaveBeenCalled();
    act(() => own.unmount());
    create.mockRestore();
    page.remove();
  });
});
