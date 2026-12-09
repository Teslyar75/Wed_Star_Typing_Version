/** Наборы языка: уровень CEFR делится на блоки по 50 слов, как на десктопе. */
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { initI18n } from "../i18n/setup";
import LanguagesSetsPage from "./LanguagesSetsPage";
import type { LanguageProgress, LanguageProfile } from "./types";

const PROFILE = {
  code: "de",
  name: "Немецкий",
  native_name: "Deutsch",
  flag: "🇩🇪",
  sections: ["words", "cefr"],
  counts: { vocab: 18222, examples: 0, levels: 6, lessons: 0, drills: 0, tables: 0 },
  glosses: { ru: 0, en: 0 },
} as unknown as LanguageProfile;

const PROGRESS = {
  xp: { total: 0, by_day: {}, best_streak: 0, awarded: {} },
  cards: {},
  words: {},
  settings: { daily_goal: 30, session_len: 10 },
  attempts: [],
} as unknown as LanguageProgress;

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
    vi.fn(async (url: string) => {
      calls.push(url);
      if (url.includes("/sets")) return new Response(JSON.stringify([]), { status: 200 }) as Response;
      if (url.includes("/cefr/levels")) {
        return new Response(
          JSON.stringify({
            total: 1,
            levels: [{ id: "A1", title: "A1", total: 306, known: 0, pct: 0, unlocked: true }],
          }),
          { status: 200 },
        ) as Response;
      }
      if (url.includes("/cefr/A1")) {
        return new Response(JSON.stringify({ level: "A1", total: 306, words: [], page: 0, pages: 13 }), {
          status: 200,
        }) as Response;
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

async function mountAndOpenA1() {
  await act(async () => {
    root.render(
      <LanguagesSetsPage
        lang={"de" as never}
        profile={PROFILE}
        progress={PROGRESS}
        settings={PROGRESS.settings}
        onOpenScanner={() => undefined}
        onStartMission={() => undefined}
        onLearnCards={() => undefined}
        onDuck={() => undefined}
      />,
    );
  });
  await act(async () => {
    await Promise.resolve();
  });
  const cefrTab = [...container.querySelectorAll("button")].find((b) =>
    b.textContent?.includes("CEFR"),
  )!;
  await act(async () => cefrTab.click());
  await act(async () => {
    await Promise.resolve();
  });
  const card = [...container.querySelectorAll("button")].find((b) => b.textContent?.trim() === "A1");
  if (!card) throw new Error("A1 chip missing");
  await act(async () => card.click());
  await act(async () => {
    await Promise.resolve();
  });
}

describe("блоки набора", () => {
  it("делит уровень 306 слов на 7 блоков по 50", async () => {
    await mountAndOpenA1();
    const blocks = container.querySelectorAll('[data-testid="lang-blocks"] .lang-block');
    expect(blocks).toHaveLength(7);
  });

  it("показывает номер блока и общее число слов", async () => {
    await mountAndOpenA1();
    expect(container.textContent).toContain("блок 1 из 7");
    expect(container.textContent).toContain("306");
  });

  it("переход на второй блок грузит слова с offset 50", async () => {
    await mountAndOpenA1();
    const blocks = container.querySelectorAll<HTMLElement>('[data-testid="lang-blocks"] .lang-block');
    await act(async () => blocks[1]!.click());
    await act(async () => {
      await Promise.resolve();
    });
    // Блок 2 начинается со слова 50; страница = 50 / 24 = 2 (нулевая — 0).
    expect(calls.some((url) => url.includes("/cefr/A1") && url.includes("page=2"))).toBe(true);
    expect(container.textContent).toContain("блок 2 из 7");
  });
});
