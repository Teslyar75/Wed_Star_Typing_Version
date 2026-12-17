// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { createRoot, type Root } from "react-dom/client";
import { act } from "react";
import "../i18n/setup";
import PhrasalVerbsPage, { micTargetText, shouldCountRep, visibleEntries, type PhrasalVerb } from "./PhrasalVerbsPage";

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
    try { window.localStorage.clear(); } catch {}
    globalThis.fetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("/api/english/phrasal-verbs/known")) {
        return new Response(JSON.stringify({ ok: true, known_ids: ["give-up"] }), { status: 200 });
      }
      if (url.includes("/api/english/phrasal-verbs/rep-target")) {
        return new Response(JSON.stringify({ target: 10 }), { status: 200 });
      }
      if (url.includes("/api/english/phrasal-verbs")) {
        return new Response(JSON.stringify({ version: 1, verbs: DATA, known_ids: [], reps: { "give-off": 5 }, rep_target: 5 }), { status: 200 });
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

  it("default state shows EN phrase + RU example, hides RU meaning and EN example; checkbox reveals all", async () => {
    await act(async () => { root.render(<PhrasalVerbsPage />); await settle(); });
    const cb = host.querySelector("[data-phrasal-hide-ru]") as HTMLInputElement;
    expect(cb.checked).toBe(true);
    const ruMeaning = host.querySelector('[data-phrasal-ru="give-up"]') as HTMLElement;
    const exRu = host.querySelector('[data-phrasal-ex-ru="give-up"]') as HTMLElement;
    const exEn = host.querySelector('[data-phrasal-ex-en="give-up"]') as HTMLElement;
    expect(ruMeaning.className).toContain("is-hidden");
    expect(exRu.textContent).toBe("Никогда не сдавайся!");
    expect(exEn.className).toContain("is-hidden");

    await act(async () => { cb.click(); });
    expect(cb.checked).toBe(false);
    expect(ruMeaning.className).not.toContain("is-hidden");
    expect(exEn.className).not.toContain("is-hidden");

    await act(async () => { cb.click(); });
    expect(cb.checked).toBe(true);
    expect(ruMeaning.className).toContain("is-hidden");
    expect(exEn.className).toContain("is-hidden");
  });

  it("press-and-hold 💡 reveals RU meaning and EN example, release hides without changing checkbox", async () => {
    await act(async () => { root.render(<PhrasalVerbsPage />); await settle(); });
    const cb = host.querySelector("[data-phrasal-hide-ru]") as HTMLInputElement;
    const hintBtn = host.querySelector('[data-phrasal-hint="give-up"]') as HTMLButtonElement;
    const ru0 = host.querySelector('[data-phrasal-ru="give-up"]') as HTMLElement;
    const en0 = host.querySelector('[data-phrasal-ex-en="give-up"]') as HTMLElement;
    const ru1 = host.querySelector('[data-phrasal-ru="give-off"]') as HTMLElement;

    await act(async () => { hintBtn.dispatchEvent(new Event("pointerdown", { bubbles: true })); });
    expect(cb.checked).toBe(true);
    expect(ru0.className).not.toContain("is-hidden");
    expect(en0.className).not.toContain("is-hidden");
    expect(ru1.className).toContain("is-hidden");

    await act(async () => { hintBtn.dispatchEvent(new Event("pointerup", { bubbles: true })); });
    expect(cb.checked).toBe(true);
    expect(ru0.className).toContain("is-hidden");
    expect(en0.className).toContain("is-hidden");
  });

  it("shared bottom mic panel is always visible, targets example.en of the active card; card / 🎤 click selects", async () => {
    expect(micTargetText(DATA[0].entries[0])).toBe("Never give up!");
    await act(async () => { root.render(<PhrasalVerbsPage />); await settle(); });
    const panel = host.querySelector("[data-phrasal-bottom-mic]") as HTMLElement;
    expect(panel).not.toBeNull();
    expect(panel.getAttribute("data-phrasal-active")).toBe("give-up");
    expect(panel.getAttribute("data-phrasal-expected")).toBe("Never give up!");
    expect(host.querySelectorAll("[data-phrasal-scanner]").length).toBe(0);
    expect((host.querySelector('[data-phrasal-entry="give-up"]') as HTMLElement).className).toContain("is-active");

    await act(async () => { (host.querySelector('[data-phrasal-mic="give-off"]') as HTMLButtonElement).click(); await settle(); });
    expect(panel.getAttribute("data-phrasal-active")).toBe("give-off");
    expect(panel.getAttribute("data-phrasal-expected")).toBe("This fire is giving off a lot of smoke!");
    expect(host.querySelectorAll("[data-phrasal-scanner]").length).toBe(0);
    expect((host.querySelector('[data-phrasal-entry="give-up"]') as HTMLElement).className).not.toContain("is-active");

    await act(async () => { (host.querySelector('[data-phrasal-entry="give-up"]') as HTMLElement).click(); await settle(); });
    expect(panel.getAttribute("data-phrasal-active")).toBe("give-up");

    await act(async () => { (host.querySelector('[data-phrasal-verb="look"]') as HTMLButtonElement).click(); await settle(); });
    expect(panel.getAttribute("data-phrasal-active")).toBe("look-up");
    expect(panel.getAttribute("data-phrasal-expected")).toBe("I look up new words in an online dictionary.");
  });

  it("checkbox «Знаю» marks card with green border, keeps card in list, updates menu counter, persists via API", async () => {
    await act(async () => { root.render(<PhrasalVerbsPage />); await settle(); });
    const knownCb = host.querySelector('[data-phrasal-known="give-up"]') as HTMLInputElement;
    const card = host.querySelector('[data-phrasal-entry="give-up"]') as HTMLElement;
    expect(knownCb.checked).toBe(false);
    expect(card.className).not.toContain("is-known");

    await act(async () => { knownCb.click(); await settle(); });
    expect(knownCb.checked).toBe(true);
    expect(card.className).toContain("is-known");
    expect(host.querySelectorAll("[data-phrasal-entry]").length).toBe(2);
    expect(host.querySelector('[data-phrasal-verb-progress="give"]')?.textContent).toBe("1/2");
    expect(globalThis.fetch).toHaveBeenCalledWith("/api/english/phrasal-verbs/known", expect.objectContaining({ method: "POST" }));
  });

  it("quality reps: threshold >80%, target selector 5/10/15/20, completed badge when count >= target", async () => {
    expect(shouldCountRep(80)).toBe(false);
    expect(shouldCountRep(81)).toBe(true);

    await act(async () => { root.render(<PhrasalVerbsPage />); await settle(); });
    const badge0 = host.querySelector('[data-phrasal-rep="give-up"]') as HTMLElement;
    const badge1 = host.querySelector('[data-phrasal-rep="give-off"]') as HTMLElement;
    expect(badge0.textContent).toBe("0/5");
    expect(badge0.className).not.toContain("is-done");
    expect(badge1.textContent).toBe("✓ 5/5");
    expect(badge1.className).toContain("is-done");

    const btn10 = host.querySelector('[data-phrasal-rep-target="10"]') as HTMLButtonElement;
    await act(async () => { btn10.click(); await settle(); });
    expect(badge0.textContent).toBe("0/10");
    expect(badge1.textContent).toBe("5/10");
    expect(badge1.className).not.toContain("is-done");
    expect(globalThis.fetch).toHaveBeenCalledWith("/api/english/phrasal-verbs/rep-target", expect.objectContaining({ method: "POST" }));
  });
});
