// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { Home, Job, Paper, SectorView } from "./api";
import { globeStage } from "./art";
import { digAll, isLake, key, route, trips, watered } from "./terrain";
import PlanetGame from "./PlanetGame";
import texts from "./texts.json";
import { openPlace } from "../shell/place";

vi.mock("../lab/LabPanel", () => ({ default: () => <i data-testid="lab-panel" /> }));

vi.mock("../english/speak", () => ({ speakUtterance: vi.fn(), speakText: vi.fn(), stopSpeaking: vi.fn() }));
vi.mock("../library/bookTrim", () => ({ aiAccess: async () => ({ headers: {}, byo: null }) }));

const PARTS = ["interview", "words", "rule", "listen", "read", "scene", "story", "letter", "test"];
const home: Home = {
  lang: "en", langs: ["en", "de"], frame: -1, energy: 2, prologue: "Пролог", intro: [{ art: "frame", n: 0, text: "Вступление 1" }, { art: "planet", n: 1, text: "Вступление 2" }], passed: 0, total: 10, pass: 60, ai: false, paper: null,
  names: { food: "еда и покупки", leisure: "досуг" }, parts: PARTS.map((id) => ({ id, name: id })),
  cast: Object.fromEntries(["captain", "orion", "margaret", "walter", "tommy", "ann", "billy", "susan", "jack", "betty"].map((w) => [w, { name: w, about: w }])),
  themes: [{ id: "food", name: "еда", heading: "Тема 2", title: "Глава", text: "Рассказ", signal: "Hello", planet: "", best: {}, due: "", test_open: false, open: true, parts: PARTS, passed: false, closed: false, speakers: Object.fromEntries(PARTS.map((p) => [p, "jack"])) }],
  land: {
    name: "Max", score: 0, to_next: 40, sky: ["sun"], ground: [[4, 4], [11, 3], [3, 12]], home: [15, 8], lake: [18, 7], sector: null,
    scene: { world: "desert", book: "", mist: 0, robot: "a1", entity: { vitality: .5, growth: 1 }, counts: { en: 3 } },
    sectors: ["a1-1", "a1-2", "a1-3", "a1-4", "a1-5", "a1-6"].map((id, i) => ({ id, name: `сектор ${i + 1}`, stars: 0, points: 0, open: i === 0, paid: false, words: [{ thing: "tree", word: "tree", name: "дерево", known: i > 0, said: 0 }] })),
  },
  frames: [0, 1, 2, 3, 4].map((n) => ({ theme: n === 1 ? "leisure" : "food", text: `кадр ${n}`, page: 1, box: [30, 245, 1474, 840] })),
};
const paper = (i: number, over: Partial<Paper> = {}): Paper => ({
  theme: "food", part: "words", lang: "en", i, size: 2, points: 0, full: 4, percent: 0, appeal: false, hint: "",
  task: { kind: "say", prompt: `Задание ${i}`, line: "", hidden: false, text: "", card: false, thing: "", lesson: 1, worth: 2 }, ...over,
});

let host: HTMLDivElement, root: Root, sent: [string, unknown][], reply: (path: string) => unknown;
beforeEach(async () => {
  localStorage.setItem("st_lang", "ru");
  localStorage.setItem("st_planet_intro", "1");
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
  expect(host.textContent).toContain("Познакомьтесь");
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

const sector = (n: number, over: Partial<SectorView> = {}): SectorView => ({
  id: "a1-1", lang: "en", n, size: 11, points: 0, percent: 0, built: false, told: 0, reports: 3, over: false, level: 1, plan: 1, jobs: [], task: `Max, приказ ${n}`, hint: "", target: { place: 0, sky: false }, appeal: false, ...over,
});

it("вылет: закрытый сектор не открыть, приказ выполнен, победа ведёт к следующему", async () => {
  await click('[data-tab="planet"]');
  await click('[data-sector="a1-2"]');
  await click('[data-sector="a1-2"]');
  expect(host.textContent).toContain("Сначала оживите предыдущий сектор");
  expect(host.textContent).toContain("40 XP");
  reply = (path) => (path === "/sector" ? { sector: sector(0) } : home);
  await click('[data-sector="a1-1"]');
  await click('[data-testid="planet-fly"]');
  expect(sent.at(-1)).toEqual(["/sector", { id: "a1-1", lang: "en" }]);
  const order = async (value: string) => {
    const el = host.querySelector<HTMLInputElement>(".pl-order input")!;
    await act(async () => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(el, value); el.dispatchEvent(new Event("input", { bubbles: true })); });
    await press("Enter", ".pl-order input");
  };
  const verdict = { ok: false, got: 0, said: "", quality: 0, wrong: "", phrase: "", level: 0, word: false, lesson: "" };
  reply = () => ({ verdict: { ...verdict, word: true }, sector: sector(0), energy: 2 });
  await order("tree");
  expect(host.textContent).toContain("отдайте приказ целиком");
  reply = () => ({ verdict: { ...verdict, wrong: "trea", lesson: "a / an" }, sector: sector(0, { hint: "Max, plant a tree." }), energy: 2 });
  await order("plant a trea");
  expect(host.querySelector(".pl-says")!.textContent).toContain("a / an");
  const job: Job = { thing: "tree", level: 1, place: 0, from: [15, 8], stop: [6, 3], back: false };
  reply = () => ({ verdict: { ...verdict, ok: true, got: 1, level: 1, phrase: "Plant a tree." }, sector: sector(1, { jobs: [job] }), energy: 1 });
  await order("plant a tree");
  expect(host.textContent).toContain("+1 · Plant a tree.");
  expect(host.querySelector<HTMLElement>(".pl-canvas")!.dataset.jobs).toBe("1");
  reply = (path) => (path.startsWith("/sector") ? { verdict: { ...verdict, ok: true, got: 2, phrase: "X." }, sector: sector(11, { jobs: [job], built: true, told: 3, over: true, target: null }), energy: 1, result: { percent: 95, stars: 3, points: 20, lesson: "", next: "a1-2" } } : home);
  await order("x");
  expect(host.textContent).toContain("95 %");
  await click('[data-testid="planet-result"] button');
  expect(host.querySelector('[data-sector="a1-2"]')!.getAttribute("aria-pressed")).toBe("true");
});

it("машина объезжает постройки, а вода идёт по каналу от озера", () => {
  const path = route([1, 5], [8, 5], new Set([key(4, 5), key(4, 4), key(4, 6)]));
  expect([path[0], path.at(-1)]).toEqual([[1, 5], [8, 5]]);
  expect(path.some(([x, y]) => x === 4 && y >= 4 && y <= 6)).toBe(false);
  path.slice(1).forEach(([x, y], i) => expect(Math.abs(x - path[i]![0]) + Math.abs(y - path[i]![1])).toBe(1));
  const [trip] = trips([{ thing: "tree", level: 3, place: 0, from: [15, 8], stop: [6, 3], back: true }], [], [[4, 4]], [15, 8]), dug = new Set<number>();
  digAll(dug, [...trip!.go, ...trip!.back]);
  expect(isLake(18, 7)).toBe(true);
  expect(watered(dug).has(key(6, 3))).toBe(true);
  expect(watered(new Set([key(0, 0)])).size).toBe(0);
});

it("пробный экзамен: четыре модуля, замок до сдачи тем, в конце — уровень", async () => {
  const exam = { ...home.themes[0]!, id: "leisure", parts: ["listen", "read", "letter", "interview"], open: false };
  reply = () => ({ ...home, themes: [home.themes[0], exam] });
  await click('[data-testid="planet-lang"]');
  await press("ArrowRight");
  await press("ArrowRight");
  expect(host.querySelector('[data-testid="planet-talk"]')!.textContent).toContain("🔒");
  await press("Enter");
  expect(host.querySelectorAll("[data-part]")).toHaveLength(4);
  await click('[data-part="read"]');
  expect(sent.some(([p]) => p === "/start")).toBe(false);
  expect(host.textContent).toContain("все девять тем");
  reply = (path) => (path === "/start" ? { paper: paper(0, { theme: "leisure", part: "read" }) } : { ...home, themes: [home.themes[0], { ...exam, open: true }] });
  await click('[data-testid="planet-lang"]');
  await click('[data-part="read"]');
  reply = (path) => (path === "/answer" ? { verdict: { ok: true, got: 2, said: "x", quality: 0, wrong: "", phrase: "X." }, paper: null, energy: 3, result: { percent: 80, stars: 2, fuel: true, passed: true, closed: true, due: "", level: true } } : { ...home, themes: [home.themes[0], { ...exam, open: true, passed: true }] });
  await type("x");
  await press("Enter", ".pl-work input");
  expect(host.querySelector(".pl-level")!.textContent).toContain("A1");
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

it("ангар и лаборатория — вкладки игры, старые переходы ведут туда", async () => {
  const on = () => host.querySelector<HTMLElement>('.pl-tabs [aria-pressed="true"]')!.dataset.tab;
  const shown = (q: string) => vi.waitFor(async () => { await act(async () => undefined); expect(host.querySelector(q)).not.toBeNull(); }, 10_000);
  expect([...host.querySelectorAll<HTMLElement>(".pl-tabs [data-tab]")].map((b) => b.dataset.tab)).toEqual(["planet", "ship", "hangar", "lab"]);
  await act(async () => openPlace("lesson:planet", ["lab"]));
  await shown('[data-testid="lab-panel"]');
  expect(on()).toBe("lab");
  expect(host.querySelector('[data-testid="lab-panel"]')).not.toBeNull();
  await click('[data-tab="hangar"]');
  await shown(".tf-bay");
  expect(host.querySelector(".tf-bay")).not.toBeNull();
  const name = () => host.querySelector(".tf-name strong")!.textContent, before = name();
  await act(async () => void window.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true, cancelable: true })));
  expect(name()).not.toBe(before);
  await click('[data-testid="terraformer-launch"]');      // выбранный терраформер выходит на планету
  expect(on()).toBe("planet");
  expect(host.querySelector(".tf-bay")).toBeNull();
}, 20_000);

it("новый пилот сначала видит вступление, потом его можно повторить", async () => {
  localStorage.removeItem("st_planet_intro");
  await act(async () => root.unmount());
  root = createRoot(host);
  await act(async () => root.render(<PlanetGame onLobby={() => undefined} />));
  expect(host.textContent).toContain("Вступление 1");
  await press("ArrowRight");
  expect(host.textContent).toContain("Вступление 2");
  expect(host.querySelector(".pl-wide")!.getAttribute("src")).toBe("/planet/planet_1.webp");
  await press("Enter");
  expect(host.textContent).toContain("Познакомьтесь");
  expect(localStorage.getItem("st_planet_intro")).toBe("1");
  await press("ArrowLeft");                               // от экипажа назад — к последнему кадру вступления
  expect(host.textContent).toContain("Вступление 2");
  await press("Escape");
  await press("ArrowRight");
  expect(host.textContent).toContain("кадр 0");
  await click('[data-testid="planet-intro"]');
  expect(host.textContent).toContain("Вступление 1");
  await press("Escape");
  expect(host.textContent).toContain("кадр 0");           // место в истории не потеряно
});
