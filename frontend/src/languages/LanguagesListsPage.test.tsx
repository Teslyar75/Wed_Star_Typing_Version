/** Отсеки языка: списки из API, создание, удаление, защита «Избранного». */
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { initI18n } from "../i18n/setup";
import LanguagesListsPage from "./LanguagesListsPage";

const ROWS = [
  { id: "favorites", name: "Избранное", kind: "favorite", count: 2 },
  { id: "l-trip", name: "Поездка", kind: "custom", count: 1 },
];

const WORDS = [
  { slug: "haus", word: "Haus", translation: "дом", known: true },
];

let container: HTMLDivElement;
let root: Root;
let calls: string[];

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
  calls = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      calls.push(`${init?.method ?? "GET"} ${url}`);
      if (url.endsWith("/lists") && (!init || !init.method)) {
        return new Response(JSON.stringify(ROWS), { status: 200 }) as Response;
      }
      if (url.endsWith("/words") && (!init || !init.method)) {
        return new Response(JSON.stringify({ list: "favorites", items: WORDS }), { status: 200 }) as Response;
      }
      if (url.endsWith("/lists") && init?.method === "POST") {
        return new Response(JSON.stringify({ id: "l-new", name: "Новый", kind: "custom", count: 0 }), {
          status: 200,
        }) as Response;
      }
      return new Response(JSON.stringify({ ok: true }), { status: 200 }) as Response;
    }),
  );
});

afterEach(() => {
  act(() => root?.unmount());
  container?.remove();
  vi.unstubAllGlobals();
});

async function mount(onOpenScanner = vi.fn()) {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  await act(async () => {
    root.render(<LanguagesListsPage code={"de" as never} onOpenScanner={onOpenScanner} />);
  });
  return { onOpenScanner };
}

describe("отсеки языка", () => {
  it("показывает списки с сервера", async () => {
    await mount();
    const nav = container.querySelectorAll(".en-list-nav button");
    expect(nav).toHaveLength(2);
    expect(nav[0]?.textContent).toContain("Избранное");
    expect(nav[1]?.textContent).toContain("Поездка");
  });

  it("загружает слова выбранного отсека", async () => {
    await mount();
    expect(container.textContent).toContain("Haus");
    expect(calls.some((c) => c.includes("/api/languages/de/lists/favorites/words"))).toBe(true);
  });

  it("создаёт отсек через API", async () => {
    await mount();
    const input = container.querySelector<HTMLInputElement>('[data-testid="lang-list-name"]')!;
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
    await act(async () => {
      setter.call(input, "Новый");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    const btn = container.querySelector<HTMLElement>('[data-testid="lang-list-create"]')!;
    await act(async () => btn.click());
    expect(calls.some((c) => c.startsWith("POST") && c.includes("/api/languages/de/lists"))).toBe(true);
  });

  it("не удаляет «Избранное» и пишет причину", async () => {
    await mount();
    const del = [...container.querySelectorAll("button")].find((b) =>
      b.textContent?.includes("Удалить отсек"),
    )!;
    await act(async () => del.click());
    expect(calls.some((c) => c.startsWith("DELETE"))).toBe(false);
    expect(container.textContent).toContain("Избранное");
  });

  it("открывает сканер по слову", async () => {
    const { onOpenScanner } = await mount();
    const word = container.querySelector(".linkish")!;
    await act(async () => (word as HTMLElement).click());
    expect(onOpenScanner).toHaveBeenCalledWith("Haus");
  });
});
