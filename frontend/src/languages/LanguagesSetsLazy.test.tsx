/** Наборы языка и сканер на одном экране: подгрузка по 30, внешнее слово, режим фокуса. */
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { initI18n } from "../i18n/setup";
import LanguagesSetsPage from "./LanguagesSetsPage";
import type { LanguageProfile } from "./types";

vi.mock("./LanguagesScannerPage", () => ({
  default: ({
    initialQuery,
    initialFocus,
    onFocusChange,
  }: {
    initialQuery?: string;
    initialFocus?: boolean;
    onFocusChange?: (on: boolean) => void;
  }) => (
    <div data-testid="scanner-stub" data-word={initialQuery} data-focus={String(!!initialFocus)}>
      <button type="button" data-testid="focus-on" onClick={() => onFocusChange?.(true)}>
        focus
      </button>
    </div>
  ),
}));

const PROFILE = {
  code: "de",
  name: "Немецкий",
  native_name: "Deutsch",
  flag: "🇩🇪",
  sections: ["words", "cefr"],
  counts: { vocab: 18222, examples: 0, levels: 6, lessons: 0, drills: 0, tables: 0 },
  glosses: { ru: 0, en: 0 },
} as unknown as LanguageProfile;

const TOTAL = 95;
const word = (i: number) => ({ id: i + 1, slug: `w${i + 1}`, word: `w${i + 1}`, rank: i + 1, pos: "noun", known: false });

let container: HTMLDivElement;
let root: Root;
let calls: string[];

beforeAll(async () => {
  await initI18n("ru");
});

beforeEach(() => {
  calls = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) => {
      calls.push(url);
      if (/\/sets\/top/.test(url)) {
        const p = new URL(url, "http://x").searchParams;
        const offset = Number(p.get("offset") || 0);
        const limit = Number(p.get("limit") || 24);
        const items = Array.from({ length: Math.max(0, Math.min(limit, TOTAL - offset)) }, (_, k) => word(offset + k));
        return new Response(JSON.stringify({ set_id: "top", total: TOTAL, offset, items, unlocked: true }), { status: 200 });
      }
      if (url.endsWith("/sets")) {
        return new Response(
          JSON.stringify([{ id: "top", title: "top", name: "top", total: TOTAL, known: 0, pct: 0, unlocked: true, hint: "" }]),
          { status: 200 },
        );
      }
      return new Response(JSON.stringify({ total: 0, levels: [] }), { status: 200 });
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

async function flush() {
  await act(async () => {
    await new Promise((r) => setTimeout(r, 0));
  });
}

async function mount(extra: { initialWord?: string; pinWord?: boolean } = {}) {
  await act(async () => {
    root.render(
      <LanguagesSetsPage
        lang={"de" as never}
        profile={PROFILE}
        onStartMission={() => undefined}
        onLearnCards={() => undefined}
        onDuck={() => undefined}
        {...extra}
      />,
    );
  });
  await flush();
  await flush();
}

const stub = () => container.querySelector("[data-testid=scanner-stub]") as HTMLElement;

describe("наборы языка и сканер на одном экране", () => {
  it("список подгружается порциями по 30 (как CHUNK=30 на десктопе)", async () => {
    await mount();
    expect(container.querySelectorAll(".lang-sm-tile").length).toBe(30);
    expect(calls.some((u) => /\/sets\/top/.test(u) && u.includes("limit=30"))).toBe(true);
    const list = container.querySelector('[data-testid="lang-sm-grid"]') as HTMLElement;
    await act(async () => {
      list.dispatchEvent(new Event("scroll"));
    });
    await flush();
    expect(container.querySelectorAll(".lang-sm-tile").length).toBe(60);
    expect(calls.some((u) => u.includes("offset=30") && u.includes("limit=30"))).toBe(true);
    // постраничного переключателя больше нет
    expect(container.querySelector(".lang-sm-pager")).toBeNull();
  });

  it("смена слова не сбрасывает режим фокуса, список остаётся на экране", async () => {
    await mount();
    expect(stub().dataset.focus).toBe("false");
    await act(async () => {
      (container.querySelector("[data-testid=focus-on]") as HTMLButtonElement).click();
    });
    const bodies = container.querySelectorAll<HTMLButtonElement>(".lang-sm-tile-body");
    await act(async () => {
      bodies[4]!.click();
    });
    expect(stub().dataset.word).toBe("w5");
    expect(stub().dataset.focus).toBe("true");
    expect(container.querySelectorAll(".lang-sm-tile").length).toBe(30);
  });

  it("слово, заданное извне (pinWord), не подменяется первым словом набора", async () => {
    await mount({ initialWord: "zzz-outside", pinWord: true });
    expect(stub().dataset.word).toBe("zzz-outside");
  });
});
