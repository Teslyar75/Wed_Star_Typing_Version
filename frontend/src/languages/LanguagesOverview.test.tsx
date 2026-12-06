/** Сетка языков: плашка как на десктопе — код, нативное имя, уровень, 10 сегментов. */
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { initI18n } from "../i18n/setup";
import LanguagesOverview from "./LanguagesOverview";
import type { LanguagePlugin } from "./types";

const PLUGINS: LanguagePlugin[] = [
  { code: "de", name_target: "Немецкий", name_native: "Deutsch", flag_emoji: "🇩🇪",
    sections: [], freq_sets: [], cefr_levels: [], level: "A1", started: true, segments: 10, segments_total: 10 },
  { code: "en", name_target: "Английский", name_native: "English", flag_emoji: "🇬🇧",
    sections: [], freq_sets: [], cefr_levels: [], level: "B2", started: true, segments: 10, segments_total: 10 },
  { code: "es", name_target: "Испанский", name_native: "Español", flag_emoji: "🇪🇸",
    sections: [], freq_sets: [], cefr_levels: [], level: "A1", started: false, segments: 0, segments_total: 10 },
];

let container: HTMLDivElement;
let root: Root;

beforeAll(async () => {
  await initI18n("ru");
});

afterEach(() => {
  act(() => root?.unmount());
  container?.remove();
});

function mount() {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => {
    root.render(
      <LanguagesOverview plugins={PLUGINS} onSelectLanguage={() => undefined} onScanWord={() => undefined} />,
    );
  });
}

describe("плашки языков", () => {
  it("рисует по плашке на каждый язык", () => {
    mount();
    expect(container.querySelectorAll(".lang-sector")).toHaveLength(3);
  });

  it("код и нативное имя стоят в одной строке по углам", () => {
    mount();
    const tops = container.querySelectorAll(".lang-sector-top");
    expect(tops).toHaveLength(3);
    expect(tops[1]?.textContent).toContain("EN");
    expect(tops[1]?.textContent).toContain("English");
  });

  it("у английского уровень B2", () => {
    mount();
    const en = container.querySelector('[data-lang="en"]')!;
    expect(en.textContent).toContain("B2");
  });

  it("всегда 10 сегментов, заполнено по данным", () => {
    mount();
    const en = container.querySelectorAll('[data-lang="en"] .lang-sector-bar');
    expect(en).toHaveLength(10);
    expect([...en].every((bar) => bar.classList.contains("on"))).toBe(true);
    const es = container.querySelectorAll('[data-lang="es"] .lang-sector-bar');
    expect(es).toHaveLength(10);
    expect([...es].some((bar) => bar.classList.contains("on"))).toBe(false);
  });

  it("начатый язык получает зелёную рамку, новый — нет", () => {
    mount();
    expect(container.querySelector('[data-lang="de"]')!.className).toContain("tone-done");
    expect(container.querySelector('[data-lang="es"]')!.className).toContain("tone-idle");
  });
});
