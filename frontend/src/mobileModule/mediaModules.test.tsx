import { readFileSync } from "node:fs";
import { act, useRef } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { initI18n } from "../i18n/setup";
import { useRadio } from "../radio/radioStore";
import { useSkin } from "../theme/skinStore";
import { MODULES, usePhone, type ModuleId } from "./mobileModuleStore";
import PhoneDialog, { qrPath } from "./PhoneDialog";
import APPS from "./phoneApps.json";
import { fromModule, useMediaBridge } from "./useMediaBridge";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const wave = { uuid: "u1", name: "Кино FM", url: "https://a/1", favicon: "", country: "UA", countrycode: "UA", language: "", tags: "rock", bitrate: 128, codec: "MP3" };
let root: Root | null = null;

function makeFrame() {
  const sent: Record<string, unknown>[] = [];
  return { sent, frame: { postMessage: (m: Record<string, unknown>) => sent.push(m) } as unknown as Window };
}
type Fake = ReturnType<typeof makeFrame>;

function Host({ module, fake, callsign }: { module: ModuleId; fake: Fake; callsign: string }) {
  const ref = useRef({ contentWindow: fake.frame } as HTMLIFrameElement);
  useMediaBridge(ref, { open: true, module, callsign });
  return null;
}
const say = (fake: Fake, module: string, m: Record<string, unknown>) =>
  act(() => {
    window.dispatchEvent(new MessageEvent("message", {
      data: { source: `star-${module}-module`, v: 1, ...m },
      origin: window.location.origin,
      source: fake.frame as unknown as MessageEventSource,
    }));
  });

beforeAll(async () => {
  vi.stubGlobal("fetch", vi.fn(() => Promise.resolve(new Response("{}", { status: 404 }))));
  await initI18n("ru");
});

describe("модули «Радиорубки»", () => {
  let radio: Fake;
  let player: Fake;
  beforeEach(() => {
    vi.stubGlobal("fetch", vi.fn(() => Promise.resolve(new Response("{}"))));
    vi.stubGlobal("MessageEvent", class extends Event {
      data: unknown; origin: string; source: unknown;
      constructor(type: string, init: { data: unknown; origin: string; source: unknown }) {
        super(type);
        this.data = init.data; this.origin = init.origin; this.source = init.source;
      }
    });
    useSkin.getState().setSkin("bathyscaphe");
    useRadio.setState({ favs: [], playing: false });
    [radio, player] = [makeFrame(), makeFrame()];
    root = createRoot(document.createElement("div"));
    act(() => root?.render(<><Host module="radio" fake={radio} callsign="Ada" /><Host module="player" fake={player} callsign="Ada" /></>));
  });
  afterEach(() => {
    act(() => root?.unmount());
    root = null;
    vi.unstubAllGlobals();
  });

  it("получает тему, язык, позывной и «Мои волны»", () => {
    expect(radio.sent).toEqual([]);
    say(radio, "radio", { type: "ready" });
    expect(radio.sent[0]).toMatchObject({ source: "star-typing-host", type: "context", skin: "bathyscaphe", uiLang: "ru", callsign: "Ada", favs: [] });
    act(() => useSkin.getState().setSkin("zen_garden"));
    expect(radio.sent.at(-1)).toMatchObject({ type: "context", skin: "zen_garden" });
    say(player, "player", { type: "ready" });
    expect(player.sent[0]).toMatchObject({ callsign: "Ada" });
    expect(player.sent[0]).not.toHaveProperty("favs");
  });

  it("звёздочка в модуле сохраняет волну пилоту, негодное отбрасывается", () => {
    say(radio, "radio", { type: "ready" });
    say(radio, "radio", { type: "favs", favs: [wave, { name: "x", url: "javascript:1" }, null] });
    expect(useRadio.getState().favs).toMatchObject([{ stationuuid: "u1", name: "Кино FM", url_resolved: "https://a/1" }]);
    expect(fetch).toHaveBeenCalledWith("/api/radio/favs", expect.objectContaining({ method: "PUT" }));
    say(player, "player", { type: "favs", favs: [] });
    say(player, "radio", { type: "favs", favs: [] });
    expect(useRadio.getState().favs).toHaveLength(1);
    expect(fromModule({ name: "x", url: "file:///c" })).toBeNull();
  });

  it("играет что-то одно", () => {
    useRadio.setState({ playing: true });
    radio.sent.length = player.sent.length = 0;
    say(radio, "radio", { type: "playing" });
    expect(useRadio.getState().playing).toBe(false);
    expect(player.sent.at(-1)).toMatchObject({ type: "pause" });
    expect(radio.sent.some((m) => m.type === "pause")).toBe(false);
    act(() => useRadio.setState({ playing: true }));
    expect(radio.sent.at(-1)).toMatchObject({ type: "pause" });
  });
});

describe("читалка", () => {
  it("просит программу найти лишнее и может не ждать", async () => {
    vi.stubGlobal("MessageEvent", class extends Event {
      data: unknown; origin: string; source: unknown;
      constructor(type: string, init: { data: unknown; origin: string; source: unknown }) {
        super(type);
        this.data = init.data; this.origin = init.origin; this.source = init.source;
      }
    });
    const asked: Record<string, unknown>[] = [];
    const signals: AbortSignal[] = [];
    vi.stubGlobal("fetch", vi.fn((url: string, init?: RequestInit) => {
      if (!url.includes("trim-plan")) return Promise.resolve(new Response("{}", { status: 404 }));
      asked.push(JSON.parse(String(init?.body)) as Record<string, unknown>);
      signals.push(init!.signal!);
      if (asked.length > 1) return new Promise(() => undefined);
      return Promise.resolve(new Response(JSON.stringify({ items: [], by: "ai", agent: "Кит" })));
    }));
    const fake = makeFrame();
    root = createRoot(document.createElement("div"));
    act(() => root?.render(<Host module="reader" fake={fake} callsign="Ada" />));
    say(fake, "reader", { type: "trim", id: 7, text: "Книга", title: "Дорога" });
    await act(() => new Promise((r) => setTimeout(r, 20)));
    expect(asked[0]).toMatchObject({ text: "Книга", title: "Дорога", ai: true });
    expect(fake.sent.at(-1)).toMatchObject({ type: "trim-plan", id: 7, by: "ai", agent: "Кит" });
    say(fake, "reader", { type: "trim", id: 8, text: "Книга" });
    await act(() => new Promise((r) => setTimeout(r, 20)));
    say(fake, "reader", { type: "trim-skip", id: 8 });
    await act(() => new Promise((r) => setTimeout(r, 20)));
    expect(signals[1]!.aborted).toBe(true);
    expect(fake.sent.filter((m) => m.type === "trim-plan")).toHaveLength(1);
    act(() => root?.unmount());
    root = null;
    vi.unstubAllGlobals();
  });
});

describe("«На телефон»", () => {
  it("показывает код каждого приложения и закрывается по Esc", () => {
    root = createRoot(document.createElement("div"));
    act(() => root?.render(<PhoneDialog />));
    expect(document.querySelector("[data-testid=phone-dialog]")).toBeNull();
    act(() => usePhone.getState().show("player"));
    const box = document.querySelector<HTMLElement>("[data-testid=phone-dialog]")!;
    expect(box.querySelector("svg")!.getAttribute("aria-label")).toContain("app=player");
    act(() => box.querySelectorAll<HTMLButtonElement>(".phone-apps button")[4]!.click());
    expect(box.querySelector<HTMLAnchorElement>("a")!.href).toBe(`${APPS.languages.url}&lang=ru`);
    act(() => box.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })));
    expect(usePhone.getState().app).toBeNull();
    act(() => root?.unmount());
  });

  it("рисует три угловых квадрата кода", () => {
    const { size, rows } = APPS.radio;
    const d = qrPath(size, rows);
    for (const [x, y] of [[0, 0], [size - 1, 0], [0, size - 1]]) expect(d).toContain(`M${x} ${y}h`);
    expect(d).not.toContain(`M${size - 1} ${size - 1 + 1}h`);
  });

  it("сборки модулей лежат в программе и ссылаются на свои файлы", () => {
    for (const { src } of Object.values(MODULES)) {
      const html = readFileSync(`public${src}index.html`, "utf-8");
      const js = [...html.matchAll(/src="([^"]+\.js)"/g)].map((m) => m[1]!);
      expect(js.length).toBeGreaterThan(0);
      for (const f of js) expect(readFileSync(`public${f}`, "utf-8").length).toBeGreaterThan(100);
    }
  });
});
