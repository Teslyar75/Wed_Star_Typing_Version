// @vitest-environment jsdom
/** Место печати книги переживает практику по карточкам и смену книги. */
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import BridgeScreen from "../bridge/BridgeScreen";
import { initI18n } from "../i18n/setup";
import { sendTextToBridge } from "../library/sendToBridge";
import { isCardsText, rememberCards } from "./cardSentences";
import CargoPanel from "./CargoPanel";
import {
  clearTypingSession,
  loadCargoBoard,
  PENDING_CARGO_KEY,
  saveCargoBoard,
  typingPlace,
  typingPlaceOfBook,
} from "./processText";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const BOOK = "it was a bright cold day in april";
const OTHER = "call me ishmael some years ago";
const CARDS = "Der Hund schläft.";
let root: Root | null = null;
let host: HTMLDivElement;

beforeEach(async () => {
  localStorage.clear();
  sessionStorage.clear();
  vi.stubGlobal("fetch", async (url: string) =>
    String(url).includes("/prepared")
      ? new Response(JSON.stringify({ body: String(url).includes("/1/") ? BOOK : OTHER, lang: "en" }))
      : new Response("{}", { status: 404 }),
  );
  await initI18n("ru");
  host = document.createElement("div");
  document.body.append(host);
  rememberCards("de", [{ slug: "hund", word: "Hund", en: CARDS, ru: "Собака спит." }]);
});
afterEach(async () => {
  await act(async () => root?.unmount());
  root = null;
  host.remove();
  vi.unstubAllGlobals();
});
const render = async (el: React.ReactElement) => {
  root = createRoot(host);
  await act(async () => root!.render(el));
};
const pending = () => JSON.parse(sessionStorage.getItem(PENDING_CARGO_KEY) || "null");

describe("место печати книги", () => {
  it("книга с полки продолжается с места и после другой книги", async () => {
    await sendTextToBridge({ textId: 1 });
    saveCargoBoard({ text: BOOK, original: BOOK, index: 12, textId: 1 });
    await sendTextToBridge({ textId: 2 });
    expect(pending().index).toBe(0);
    expect(typingPlaceOfBook(1)?.index).toBe(12);
    await sendTextToBridge({ textId: 1 });
    expect(pending().index).toBe(12);
  });

  it("место, записанное прежней версией на борту, не теряется", async () => {
    localStorage.setItem("st_cargo_board", JSON.stringify({ text: BOOK, original: BOOK, index: 9, textId: 1 }));
    await sendTextToBridge({ textId: 2 });
    expect(typingPlace(BOOK)).toBe(9);
  });

  it("набранная до конца книга начинается сначала", async () => {
    saveCargoBoard({ text: BOOK, original: BOOK, index: 12, textId: 1 });
    clearTypingSession();
    await sendTextToBridge({ textId: 1 });
    expect(pending().index).toBe(0);
  });

  it("набор из карточек не трогает книгу на борту", async () => {
    saveCargoBoard({ text: BOOK, original: BOOK, index: 12, textId: 1 });
    const before = JSON.stringify(loadCargoBoard());
    sessionStorage.setItem(
      PENDING_CARGO_KEY,
      JSON.stringify({ id: "cargo", text: "der hund", original: CARDS, index: 0, cards: true }),
    );
    await render(<BridgeScreen />);
    const input = host.querySelector<HTMLInputElement>(".ghost-input")!;
    const type = async (s: string) => {
      for (const key of s)
        await act(async () => void input.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true })));
    };
    await type("der ");
    window.dispatchEvent(new Event("pagehide"));
    await act(async () => void (await new Promise((r) => setTimeout(r, 500))));
    expect(JSON.stringify(loadCargoBoard())).toBe(before);
    await type("hund");
    await act(async () => void (await new Promise((r) => setTimeout(r, 50))));
    const back = [...document.body.querySelectorAll("button")].find((b) => b.textContent?.includes("Продолжить книгу"))!;
    await act(async () => back.click());
    await type(BOOK.slice(12, 14));
    await act(async () => void (await new Promise((r) => setTimeout(r, 500))));
    expect(loadCargoBoard()).toMatchObject({ text: BOOK, index: 14, textId: 1 });
  });

  it("«Продолжить» в «Своём тексте» ведёт к книге на борту", async () => {
    saveCargoBoard({ text: BOOK, original: BOOK, index: 12, textId: 1 });
    const open = vi.fn();
    await render(<CargoPanel onOpenBridge={open} />);
    const btn = [...host.querySelectorAll("button")].find((b) => b.textContent?.includes("Продолжить с 36%"))!;
    expect(btn.disabled).toBe(false);
    await act(async () => btn.click());
    expect(open).toHaveBeenCalled();
    expect(loadCargoBoard()?.index).toBe(12);
  });

  it("книга с дописанными карточками остаётся книгой", () => {
    expect(isCardsText(CARDS)).toBe(true);
    expect(isCardsText(`${BOOK.repeat(5)}\n${CARDS}`)).toBe(false);
  });
});
