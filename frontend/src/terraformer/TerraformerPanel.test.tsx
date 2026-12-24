// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import TerraformerPanel from "./TerraformerPanel";
import { robotLock } from "./robots";
import { loadTerra } from "./store";

let root: ReturnType<typeof createRoot>;
let host: HTMLDivElement;
const STATE = { pilot: null, developer: false, unlock_pct: 80, cefr: { "A1": 75 }, freq: { s1000: 85 }, rev: 0, blueprint: null, choice: { cefr: "", freq: "" } };
const fetchMock = vi.fn();

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  fetchMock.mockReset().mockImplementation(async () => ({ ok: true, status: 200, json: async () => structuredClone(STATE) }));
  vi.stubGlobal("fetch", fetchMock);
  vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
});
afterEach(() => { act(() => root.unmount()); host.remove(); localStorage.clear(); vi.unstubAllGlobals(); });

const click = (sel: string) => act(async () => { host.querySelector<HTMLElement>(sel)!.click(); });
const press = (code: string) => act(async () => { window.dispatchEvent(new KeyboardEvent("keydown", { code, key: code, cancelable: true })); });

describe("терраформер", () => {
  it("роботы открываются по цепочке уровней, A2 — ещё и за железную платформу", async () => {
    const st = await loadTerra(true);
    expect([robotLock("a1", st).open, robotLock("a2", st).open, robotLock("s3000", st).open, robotLock("s10k", st).open]).toEqual([true, false, true, false]);
    expect(robotLock("a2", st).hint).toContain("75%");
    expect(robotLock("a2", { ...st, blueprint: { platforms: [{ complete: true, resource: "iron" }] } }).open).toBe(true);
    expect(robotLock("c2", { ...st, developer: true }).open).toBe(true);
  });

  it("ангар грузит одну большую картинку, высадка не шлёт новых запросов, клавиши работают", async () => {
    await act(async () => { root.render(<TerraformerPanel />); });
    expect(host.querySelectorAll(".tf-robot img")).toHaveLength(1);
    expect(host.innerHTML).not.toContain("_turn.webp");
    await press("ArrowRight");
    expect(host.querySelectorAll(".tf-robot img")).toHaveLength(1);
    await click('[data-testid="terraformer-launch"]');
    await vi.waitFor(async () => { await act(async () => undefined); expect(host.querySelector(".tf-canvas")).toBeTruthy(); });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    await press("Space");
    expect(host.querySelectorAll(".tf-soil .on")).toHaveLength(1);
    await press("KeyG");
    expect(host.querySelector('[data-testid="terraformer-gallery"]')).toBeTruthy();
    await press("Escape");
    expect(host.querySelector(".tf-panel")).toBeNull();
    await press("F1");
    expect(host.querySelector('[data-testid="terraformer-help"].btn, [role=dialog]')).toBeTruthy();
  });
});
