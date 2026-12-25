// @vitest-environment jsdom
/** «Эфир» целиком на поддельном сервере: перевод, личные запросы, картинки, чужая разметка. */
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { initI18n } from "../i18n/setup";
import CommPanel from "./CommPanel";
import { msg } from "./commApi.test";
import type { CommMsg } from "./commApi";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const state = () => ({
  rooms: [{ id: 1, slug: "general", unread: 1 }, { id: 2, slug: "de", unread: 0 }], dms: [] as unknown[], unread: 1, dm: 0, cursor: 10,
  limits: { max_text: 2000, max_images: 4, max_image_bytes: 8e6, images: true, reactions: ["👍"] },
  me: { id: 1, callsign: "Alpha", moderator: false, admin: false, dm: true, muted_until: 0 }, blocked: [],
});
let s = state();
let feed: CommMsg[] = [];
let update: Record<string, unknown> = {};
let answers: Record<string, () => Response> = {};
let calls: { path: string; method: string; body: unknown }[] = [];
let root: Root;
let host: HTMLDivElement;
const ok = (x: unknown) => new Response(JSON.stringify(x));
const $ = (id: string) => host.querySelector<HTMLElement>(`[data-testid="${id}"]`);
const tick = (ms = 1) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));
const click = async (el: Element | null) => {
  expect(el).toBeTruthy();
  await act(async () => (el as HTMLElement).click());
  await tick();
};
const sent = (path: string) => calls.filter((c) => c.path === path);
async function start() {
  await act(async () => root.render(<CommPanel />));
  await tick();
  await tick();
}
async function type(text: string) {
  const el = $("comm-input") as HTMLTextAreaElement;
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(el, text);
    el.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

beforeEach(async () => {
  vi.stubGlobal("fetch", async () => new Response("{}", { status: 404 }));
  await initI18n("ru");
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval", "Date"] });
  localStorage.clear();
  s = state();
  feed = [msg(5, { text: "Hallo <img src=x onerror=alert(1)> **alle**" })];
  update = {};
  answers = {};
  calls = [];
  vi.stubGlobal("fetch", async (url: string, init: RequestInit = {}) => {
    const path = url.replace("/api/comm", "").split("?")[0];
    calls.push({ path, method: init.method ?? "GET", body: typeof init.body === "string" ? JSON.parse(init.body) : init.body });
    if (answers[path]) return answers[path]();
    if (path === "/state") return ok(s);
    if (path === "/updates") return ok({ cursor: 10, ...update });
    if (path.endsWith("/read")) return ok({ unread: 0 });
    if (path.endsWith("/translate")) return ok({ tr: {}, wait: [5] });
    if (path.endsWith("/messages") && init.method === "POST") return ok(msg(6, { mine: true, text: "моё" }));
    if (path.endsWith("/messages")) return ok({ items: path === "/rooms/1/messages" ? feed : [], older: false, newer: false });
    if (path.endsWith("/files")) return ok({ id: 77, w: 4, h: 3 });
    return ok({});
  });
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("Эфир", () => {
  it("чужая разметка остаётся текстом, страница отмечена прочитанной", async () => {
    await start();
    const m = $("comm-msg")!;
    expect(m.textContent).toContain("<img src=x onerror=alert(1)>");
    expect(m.querySelector("img")).toBeNull();
    expect(m.querySelector("strong")?.textContent).toBe("alle");
    expect(sent("/rooms/1/read")[0].body).toEqual({ id: 5 });
  });

  it("переводит общий чат сам и возвращает оригинал кнопкой", async () => {
    await start();
    expect(sent("/rooms/1/translate")[0].body).toEqual({ ids: [5], lang: "ru" });
    update = { cursor: 11, messages: [{ ...feed[0], lang: "de", tr: { state: "ok", text: "Привет всем" } }] };
    await tick(1100);
    expect($("comm-msg")!.textContent).toContain("Привет всем");
    await click($("comm-tr"));
    expect($("comm-msg")!.textContent).toContain("Hallo");
    expect($("comm-msg")!.textContent).not.toContain("Привет");
  });

  it("переводчик не ответил — виден оригинал и пометка", async () => {
    feed = [msg(5, { text: "Hallo", tr: { state: "fail", text: "" } })];
    await start();
    expect($("comm-msg")!.textContent).toContain("Hallo");
    expect($("comm-msg")!.textContent).toContain("Перевод недоступен");
  });

  it("в языковой комнате без просьбы не переводит", async () => {
    await start();
    calls = [];
    answers["/rooms/2/messages"] = () => ok({ items: [msg(9, { room: 2, text: "Guten Tag" })], older: false, newer: false });
    await click($("comm-tab-rooms"));
    await tick();
    expect($("comm-msg")!.textContent).toContain("Guten Tag");
    expect(sent("/rooms/2/translate")).toEqual([]);
    await click($("comm-tr"));
    expect(sent("/rooms/2/translate")).toHaveLength(1);
  });

  it("запрос на переписку: писать можно только после согласия, перевод — с согласия обоих", async () => {
    const dm = { id: 3, pilot: { id: 2, callsign: "Beta", accent: "cyan" }, status: "request", unread: 1, last: "привет", last_ts: 1, blocked: false, tr_mine: false, tr_other: false };
    s.dms = [dm];
    answers["/rooms/3/messages"] = () => ok({ items: [msg(8, { room: 3, text: "Hallo" })], older: false, newer: false });
    answers["/rooms/3/answer"] = () => ok({ rooms: s.rooms, dms: [{ ...dm, status: "ok" }], unread: 0 });
    await start();
    await click($("comm-tab-dm"));
    await click($("comm-dm"));
    expect($("comm-input")).toBeNull();
    await click($("comm-accept"));
    expect($("comm-input")).toBeTruthy();
    expect($("comm-tr")).toBeNull();
    expect($("comm-consent")!.textContent).toContain("Google");
    expect(sent("/rooms/3/translate")).toEqual([]);
  });

  it("картинку из буфера загружает и отправляет вместе с сообщением", async () => {
    await start();
    const e = new Event("paste", { bubbles: true, cancelable: true });
    Object.assign(e, { clipboardData: { files: [new File(["x"], "a.png", { type: "image/png" })] } });
    await act(async () => void $("comm-input")!.dispatchEvent(e));
    await tick();
    expect(e.defaultPrevented).toBe(true);
    expect($("comm-tray")!.querySelectorAll("img")).toHaveLength(1);
    await click($("comm-send"));
    expect(sent("/rooms/1/messages").find((c) => c.method === "POST")!.body).toMatchObject({ text: "", files: [77] });
    expect($("comm-tray")).toBeNull();
    expect(host.querySelectorAll('[data-testid="comm-msg"]')).toHaveLength(2);
  });

  it("обрыв связи: текст остаётся, повтор идёт с тем же ключом", async () => {
    await start();
    await type("важное");
    answers["/rooms/1/messages"] = () => {
      throw new TypeError("network");
    };
    await click($("comm-send"));
    expect(($("comm-input") as HTMLTextAreaElement).value).toBe("важное");
    delete answers["/rooms/1/messages"];
    await click($("comm-send"));
    const keys = sent("/rooms/1/messages").filter((c) => c.method === "POST").map((c) => (c.body as { client_id: string }).client_id);
    expect(keys).toHaveLength(2);
    expect(keys[0]).toBeTruthy();
    expect(keys[0]).toBe(keys[1]);
  });

  it("гость видит просьбу войти", async () => {
    answers["/state"] = () => new Response(JSON.stringify({ detail: "login required" }), { status: 401 });
    await start();
    expect($("comm-status")).toBeTruthy();
    expect($("comm-input")).toBeNull();
  });
});
