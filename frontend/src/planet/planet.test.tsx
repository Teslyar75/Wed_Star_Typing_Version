// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { Home, Paper } from "./api";
import { globeStage } from "./art";
import PlanetGame from "./PlanetGame";
import texts from "./texts.json";

vi.mock("../english/speak", () => ({ speakUtterance: vi.fn(), speakText: vi.fn(), stopSpeaking: vi.fn() }));
vi.mock("../library/bookTrim", () => ({ aiAccess: async () => ({ headers: {}, byo: null }) }));

const PARTS = ["interview", "words", "rule", "listen", "read", "scene", "story", "letter", "test"];
const home: Home = {
  lang: "en", langs: ["en", "de"], frame: -1, energy: 2, prologue: "Пролог", passed: 0, total: 10, pass: 60, ai: false, paper: null,
  names: { food: "еда и покупки", leisure: "досуг" }, parts: PARTS.map((id) => ({ id, name: id })),
  cast: Object.fromEntries(["captain", "orion", "margaret", "walter", "tommy", "ann", "billy", "susan", "jack", "betty"].map((w) => [w, { name: w, about: w }])),
  themes: [{ id: "food", name: "еда", heading: "Тема 2", title: "Глава", text: "Рассказ", signal: "Hello", planet: "", best: {}, due: "", test_open: false, passed: false, closed: false, speakers: Object.fromEntries(PARTS.map((p) => [p, "jack"])) }],
  frames: [0, 1, 2, 3, 4].map((n) => ({ theme: n === 1 ? "leisure" : "food", text: `кадр ${n}`, page: 1, box: [30, 245, 1474, 840] })),
};
const paper = (i: number, over: Partial<Paper> = {}): Paper => ({
  theme: "food", part: "words", lang: "en", i, size: 2, points: 0, full: 4, percent: 0, appeal: false, hint: "",
  task: { kind: "say", prompt: `Задание ${i}`, line: "", hidden: false, text: "", card: false, thing: "", lesson: 1, worth: 2 }, ...over,
});

let host: HTMLDivElement, root: Root, sent: [string, unknown][], reply: (path: string) => unknown;
beforeEach(async () => {
  localStorage.setItem("st_lang", "ru");
  sent = [];
  reply = (path) => (path === "/start" ? { paper: paper(0) } : home);
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    const path = url.replace("/api/planet", "");
    sent.push([path, init?.body ? JSON.parse(String(init.body)) : undefined]);
    return new Response(JSON.stringify(reply(path)), { status: 200 });
  }));
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
  await act(async () => root.render(<PlanetGame onLobby={() => undefined} />));
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
  localStorage.clear();
});
const click = (q: string) => act(async () => host.querySelector<HTMLElement>(q)!.click());
const press = (key: string, q = ".pl-field") => act(async () => void host.querySelector(q)!.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true })));
const type = (value: string) => act(async () => {
  const el = host.querySelector<HTMLInputElement>(".pl-work input")!;
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(el, value);
  el.dispatchEvent(new Event("input", { bubbles: true }));
});

it("листает комикс клавишами и запоминает кадр", async () => {
  expect(host.textContent).toContain("Пролог");
  await press("ArrowRight");
  expect(host.textContent).toContain("кадр 0");
  expect(sent.at(-1)).toEqual(["/place", { frame: 0 }]);
  await press("ArrowRight");
  expect(host.querySelector('[data-testid="planet-talk"]')!.textContent).toContain("досуг");
  await press("Enter");                                  // тема ещё не готова — дальше по истории
  expect(host.textContent).toContain("кадр 2");
  await press("Enter");
  expect(host.querySelectorAll("[data-part]")).toHaveLength(9);
  await click('[data-part="test"]');                     // проверка закрыта, пока части не сданы
  expect(sent.some(([p]) => p === "/start")).toBe(false);
  expect(host.textContent).toContain("60 %");
  await press("Backspace");
  expect(host.textContent).toContain("кадр 2");
});

it("ошибка — раздумье и подсказка, верный ответ — радость и итог", async () => {
  await press("ArrowRight");
  await press("Enter");
  await click('[data-part="words"]');
  const face = () => host.querySelector<HTMLElement>(".pl-body .pl-face")!.dataset.mood;
  expect(host.textContent).toContain("Как сказать: «Задание 0»");
  reply = () => ({ verdict: { ok: false, got: 0, said: "zzz", quality: 0, wrong: "zzz", phrase: "" }, paper: paper(0, { hint: "Buy …", appeal: true }), energy: 2 });
  await type("zzz");
  await press("Enter", ".pl-work input");
  expect(sent.at(-1)).toEqual(["/answer", { i: 0, text: "zzz" }]);
  expect([face(), host.querySelector(".pl-hint")!.textContent]).toEqual(["bad", "Buy …"]);
  expect(host.textContent).toContain("Проверьте слово «zzz»");
  reply = () => ({ verdict: { ok: true, got: 1, said: "Buy bread", quality: 0, wrong: "", phrase: "Buy bread." }, paper: paper(1, { percent: 25 }), energy: 2 });
  await type("Buy bread");
  await press("Enter", ".pl-work input");
  expect(face()).toBe("good");
  expect(host.textContent).toContain("Задание 1");
  reply = (path) => (path === "/answer" ? { verdict: { ok: true, got: 2, said: "x", quality: 0, wrong: "", phrase: "X." }, paper: null, energy: 3, result: { percent: 75, stars: 2, fuel: true, passed: true, closed: false, due: "" } } : home);
  await type("x");
  await press("Enter", ".pl-work input");
  expect(host.querySelector('[data-testid="planet-result"]')!.textContent).toContain("75 %");
  await click('[data-testid="planet-result"] button');
  expect(host.querySelectorAll("[data-part]")).toHaveLength(9);
});

it("планета живая только после всех десяти тем", () => {
  expect(Array.from({ length: 11 }, (_, n) => globeStage(n))).toEqual([1, 2, 2, 2, 3, 3, 3, 4, 4, 4, 5]);
});

it("тексты есть на семи языках с теми же подстановками", () => {
  const holes = (s: string) => (s.match(/\{\d\}/g) ?? []).sort().join();
  const ru = texts.ru as Record<string, string>;
  for (const dict of Object.values(texts) as Record<string, string>[]) {
    expect(Object.keys(dict).sort()).toEqual(Object.keys(ru).sort());
    for (const k of Object.keys(ru)) expect([k, holes(dict[k]!)]).toEqual([k, holes(ru[k]!)]);
  }
});
