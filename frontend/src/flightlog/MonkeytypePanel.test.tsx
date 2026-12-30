import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { setLang } from "../i18n";
import { initI18n } from "../i18n/setup";
import { useMt } from "../zen/mtStore";
import MonkeytypePanel from "./MonkeytypePanel";

let root: Root, box: HTMLElement;
const settle = () => act(async () => { for (let i = 0; i < 8; i++) await new Promise((r) => setTimeout(r, 0)); });
const click = async (el: Element) => { act(() => { el.dispatchEvent(new MouseEvent("click", { bubbles: true })); }); await settle(); };
const type = (el: HTMLInputElement, v: string) => act(() => {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(el, v);
  el.dispatchEvent(new Event("input", { bubbles: true }));
});

const sum = (tests: number, activity: [string, number][]) => ({
  name: "Zen", joined: null, tests, started: tests, seconds: 0, hours: 0, streak: 0, pbs: [], activity,
  xp: 0, level: 1, level_have: 0, level_need: 1, recent: [],
});

/** Сервер с одним ником: профиль появляется только после ↻, как на самом деле. */
let user = "", synced = false, src = "all";
const pack = () => ({ username: user, has_key: false, src, fetched_at: synced ? 1000 : 0, warning: "", summary: null, pace: null });
const stats = () => ({
  mt_username: user, fetched_at: synced ? 1000 : null, average_pace: null, sync: {},
  ours: sum(3, []), mt: synced ? sum(100, [["2026-10-22", 0], ["2026-10-23", 7]]) : null,
  merged: sum(synced ? 103 : 3, synced ? [["2026-10-22", 0], ["2026-10-23", 7]] : []),
});

beforeEach(async () => {
  await initI18n("ru");
  await setLang("ru");
  user = ""; synced = false; src = "all";
  useMt.setState({ stats: null, busy: false, status: "idle", error: "", lastAuto: 0 });
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    if (url === "/api/portal/creds") {
      const b = JSON.parse(String(init?.body)); user = b.username; src = b.src || src;
    }
    if (url.startsWith("/api/portal/sync")) synced = true;
    const body = url === "/api/portal/stats" ? stats() : { ...pack(), status: "ok" };
    return new Response(JSON.stringify(body), { status: 200 });
  }));
});
afterEach(() => { act(() => root.unmount()); box.remove(); vi.unstubAllGlobals(); });

it("ник и ↻ в журнале наполняют таблицу активности, вкладка одна на всех", async () => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  box = document.body.appendChild(document.createElement("div"));
  root = createRoot(box);
  act(() => root.render(<MonkeytypePanel />));
  await settle();
  const done = () => box.querySelectorAll(".zen-pilot-stat .zen-big")[1]!.textContent;
  expect(done()).toBe("3");
  expect(box.querySelector(".zen-activity")).toBeNull();
  expect(box.querySelector(".zen-acc-tabs")).toBeNull();

  type(box.querySelector<HTMLInputElement>(".mt-row input")!, "Zen");
  await click(box.querySelector('[title="↻"]')!);
  expect(box.querySelector('[data-day="2026-10-23"]')).toBeTruthy();
  expect(done()).toBe("103");
  const colors = box.querySelector(".zen-activity")!.closest<HTMLElement>(".zen-embed")!.style;
  for (const name of ["--bg", "--sub", "--subalt", "--text", "--main"]) expect(colors.getPropertyValue(name), name).toMatch(/^#[0-9a-f]{6}$/);

  await click(box.querySelectorAll(".mt-tabs button")[1]!);
  expect(done()).toBe("3");
});
