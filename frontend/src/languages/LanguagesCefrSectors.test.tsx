/** Обзор языка: секторы — уровни CEFR A1–C2 с числами и сегментами, как на десктопе. */
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { initI18n } from "../i18n/setup";
import LanguagesOverview from "./LanguagesOverview";
import type { LanguagePlugin, LanguageProgress } from "./types";

const PLUGIN: LanguagePlugin = {
  code: "de",
  name: "Немецкий",
  native_name: "Deutsch",
  flag: "🇩🇪",
  sections: ["words", "cefr"],
  freq_sets: [],
  cefr_levels: ["A1", "A2"],
};

const PROGRESS = {
  xp: { total: 1500, by_day: {}, best_streak: 0, awarded: {} },
  cards: {},
  words: {},
  settings: { daily_goal: 30, session_len: 10 },
  attempts: [],
} as unknown as LanguageProgress;

const LEVELS = {
  total: 2,
  levels: [
    { id: "A1", title: "A1", total: 306, known: 0, pct: 0, unlocked: true },
    { id: "A2", title: "A2", total: 602, known: 301, pct: 50, unlocked: true },
  ],
};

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
      if (url.includes("/cefr/levels")) return new Response(JSON.stringify(LEVELS), { status: 200 }) as Response;
      if (url.includes("/overview")) {
        return new Response(JSON.stringify({ due: 3, new_available: 20, streak: 0, best_streak: 2, session_len: 10 }), { status: 200 }) as Response;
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
    root.render(
      <LanguagesOverview
        plugin={{ ...PLUGIN, counts: { vocab: 18222, examples: 0, levels: 6, lessons: 0, drills: 0, tables: 0 } } as never}
        progress={PROGRESS}
        settings={PROGRESS.settings}
        whCount={0}
        onStartLesson={() => undefined}
        onQuickMission={() => undefined}
        onOpenSet={() => undefined}
        onScanWord={() => undefined}
        onBack={() => undefined}
      />,
    );
  });
  await act(async () => {
    await Promise.resolve();
  });
}

describe("секторы CEFR", () => {
  it("рисует по сектору на каждый уровень", async () => {
    await mount();
    const sectors = container.querySelectorAll("[data-cefr]");
    expect(sectors).toHaveLength(2);
  });

  it("показывает число слов уровня", async () => {
    await mount();
    expect(container.querySelector('[data-cefr="A1"]')!.textContent).toContain("306");
    expect(container.querySelector('[data-cefr="A2"]')!.textContent).toContain("602");
  });

  it("показывает «знаю N / M» и заполняет сегменты", async () => {
    await mount();
    const a2 = container.querySelector('[data-cefr="A2"]')!;
    expect(a2.textContent).toContain("знаю 301 / 602");
    const bars = a2.querySelectorAll(".lang-sector-bar.on");
    expect(bars).toHaveLength(5);
  });

  it("пустой уровень остаётся без заполненных сегментов", async () => {
    await mount();
    const a1 = container.querySelector('[data-cefr="A1"]')!;
    expect(a1.querySelectorAll(".lang-sector-bar.on")).toHaveLength(0);
  });
});
