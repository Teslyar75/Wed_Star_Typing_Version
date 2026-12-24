/** @vitest-environment jsdom */
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest";
import { setLang } from "../i18n";
import { initI18n } from "../i18n/setup";
import AchievementsPanel from "./AchievementsPanel";
import AchievementToast from "./AchievementToast";
import { noteBook, type Achievement } from "./api";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const item = (x: Partial<Achievement>): Achievement => ({
  key: x.id ?? "", id: "", lang: "", group: "typing", text: "", metric: "", arg: "", need: 1,
  earned: false, day: "", source: "", value: null, ...x,
});
const ITEMS = [
  item({ key: "cpm_200", id: "cpm_200", text: "cpm", metric: "cpm", arg: 200, need: 200, earned: true, day: "2026-03-05", source: "server", value: 210 }),
  item({ key: "book_50", id: "book_50", text: "book", metric: "book", arg: 50, need: 50, earned: true, source: "device", value: 63 }),
  item({ key: "rank_300", id: "rank_300", group: "rank", text: "rank", metric: "xp", arg: "Пилот", need: 300, value: 120 }),
  item({ key: "de:gender_100", id: "gender_100", lang: "de", group: "lang", text: "gender", metric: "gender", arg: 100, need: 100, value: 10 }),
];

let host: HTMLDivElement;
let root: Root;
let calls: { url: string; method: string; body: unknown }[];
let reply: (url: string, method: string) => [number, unknown];

beforeAll(async () => {
  globalThis.fetch = (async () => new Response("{}", { status: 404 })) as typeof fetch;
  await initI18n("ru");
  await setLang("ru");
});
beforeEach(() => {
  calls = [];
  globalThis.fetch = (async (url: string, init?: RequestInit) => {
    const method = init?.method ?? "GET";
    calls.push({ url, method, body: init?.body ? JSON.parse(String(init.body)) : undefined });
    const [status, body] = reply(url, method);
    return new Response(JSON.stringify(body), { status });
  }) as typeof fetch;
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.useRealTimers();
});

const show = (node: React.ReactNode) => act(async () => root.render(node));
const card = (key: string) => host.querySelector(`[data-ach="${key}"]`)?.textContent ?? "";

it("shows dates, progress and the device mark; rating is joined by choice", async () => {
  let on = false;
  reply = (url, method) => {
    if (method === "PUT") on = true;
    if (url.includes("leaderboard"))
      return [200, { leaders: on ? [{ place: 1, callsign: "Ada", rank_name: "Пилот", xp: 320, best_cpm: 210, achievements_done: 2 }] : [] }];
    return [200, method === "PUT" ? { in_rating: true } : { items: ITEMS, done: 2, total: 4, in_rating: false }];
  };
  await show(<AchievementsPanel />);
  expect(card("cpm_200")).toContain("05.03.2026");
  expect(card("book_50")).not.toContain("{");
  expect(card("rank_300")).toContain("120");
  expect(card("de:gender_100")).toContain("10");
  expect(host.textContent).toContain("Немецкий");
  expect(host.querySelector('a[download]')?.getAttribute("href")).toBe("/api/achievements/data");
  const box = host.querySelector<HTMLInputElement>("[data-ach-rating]")!;
  expect(box.checked).toBe(false);
  await act(async () => box.click());
  expect(calls.find((c) => c.method === "PUT")?.body).toEqual({ on: true });
  expect(box.checked).toBe(true);
  expect(host.querySelector(".ach-leaders")?.textContent).toContain("Ada");
});

it("a guest is asked to log in, a failure can be retried", async () => {
  let status = 401;
  reply = () => [status, { items: ITEMS, done: 2, total: 4, in_rating: false, leaders: [] }];
  await show(<AchievementsPanel />);
  expect(host.querySelector("[role=alert] button")).toBeNull();
  await act(async () => root.unmount());
  root = createRoot(host);
  status = 503;
  await show(<AchievementsPanel />);
  status = 200;
  await act(async () => host.querySelector<HTMLButtonElement>("[role=alert] button")!.click());
  expect(card("cpm_200")).toContain("★");
});

it("announces a new one, opens the list on click and does not ask for a guest", async () => {
  vi.useFakeTimers();
  let fresh = [ITEMS[0]];
  reply = () => [200, { new: fresh.splice(0) }];
  const open = vi.fn();
  await show(<AchievementToast tab="bridge" onOpen={open} />);
  expect(calls).toHaveLength(0);
  await show(<AchievementToast pilot="Ada" tab="bridge" onOpen={open} />);
  await act(async () => document.querySelector<HTMLButtonElement>(".ach-toast")!.click());
  expect(open).toHaveBeenCalledOnce();
  expect(document.querySelector(".ach-toast")).toBeNull();
  fresh = [ITEMS[3]];
  await act(async () => vi.advanceTimersByTimeAsync(30_000));
  expect(document.querySelector(".ach-toast")?.textContent).toContain("DE");
  await act(async () => vi.advanceTimersByTimeAsync(8_000));
  expect(document.querySelector(".ach-toast")).toBeNull();
});

it("reports each mark of the own text once", async () => {
  reply = () => [200, { items: [] }];
  noteBook(10, 100);
  noteBook(26, 100);
  noteBook(27, 100);
  noteBook(100, 100);
  expect(calls.map((c) => (c.body as { items: { key: string }[] }).items.map((x) => x.key))).toEqual([
    ["book_25"], ["book_25", "book_50", "book_100"],
  ]);
});
