/** Грамматика: кнопка «ЭКРАН» оставляет только урок, Esc возвращает всё назад. */
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { initI18n } from "../i18n/setup";
import GrammarPage from "./GrammarPage";

let container: HTMLDivElement;
let root: Root;

beforeAll(async () => {
  await initI18n("ru");
  if (!("ResizeObserver" in globalThis)) {
    class RO {
      observe() {}
      unobserve() {}
      disconnect() {}
    }
    (globalThis as unknown as { ResizeObserver: typeof RO }).ResizeObserver = RO;
  }
});

beforeEach(() => {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) => {
      if (url.includes("/grammar/index")) {
        return new Response(
          JSON.stringify({
            total: 1,
            levels: ["a1"],
            sources: [{ id: "murphy", total: 1, levels: ["a1"] }],
            modules: [{ id: "present", title: "Present" }],
            lessons: [{ id: 1, n: 1, number: 1, level: "a1", module: "present", title: "Глагол be" }],
          }),
          { status: 200 },
        ) as Response;
      }
      return new Response(JSON.stringify({}), { status: 200 }) as Response;
    }),
  );
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root?.unmount());
  container?.remove();
  vi.unstubAllGlobals();
});

async function mount() {
  await act(async () => {
    root.render(<GrammarPage />);
  });
}

describe("грамматика: режим ЭКРАН", () => {
  it("кнопка есть и сначала режим выключен", async () => {
    await mount();
    const btn = container.querySelector("[data-gram-screen]");
    expect(btn).not.toBeNull();
    expect(container.querySelector(".en-grammar")!.className).not.toContain("is-focus");
  });

  it("включает режим только урока", async () => {
    await mount();
    const btn = container.querySelector<HTMLElement>("[data-gram-screen]")!;
    await act(async () => btn.click());
    const page = container.querySelector(".en-grammar")!;
    expect(page.className).toContain("is-focus");
    expect(btn.getAttribute("aria-pressed")).toBe("true");
  });

  it("Esc возвращает навигацию", async () => {
    await mount();
    const btn = container.querySelector<HTMLElement>("[data-gram-screen]")!;
    await act(async () => btn.click());
    await act(async () => {
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    });
    expect(container.querySelector(".en-grammar")!.className).not.toContain("is-focus");
  });
});
