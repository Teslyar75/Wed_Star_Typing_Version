// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { createRoot, type Root } from "react-dom/client";
import { act } from "react";
import "../i18n/setup";
import PhrasalVerbsPage, { visibleEntries, type PhrasalVerb } from "./PhrasalVerbsPage";

const DATA: PhrasalVerb[] = [
  { verb: "give", ru: "давать", entries: [
    { id: "give-up", phrase: "give up / give in", particles: ["up"], meaning_ru: "Сдаваться", level: "A2",
      examples: [{ en: "Never give up!", ru: "Никогда не сдавайся!" }] },
    { id: "give-off", phrase: "give off", particles: ["off"], meaning_ru: "Выделять, испускать", level: "B2",
      examples: [{ en: "This fire is giving off a lot of smoke!", ru: "Этот костёр сильно дымит!" }] },
  ] },
  { verb: "look", ru: "смотреть", entries: [
    { id: "look-up", phrase: "look up", particles: ["up"], meaning_ru: "Найти в словаре", level: "A2",
      examples: [{ en: "I look up new words in an online dictionary.", ru: "Я ищу новые слова в онлайн-словаре." }] },
  ] },
];

async function settle() {
  for (let i = 0; i < 6; i += 1) await new Promise((r) => setTimeout(r, 0));
}

describe("visibleEntries", () => {
  it("shows the selected verb, searches across all verbs, filters by level", () => {
    expect(visibleEntries(DATA, "give", "", null).map((e) => e.id)).toEqual(["give-up", "give-off"]);
    expect(visibleEntries(DATA, "give", "dictionary", null).map((e) => e.id)).toEqual(["look-up"]);
    expect(visibleEntries(DATA, "give", "", "B2").map((e) => e.id)).toEqual(["give-off"]);
  });
});

describe("PhrasalVerbsPage", () => {
  let host: HTMLDivElement;
  let root: Root;
  beforeEach(() => {
    globalThis.fetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("/api/english/phrasal-verbs")) {
        return new Response(JSON.stringify({ version: 1, verbs: DATA }), { status: 200 });
      }
      return new Response(JSON.stringify({ ok: false }), { status: 200 });
    }) as typeof fetch;
    host = document.createElement("div");
    document.body.appendChild(host);
    root = createRoot(host);
  });
  afterEach(() => {
    act(() => root.unmount());
    host.remove();
  });

  it("renders the left verb list, switches verbs, toggles ☰ and ⛶", async () => {
    await act(async () => { root.render(<PhrasalVerbsPage />); await settle(); });
    expect(globalThis.fetch).toHaveBeenCalledWith("/api/english/phrasal-verbs", expect.anything());
    expect(host.querySelectorAll("[data-phrasal-verb]").length).toBe(2);
    expect(host.querySelectorAll("[data-phrasal-entry]").length).toBe(2);
    await act(async () => { (host.querySelector('[data-phrasal-verb="look"]') as HTMLButtonElement).click(); });
    expect(host.querySelector('[data-phrasal-entry="look-up"]')).not.toBeNull();
    const page = host.querySelector('[data-testid="phrasal-page"]') as HTMLElement;
    await act(async () => { (host.querySelector("[data-phrasal-burger]") as HTMLButtonElement).click(); });
    expect(page.className).toContain("is-menu-closed");
    await act(async () => { (host.querySelector("[data-phrasal-screen]") as HTMLButtonElement).click(); });
    expect(page.className).toContain("is-focus");
  });

  it("hides Russian translation by default and toggles via checkbox", async () => {
    await act(async () => { root.render(<PhrasalVerbsPage />); await settle(); });
    const cb = host.querySelector("[data-phrasal-hide-ru]") as HTMLInputElement;
    expect(cb.checked).toBe(true);
    expect(host.querySelector('[data-phrasal-ru="give-up"]')).toBeNull();
    expect(host.querySelector('[data-phrasal-ex-ru="give-up"]')).toBeNull();

    await act(async () => { cb.click(); });
    expect(cb.checked).toBe(false);
    expect(host.querySelector('[data-phrasal-ru="give-up"]')?.textContent).toBe("Сдаваться");
    expect(host.querySelector('[data-phrasal-ex-ru="give-up"]')?.textContent).toBe("Никогда не сдавайся!");

    await act(async () => { cb.click(); });
    expect(cb.checked).toBe(true);
    expect(host.querySelector('[data-phrasal-ru="give-up"]')).toBeNull();
  });

  it("temporarily peeks English hint and Russian translation without changing checkbox", async () => {
    await act(async () => { root.render(<PhrasalVerbsPage />); await settle(); });
    const cb = host.querySelector("[data-phrasal-hide-ru]") as HTMLInputElement;
    expect(cb.checked).toBe(true);

    const hintBtn = host.querySelector('[data-phrasal-hint="give-up"]') as HTMLButtonElement;
    await act(async () => { hintBtn.click(); });
    expect(cb.checked).toBe(true);
    expect(host.querySelector('[data-phrasal-hint-box="give-up"]')?.textContent).toContain("give up");
    expect(host.querySelector('[data-phrasal-ru="give-up"]')?.textContent).toBe("Сдаваться");
    expect(host.querySelector('[data-phrasal-ru="give-off"]')).toBeNull();

    await act(async () => { hintBtn.click(); });
    expect(cb.checked).toBe(true);
    expect(host.querySelector('[data-phrasal-hint-box="give-up"]')).toBeNull();
    expect(host.querySelector('[data-phrasal-ru="give-up"]')).toBeNull();
  });

  it("opens MicTransmit pronunciation scanner on card mic button click", async () => {
    await act(async () => { root.render(<PhrasalVerbsPage />); await settle(); });
    expect(host.querySelector('[data-phrasal-scanner="give-up"]')).toBeNull();
    const micBtn = host.querySelector('[data-phrasal-mic="give-up"]') as HTMLButtonElement;
    await act(async () => { micBtn.click(); await settle(); });
    expect(host.querySelector('[data-phrasal-scanner="give-up"]')).not.toBeNull();
  });
});
