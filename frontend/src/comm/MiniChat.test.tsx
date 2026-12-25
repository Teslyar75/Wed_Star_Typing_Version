// @vitest-environment jsdom
/** Окно личной переписки поверх отсеков: свои клавиши, свои диалоги, живёт отдельно от «Эфира». */
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { initI18n } from "../i18n/setup";
import { openMiniChat } from "./commApi";
import { msg } from "./commApi.test";
import MiniChat from "./MiniChat";
import { fit } from "./MiniWindow";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const dm = { id: 3, pilot: { id: 2, callsign: "Beta", accent: "cyan" }, status: "ok", unread: 1, last: "привет", last_ts: 1, blocked: false, tr_mine: false, tr_other: false };
const ok = (x: unknown) => new Response(JSON.stringify(x));
let posts: { path: string; body: { text?: string } }[] = [];
let outside: string[] = [];
let root: Root;
let host: HTMLDivElement;
const spy = (e: KeyboardEvent) => void outside.push(`${e.type}:${e.key}`);
const $ = (id: string) => document.body.querySelector<HTMLElement>(`[data-testid="${id}"]`);
const settle = () => act(async () => void (await new Promise((r) => setTimeout(r, 30))));
const press = (el: Element, key: string) =>
  act(async () => {
    el.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }));
    el.dispatchEvent(new KeyboardEvent("keyup", { key, bubbles: true }));
  });
async function open(pilot = "Alpha", room = 3) {
  await act(async () => root.render(<MiniChat key={pilot} pilot={pilot} />));
  if (room) await act(async () => openMiniChat(room));
  await settle();
  await settle();
}

beforeEach(async () => {
  vi.stubGlobal("fetch", async () => new Response("{}", { status: 404 }));
  await initI18n("ru");
  localStorage.clear();
  posts = [];
  outside = [];
  vi.stubGlobal("fetch", async (url: string, init: RequestInit = {}) => {
    const path = url.replace("/api/comm", "").split("?")[0];
    if (init.method === "POST") posts.push({ path, body: JSON.parse(String(init.body)) });
    if (path === "/state")
      return ok({
        rooms: [], dms: [dm], unread: 1, dm: 1, cursor: 1, blocked: [],
        limits: { max_text: 2000, max_images: 4, max_image_bytes: 8e6, images: true, reactions: ["👍"] },
        me: { id: 1, callsign: "Alpha", moderator: false, admin: false, dm: true, muted_until: 0 },
      });
    if (path === "/updates") return ok({ cursor: 1 });
    if (path.endsWith("/read")) return ok({ unread: 0, dm: 0 });
    if (path.endsWith("/messages") && init.method === "POST") return ok(msg(9, { room: 3, mine: true, text: "ответ" }));
    return ok({ items: [msg(8, { room: 3, text: "секрет" })], older: false, newer: false });
  });
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  for (const capture of [true, false]) {
    window.addEventListener("keydown", spy, capture);
    window.addEventListener("keyup", spy, capture);
  }
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  for (const capture of [true, false]) {
    window.removeEventListener("keydown", spy, capture);
    window.removeEventListener("keyup", spy, capture);
  }
  vi.unstubAllGlobals();
});

it("набор в окне не попадает в отсек под ним, а Enter отправляет", async () => {
  await open();
  expect($("comm-msg")!.textContent).toContain("секрет");
  expect($("mini-chat")!.parentElement).toBe(document.body); // не сдвигает отсек под собой
  const input = $("comm-input") as HTMLTextAreaElement;
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(input, "ответ");
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await press(input, "f");
  await press(input, "Enter");
  await settle();
  expect(outside).toEqual([]);
  expect(posts.find((p) => p.path === "/rooms/3/messages")!.body.text).toBe("ответ");
  await press(document.body, "f"); // вне окна всё как прежде
  expect(outside).toContain("keydown:f");
});

it("Esc сворачивает окно, повторное открытие возвращает тот же диалог", async () => {
  await open();
  await press($("comm-input")!, "Escape");
  expect($("mini-chat")).toBeNull();
  await open("Alpha", 0);
  expect($("mini-chat")).toBeNull(); // свёрнутое само не раскрывается
  await act(async () => openMiniChat());
  await settle();
  expect($("comm-msg")!.textContent).toContain("секрет");
});

it("другому пилоту за этим компьютером чужое окно не открывается", async () => {
  await open();
  expect($("mini-chat")).toBeTruthy();
  await act(async () => root.render(<MiniChat key="Gamma" pilot="Gamma" />));
  expect($("mini-chat")).toBeNull();
});

it("к списку диалогов и обратно", async () => {
  await open();
  await act(async () => $("mini-back")!.click());
  expect($("comm-input")).toBeNull();
  await act(async () => $("comm-dm")!.click());
  await settle();
  expect($("comm-input")).toBeTruthy();
});

it("окно не уезжает за край экрана", () => {
  expect(fit({ x: 5000, y: -40 }, 360, 460, 1366, 768)).toEqual({ x: 1006, y: 0 });
});
