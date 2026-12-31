import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest";
import { initI18n } from "../i18n/setup";
import CargoPanel from "./CargoPanel";
import { loadCargoBoard } from "./processText";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const json = (v: unknown, status = 200) => Promise.resolve(new Response(JSON.stringify(v), { status }));
const flush = () => act(() => new Promise((r) => setTimeout(r, 30)));
let root: Root;
let host: HTMLElement;
const button = (s: string) => [...document.querySelectorAll<HTMLButtonElement>("[data-testid=cargo-shelf] button")].find((b) => b.textContent!.includes(s))!;

beforeAll(async () => {
  vi.stubGlobal("fetch", vi.fn(() => json({}, 404)));
  await initI18n("ru");
});
beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  vi.stubGlobal("fetch", vi.fn((url: string) => {
    if (url === "/api/library") return json([
      { text_id: 3, title: "Dracula", author: "Stoker", lang: "en", words: 900 },
      { text_id: 4, title: "Две колонки", lang: "en", bilingual: true, print_allowed: false },
    ]);
    if (url === "/api/texts/3/content") return json({ body: "Preface.\n\nChapter I. Jonathan." });
    if (url === "/api/texts/3/prepared") return json({ body: "chapter i jonathan", lang: "en", title: "Dracula" });
    return json({}, 404);
  }));
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
});
afterEach(() => { act(() => root.unmount()); host.remove(); vi.unstubAllGlobals(); });

const open = async (onOpenBridge = () => undefined) => {
  act(() => root.render(<CargoPanel onOpenBridge={onOpenBridge} />));
  act(() => host.querySelector<HTMLButtonElement>("[data-testid=cargo-books]")!.click());
  await flush();
};

it("книга с полки попадает в поле, книга с готовым переводом не предлагается", async () => {
  await open();
  expect(document.querySelector("[data-testid=cargo-shelf]")!.textContent).not.toContain("Две колонки");
  act(() => button("В ПОЛЕ").click());
  await flush();
  expect(host.querySelector<HTMLTextAreaElement>(".cargo-editor")!.value).toContain("Jonathan");
  expect(document.querySelector("[data-testid=cargo-shelf]")).toBeNull();
  expect(host.querySelector<HTMLButtonElement>("[data-testid=cargo-trim]")!.disabled).toBe(false);
});

it("«Печатать» сразу отправляет книгу на мостик", async () => {
  const go = vi.fn();
  await open(go);
  act(() => button("ПЕЧАТАТЬ").click());
  await flush();
  expect(go).toHaveBeenCalled();
  expect(loadCargoBoard()).toMatchObject({ text: "chapter i jonathan", textId: 3 });
});
