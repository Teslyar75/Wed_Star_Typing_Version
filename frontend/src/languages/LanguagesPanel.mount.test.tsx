/** Панель иностранных языков: сканер — не отдельная вкладка, слова открываются на экране «Наборы». */
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { initI18n } from "../i18n/setup";
import { LANGUAGES_PAGES } from "../shell/routes";
import LanguagesPanel from "./LanguagesPanel";

vi.mock("./LanguagesScannerPage", () => ({
  default: ({ initialQuery }: { initialQuery?: string }) => <div data-testid="scanner-stub" data-word={initialQuery} />,
}));

const PROFILE = {
  code: "de",
  name: "Немецкий",
  native_name: "Deutsch",
  flag: "🇩🇪",
  sections: ["words", "cefr"],
  counts: { vocab: 10, examples: 0, levels: 1, lessons: 0, drills: 0, tables: 0 },
  glosses: { ru: 0, en: 0 },
};

let container: HTMLDivElement;
let root: Root;

beforeAll(async () => {
  await initI18n("ru");
});

beforeEach(() => {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) => {
      const u = String(url);
      let body: unknown = {};
      if (u.endsWith("/api/languages")) body = [];
      else if (u.endsWith("/api/languages/de")) body = PROFILE;
      else if (u.includes("/progress")) body = { xp: { total: 0, by_day: {} }, cards: {}, words: {}, settings: {}, attempts: [] };
      else if (u.endsWith("/sets")) body = [];
      else if (u.includes("/cefr/levels")) body = { total: 0, levels: [] };
      return new Response(JSON.stringify(body), { status: 200 });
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

describe("LanguagesPanel: наборы и сканер на одном экране", () => {
  it("в меню нет вкладки «Сканер», LANGUAGES_PAGES её не содержит", async () => {
    await act(async () => {
      root.render(<LanguagesPanel initialLang={"de" as never} />);
    });
    await flush();
    await flush();
    expect(container.querySelector('[data-lang-nav="lessons"]')).not.toBeNull();
    await act(async () => (container.querySelector('[data-lang-group="words"]') as HTMLButtonElement).click());
    expect(container.querySelector('[data-lang-nav="sets"]')).not.toBeNull();
    expect(container.querySelector('[data-lang-nav="scanner"]')).toBeNull();
    expect((LANGUAGES_PAGES as readonly string[]).includes("scanner")).toBe(false);
  });

  it("вкладка «Уроки» показывает доступные уроки языка и ведёт в наборы CEFR", async () => {
    await act(async () => {
      root.render(<LanguagesPanel initialLang={"de" as never} />);
    });
    await flush();
    await flush();
    const lessonsBtn = container.querySelector('[data-lang-nav="lessons"]') as HTMLButtonElement;
    expect(lessonsBtn).not.toBeNull();
    await act(async () => {
      lessonsBtn.click();
    });
    await flush();
    const ids = Array.from(container.querySelectorAll<HTMLElement>("[data-lesson-id]")).map(
      (n) => n.dataset.lessonId,
    );
    // PROFILE.sections = ["words", "cefr"]: доступны поиск слова и наборы CEFR.
    expect(ids).toEqual(["search", "cefr"]);
    await act(async () => {
      (container.querySelector('[data-lesson-id="cefr"]') as HTMLButtonElement).click();
    });
    await flush();
    expect((container.querySelector("[data-testid=lang-panel]") as HTMLElement).dataset.langPage).toBe("sets");
    const active = container.querySelector(".lang-tabs .lang-sm-chip.on");
    expect(active?.textContent).toContain("CEFR");
  });

  it("поиск слова в шапке открывает экран «Наборы» с этим словом в сканере", async () => {
    await act(async () => {
      root.render(<LanguagesPanel initialLang={"de" as never} />);
    });
    await flush();
    await flush();
    const input = container.querySelector(".lang-scan-input") as HTMLInputElement;
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
    await act(async () => {
      setter.call(input, "Haus");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await act(async () => {
      (container.querySelector(".lang-scan-form") as HTMLFormElement).dispatchEvent(
        new Event("submit", { bubbles: true, cancelable: true }),
      );
    });
    await flush();
    expect((container.querySelector("[data-testid=lang-panel]") as HTMLElement).dataset.langPage).toBe("sets");
    expect(container.querySelector(".lang-sets")).not.toBeNull();
    expect((container.querySelector("[data-testid=scanner-stub]") as HTMLElement).dataset.word).toBe("Haus");
  });
});
