// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest";
import { initI18n } from "../i18n/setup";
import PathPage from "./PathPage";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const info = (status = "not_started", pct = 0) => ({ status, pct, done: 0, total: 1 });
const row = (n: number) => ({
  id: `A1-L${n}`, index: n, topic: { ru: "Дом" }, part: n, style: "part", counts: [["words", 2]], info: info(),
});
const item = (w: string) => ({ key: `w:${w}`, kind: "word", label: w, ru: "перевод", info: info() });
const card = (w: string, extra = {}) => ({
  ...item(w), say: w, theory: [], steps: [{ en: `A ${w}.`, ru: "Пример.", info: info() }], ...extra,
});

let box: HTMLDivElement;
let root: Root;
let posts: { url: string; body: unknown }[];

beforeAll(async () => {
  await initI18n("ru");
});

beforeEach(() => {
  posts = [];
  localStorage.clear();
  vi.stubGlobal("fetch", vi.fn(async (input: string, init?: RequestInit) => {
    const url = decodeURIComponent(String(input));
    let body: unknown = {};
    if (init?.method === "POST" && url.includes("/result")) {
      posts.push({ url, body: JSON.parse(String(init.body)) });
      body = card("cat", { info: info("mastered", 100) });
    } else if (url.includes("/card?key=w:")) body = card(url.split("w:")[1]);
    else if (/\/path\/A1\/\d+$/.test(url)) {
      const n = Number(url.split("/").pop());
      body = { ...row(n), level: "A1", total: 2, next: 0,
        blocks: [{ kind: "words", info: info(), items: [item("cat"), item("dog")], next: 1 }] };
    } else if (url.includes("level=C2")) {
      body = { code: "en", level: "C2", levels: ["A1", "C2"], unlocked: false, hint: { ru: "Сначала C1" },
        info: info(), next: -1, lessons: [] };
    } else if (url.includes("/path?")) {
      body = { code: "en", level: "A1", levels: ["A1", "C2"], unlocked: true, info: info(), next: 1,
        lessons: [row(1), row(2)] };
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
  for (let i = 0; i < 6; i++) await new Promise((r) => setTimeout(r, 0));
});
const click = async (q: string) => {
  await act(async () => (box.querySelector(q) as HTMLButtonElement).click());
  await settle();
};
const show = async () => {
  await act(async () => root.render(<PathPage code="en" />));
  await settle();
};

it("слева уроки, справа — урок, на котором остановились", async () => {
  await show();
  expect(box.querySelectorAll("[data-path-lesson]").length).toBe(2);
  expect(box.querySelector("[data-path-lesson][aria-current]")?.getAttribute("data-path-lesson")).toBe("2");
  expect(box.querySelector(".path-head")?.textContent).toContain("Урок 2 · Дом · часть 2");
  await click('[data-path-lesson="1"]');
  expect(JSON.parse(localStorage.getItem("st_path:en")!)).toEqual({ level: "A1", n: 1 });
  await click("[data-path-burger]");
  expect(box.querySelector(".is-menu-closed")).not.toBeNull();
});

it("«Продолжить» открывает нужную карточку, «Знаю» уходит на сервер", async () => {
  await show();
  await click("[data-path-continue]");
  expect(box.querySelector("[data-path-card]")?.getAttribute("data-path-card")).toBe("w:dog");
  await click("[data-path-back]");
  await click('[data-path-item="w:cat"]');
  await click("[data-path-known]");
  expect(posts).toEqual([{ url: "/api/languages/en/path/A1/2/result", body: { key: "w:cat", mark: "known" } }]);
  expect((box.querySelector("[data-path-known]") as HTMLButtonElement).disabled).toBe(true);
});

it("закрытый уровень говорит, что нужно сделать", async () => {
  await show();
  await click('[data-path-level="C2"]');
  expect(box.querySelector("[data-path-locked]")?.textContent).toContain("Сначала C1");
  expect(box.querySelector("[data-path-block]")).toBeNull();
});

it("«Фокус» закрывается по Esc", async () => {
  await show();
  await click("[data-path-focus]");
  expect(box.querySelector(".path-page.is-focus")).not.toBeNull();
  await act(async () => void window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" })));
  expect(box.querySelector(".path-page.is-focus")).toBeNull();
});
