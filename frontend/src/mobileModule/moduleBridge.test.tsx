import { act, useRef, type ReactElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useSkin } from "../theme/skinStore";
import { PROGRESS_EVENT, parseModuleMessage } from "./moduleBridge";
import { useModuleBridge } from "./useModuleBridge";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;
function render(node: ReactElement) {
  root = createRoot(document.createElement("div"));
  act(() => root?.render(node));
  return { rerender: (next: ReactElement) => act(() => root?.render(next)) };
}

const ok = { source: "mylingo-module", v: 1, type: "ready" };

describe("parseModuleMessage", () => {
  const frame = {} as Window;
  const origin = window.location.origin;
  it("accepts only our frame, our origin and protocol v1", () => {
    expect(parseModuleMessage({ data: ok, origin, source: frame }, frame)?.type).toBe("ready");
    expect(parseModuleMessage({ data: ok, origin, source: window }, frame)).toBeNull();
    expect(parseModuleMessage({ data: ok, origin: "https://evil.example", source: frame }, frame)).toBeNull();
    expect(parseModuleMessage({ data: { ...ok, v: 2 }, origin, source: frame }, frame)).toBeNull();
    expect(parseModuleMessage({ data: "ready", origin, source: frame }, frame)).toBeNull();
    expect(parseModuleMessage({ data: ok, origin, source: null }, undefined)).toBeNull();
  });
});

describe("useModuleBridge", () => {
  const sent: Record<string, unknown>[] = [];
  const frame = { postMessage: (m: Record<string, unknown>) => sent.push(m) } as unknown as Window;
  const onPilotChanged = vi.fn();
  const fetchMock = vi.fn<(...args: unknown[]) => Promise<Response>>(() => Promise.resolve(new Response("{}")));

  function Host({ callsign }: { callsign: string | null }) {
    const ref = useRef({ contentWindow: frame } as HTMLIFrameElement);
    useModuleBridge(ref, { open: true, callsign, onPilotChanged });
    return null;
  }
  const say = (m: Record<string, unknown>) =>
    act(() => {
      window.dispatchEvent(
        new MessageEvent("message", {
          data: { ...ok, ...m },
          origin: window.location.origin,
          source: frame as unknown as MessageEventSource,
        }),
      );
    });

  beforeEach(() => {
    sent.length = 0;
    onPilotChanged.mockClear();
    fetchMock.mockClear();
    vi.stubGlobal("fetch", fetchMock);
    // jsdom принимает в source только настоящие окна
    vi.stubGlobal("MessageEvent", class extends Event {
      data: unknown; origin: string; source: unknown;
      constructor(type: string, init: { data: unknown; origin: string; source: unknown }) {
        super(type);
        this.data = init.data; this.origin = init.origin; this.source = init.source;
      }
    });
    useSkin.getState().setSkin("spaceship");
  });
  afterEach(() => {
    act(() => root?.unmount());
    root = null;
    vi.unstubAllGlobals();
  });

  it("answers ready with theme and language, then reports pilot and theme changes", () => {
    const ui = render(<Host callsign="Ada" />);
    expect(sent).toEqual([]);
    say({ type: "ready" });
    expect(sent[0]).toMatchObject({ source: "star-typing-host", v: 1, type: "context", skin: "spaceship" });
    expect(typeof sent[0].uiLang).toBe("string");
    ui.rerender(<Host callsign="Bob" />);
    expect(sent.at(-1)).toMatchObject({ type: "pilot" });
    act(() => useSkin.getState().setSkin("steampunk"));
    expect(sent.some((m) => m.type === "context" && m.skin === "steampunk")).toBe(true);
  });

  it("applies and saves the theme chosen in the module, ignores unknown ones", () => {
    render(<Host callsign="Ada" />);
    say({ type: "skin", skin: "nope" });
    expect(useSkin.getState().skin.id).toBe("spaceship");
    say({ type: "skin", skin: "neon_city" });
    expect(useSkin.getState().skin.id).toBe("neon_city");
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(String((fetchMock.mock.calls[0][1] as RequestInit).body)).toContain("neon_city");
  });

  it("reloads the profile only when the module has another pilot", () => {
    render(<Host callsign="Ada" />);
    say({ type: "pilot", callsign: "Ada" });
    expect(onPilotChanged).not.toHaveBeenCalled();
    say({ type: "pilot", callsign: "", pilotId: null });
    expect(onPilotChanged).toHaveBeenCalledTimes(1);
  });

  it("turns module progress into refresh events", () => {
    const xp = vi.fn();
    const progress = vi.fn();
    window.addEventListener("st-xp", xp);
    window.addEventListener(PROGRESS_EVENT, progress);
    render(<Host callsign="Ada" />);
    say({ type: "progress" });
    expect(xp).toHaveBeenCalledTimes(1);
    expect(progress).toHaveBeenCalledTimes(1);
    window.removeEventListener("st-xp", xp);
    window.removeEventListener(PROGRESS_EVENT, progress);
  });
});
