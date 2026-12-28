// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { buildUplinkSegments } from "../bridge/uplinkSegments";
import { initI18n } from "../i18n/setup";
import { useCabin } from "../settings/cabinStore";
import { getTrStore, uplinkDst } from "../speedread/trCache";
import CardSentencesModal from "./CardSentencesModal";
import { isForeignCards, joinCards, lookupCards, rememberCards, type CardSentence } from "./cardSentences";
import { DEFAULT_CARGO_OPTS, processText } from "./processText";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const ES: CardSentence[] = [
  { slug: "acabar", word: "acabar", en: "Acabo de salir.", ru: "Я щойно вийшов.", tr_lang: "uk" },
  { slug: "que", word: "qué", en: "¿Qué es eso?", ru: "Що це?", tr_lang: "uk" },
];

beforeEach(() => localStorage.clear());

describe("предложения из карточек", () => {
  it("помнит язык и перевод, обычный текст не трогает", () => {
    rememberCards("es", ES);
    const text = joinCards(ES);
    expect(lookupCards(text)?.known.get("Acabo de salir.")).toEqual({ tr: "Я щойно вийшов.", trLang: "uk" });
    expect(isForeignCards(text)).toBe(true);
    expect(lookupCards("Обычный текст")).toBeNull();
    expect(lookupCards(text + "\nодна\nдве\nтри")).toBeNull();
  });

  it("испанские слова не режутся, у каждого предложения свой перевод", () => {
    rememberCards("es", ES);
    const text = joinCards(ES);
    localStorage.setItem("st_cargo_opts", JSON.stringify({ ...DEFAULT_CARGO_OPTS, glue: false }));
    const adapted = processText(text, { ...DEFAULT_CARGO_OPTS, glue: false });
    expect(adapted).toBe("acabo de salir qué es eso");
    const segs = buildUplinkSegments(adapted, text);
    expect(segs.map((s) => [adapted.slice(s.start, s.end), s.tr, s.lang])).toEqual([
      ["acabo de salir", "Я щойно вийшов.", "es"],
      ["qué es eso", "Що це?", "es"],
    ]);
  });
});

describe("направление перевода под набором", () => {
  it("язык интерфейса, а настройка UPLINK важнее", async () => {
    await initI18n("uk");
    expect([uplinkDst("en"), uplinkDst("uk")]).toEqual(["uk", "en"]);
    expect(document.cookie).toContain("st_ui_lang=uk");
    getTrStore("en").put("cat", "кіт");
    useCabin.setState({ uplinkTarget: "de" });
    expect(uplinkDst("en")).toBe("de");
    expect(getTrStore("en").cached("cat")).toBeNull();
    useCabin.setState({ uplinkTarget: "" });
    expect(getTrStore("en").cached("cat")).toBe("кіт");
  });
});

describe("окно", () => {
  let root: Root;
  let box: HTMLDivElement;
  afterEach(() => act(() => root.unmount()));

  it("отдаёт отмеченные предложения и запоминает переводы", async () => {
    await initI18n("ru");
    const urls: string[] = [];
    vi.stubGlobal("fetch", async (u: string) => {
      urls.push(u);
      return new Response(JSON.stringify({ lang: "en", source: "study", sources: [{ id: "study", name: "", count: 2 }], total: 2, offset: 0, items: ES }));
    });
    const got: [string, boolean][] = [];
    box = document.body.appendChild(document.createElement("div"));
    root = createRoot(box);
    localStorage.setItem("st_path:en", JSON.stringify({ level: "A1", n: 2 }));
    localStorage.setItem("st_cargo_cards_opts", JSON.stringify({ source: "known" }));
    await act(async () => root.render(<CardSentencesModal onClose={() => {}} onText={(x, a) => got.push([x, a])} />));
    expect(urls[0]).toContain("/api/typing-cards/en?source=lesson&per_word=1&offset=0&limit=20&level=A1&n=2");
    expect(document.body.textContent).toContain("Предложения 1–2 из 2");
    await act(async () => document.body.querySelectorAll<HTMLInputElement>("input[type=checkbox]")[0]!.click());
    const btn = [...document.body.querySelectorAll("button")].find((b) => b.textContent === "ДОБАВИТЬ В КОНЕЦ")!;
    await act(async () => btn.click());
    expect(got).toEqual([["¿Qué es eso?", true]]);
    expect(lookupCards("¿Qué es eso?")?.lang).toBe("en");
    vi.unstubAllGlobals();
  });
});
