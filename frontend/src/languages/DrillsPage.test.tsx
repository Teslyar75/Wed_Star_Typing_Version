// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest";
import { initI18n } from "../i18n/setup";
import { speakUtterance } from "../english/speak";
import DrillsPage, { type DrillLaunch } from "./DrillsPage";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
vi.mock("../english/speak", () => ({ speakUtterance: vi.fn(() => () => undefined), stopSpeaking: vi.fn() }));
vi.mock("../english/MicTransmit", () => ({
  default: ({ onResult }: { onResult: (s: number, h: string, a: string[]) => void }) => (
    <button type="button" data-mic onClick={() => onResult(10, "der hund", ["der hund", "der hund schläft"])} />
  ),
}));

const stats = { total: 5, known: 1, again: 0, started: 2 };
const nouns = ["Hund", "Katze"].map((word) => ({
  id: `${word}-noun`, word, ru: "", example: { en: `Der ${word}.`, ru: "Пример." },
  hint: { end: "e", gender: "f", article: "die" },
}));
const text = "Der Hund schläft hier.";

let box: HTMLDivElement;
let root: Root;
let posts: Record<string, unknown>[];

beforeAll(async () => {
  await initI18n("ru");
});

beforeEach(() => {
  posts = [];
  localStorage.clear();
  vi.stubGlobal("fetch", vi.fn(async (input: string, init?: RequestInit) => {
    const url = String(input);
    let body: unknown;
    if (init?.method === "POST") {
      const sent = JSON.parse(String(init.body));
      posts.push(sent);
      body = url.includes("/sounds/") ? { ok: sent.option === "1", right: 1 }
        : url.includes("/meaning/") ? { ok: sent.option === "0", right: 0, why: "Правило.", mate: { text: "Den Mann sieht der Hund.", ru: "Второй смысл" } }
        : url.includes("/shadow/") ? { ok: true, score: 90, heard: "der hund schläft", words: ["hier"] }
        : url.includes("/gender/")
        ? { ok: sent.option === "m", option: "m", gender: "m", full: "der Hund", hint: nouns[0].hint, exception: true }
        : { ok: false, score: 60, marks: [["Der ", "ok"], ["Hund", "miss"]], words: ["Hund"], missed: ["hund-noun"] };
    } else if (url.includes("/drills/gender")) {
      body = { cards: nouns, options: [["m", "der"], ["f", "die"], ["n", "das"]], letters: "" };
    } else if (url.includes("/drills/sounds")) {
      body = { cards: ["a", "b"].map((id) => ({ id, text: "schön", title: "o — ö", options: ["schon", "schön"], means: ["уже", "красивый"] })), options: [], letters: "" };
    } else if (url.includes("/drills/meaning")) {
      body = { cards: [{ id: "m1", text: "Der Mann sieht den Hund.", options: ["Первый смысл", "Второй смысл"] }], options: [], letters: "" };
    } else if (url.includes("/drills/shadow")) {
      body = { cards: ["s1", "s2"].map((id) => ({ id, text, ru: "Собака спит." })), options: [], letters: "" };
    } else if (url.includes("/drills/dictation")) {
      body = { cards: [{ id: "d1", text, ru: "Собака спит.", gaps: [[4, 8], [9, 16]] }], options: [], letters: "äß" };
    } else {
      const lesson = Number(new URL(url, "http://x").searchParams.get("lesson"));
      body = { level: "A1", levels: ["A1", "A2"], lesson, unlocked: true,
        drills: ["dictation", "shadow", "gender", "sounds", "meaning"].map((name) => ({ name, stats })) };
    }
    return new Response(JSON.stringify(body), { status: 200 });
  }));
  box = document.body.appendChild(document.createElement("div"));
  root = createRoot(box);
});

afterEach(() => {
  act(() => root.unmount());
  box.remove();
  vi.unstubAllGlobals();
});

const settle = () => act(async () => {
  await new Promise((r) => setTimeout(r, 0));
  await new Promise((r) => setTimeout(r, 0));
});
const $ = <T extends HTMLElement>(q: string) => box.querySelector<T>(q);
const click = async (q: string) => {
  act(() => $(q)!.click());
  await settle();
};
const key = async (k: string) => {
  act(() => { (document.activeElement ?? document.body).dispatchEvent(new KeyboardEvent("keydown", { key: k, bubbles: true })); });
  await settle();
};
const type = (q: string, v: string) => act(() => {
  const el = $<HTMLInputElement>(q)!;
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(el, v);
  el.dispatchEvent(new Event("input", { bubbles: true }));
});
const open = async (launch?: DrillLaunch) => {
  act(() => root.render(<DrillsPage code="de" launch={launch} />));
  await settle();
};

it("предложение не показано до ответа; ошибки видны по буквам", async () => {
  await open();
  await click('[data-drill-start="dictation-full"]');
  expect(box.textContent).not.toContain("schläft");
  type("[data-drill-input]", "der");
  await key("Enter");
  expect(posts[0]).toMatchObject({ level: "A1", id: "d1", mode: "full", text: "der" });
  expect($('[data-mark="miss"]')!.textContent).toBe("Hund");
  expect(box.textContent).toContain("Точность 60%");
  await key("Enter");
  expect($("[data-drill-end]")!.textContent).toContain("Верно 0 из 1");
});

it("в пропусках Enter ведёт к следующему слову, потом проверяет", async () => {
  await open();
  await click('[data-drill-start="dictation-gaps"]');
  type('[data-drill-input="0"]', "Hund");
  await key("Enter");
  expect(posts).toHaveLength(0);
  expect(document.activeElement).toBe($('[data-drill-input="1"]'));
  await click('[data-drill-letter="ä"]');
  await key("Enter");
  expect(posts[0]).toMatchObject({ mode: "gaps", words: ["Hund", "ä"] });
});

it("слово с ошибкой возвращается в конец списка", async () => {
  await open();
  await click('[data-drill-start="gender-full"]');
  expect($("[data-drill-card]")!.textContent).toContain("1 / 2");
  await key("2");
  expect(posts[0]).toMatchObject({ id: "Hund-noun", option: "f" });
  expect($('[data-right="true"]')!.textContent).toContain("der");
  expect(box.textContent).toContain("исключение");
  await key("Enter");
  expect($("[data-drill-card]")!.textContent).toContain("2 / 3");
  await click('[data-drill-option="m"]');
  await click("[data-drill-next]");
  expect($("[data-drill-card]")!.dataset.drillCard).toBe("Hund-noun");
});

it("из урока открывается сразу, а метка урока снимается", async () => {
  await open({ name: "gender", level: "A1", lesson: 3 });
  expect($("[data-drill-card]")!.textContent).toContain("Урок 3");
  await key("Escape");
  expect($("[data-drill-lesson]")!.textContent).toContain("Урок 3");
  await click("[data-drill-lesson]");
  expect($("[data-drill-lesson]")).toBeNull();
});

it("звуки: слово читает диктор этого языка, переводы видны после ответа, ошибка — в конец", async () => {
  await open();
  await click('[data-drill-start="sounds-full"]');
  const said = vi.mocked(speakUtterance).mock.lastCall![0];
  expect(said).toMatchObject({ text: "schön", engine: "hd" });
  expect(said.voice).toMatch(/^de-DE-/);
  expect(box.textContent).not.toContain("красивый");
  await key("1");
  expect(posts[0]).toMatchObject({ id: "a", option: "0" });
  expect($('.drills-pair [data-right="true"]')!.textContent).toContain("красивый");
  await key("Enter");
  expect($("[data-drill-card]")!.textContent).toContain("2 / 3");
});

it("смысл фразы: правило и фраза-двойник только после ответа", async () => {
  await open();
  await click('[data-drill-start="meaning-full"]');
  expect(box.textContent).not.toContain("Правило.");
  await click('[data-drill-option="0"]');
  expect(box.textContent).toContain("Правило.");
  expect(box.textContent).toContain("Den Mann sieht der Hund.");
});

it("повтор: распознанное уходит на сервер, задание можно пропустить без записи", async () => {
  await open();
  await click('[data-drill-start="shadow-full"]');
  await click("[data-drill-skip]");
  expect(posts).toHaveLength(0);
  expect($("[data-drill-card]")!.dataset.drillCard).toBe("s2");
  await click("[data-mic]");
  expect(posts[0]).toMatchObject({ id: "s2", said: ["der hund", "der hund schläft"] });
  expect(box.textContent).toContain("Точность 90%");
  await key("Enter");
  expect($("[data-drill-end]")!.textContent).toContain("Верно 1 из 1");
});
