import { fitsSkin } from "../lounge/parts";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { ALL_IDS } from "../lounge/LoungePanel";
import { initI18n } from "../i18n/setup";
import ExperiencedChrome, { forgetLists } from "./ExperiencedChrome";
import { leaves, type NavNode } from "./navTree";
import type { Tab } from "./tabs";
import { XP_DICTS } from "./xpI18n";
import { slidesFor } from "./xpSlides";
import { useUiVariant } from "./uiVariant";
import { ZONE_ORDER } from "./zones";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let host: HTMLDivElement;
let root: Root;
const onOpen = vi.fn();
const onOpenZone = vi.fn();
const onCloseWork = vi.fn();
const MISSIONS = { missions: Array.from({ length: 19 }, (_, i) => ({ title: `M${i + 1}` })) };

beforeAll(async () => {
  globalThis.fetch = vi.fn(async (url: string) =>
    String(url).includes("/terminal/linux") ? new Response(JSON.stringify(MISSIONS)) : new Response("{}", { status: 404 })) as unknown as typeof fetch;
  await initI18n("ru");
});

beforeEach(() => {
  forgetLists();
  vi.clearAllMocks();
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

const show = (tab: Tab = "bridge", workOpen = false) =>
  act(() => root.render(<ExperiencedChrome skinId="spaceship" activeTab={tab} workOpen={workOpen} onOpen={onOpen} onOpenZone={onOpenZone} onCloseWork={onCloseWork} />));
const press = (...keys: string[]) =>
  keys.forEach((k) => act(() => void window.dispatchEvent(new KeyboardEvent("keydown", { key: k.length > 1 ? k : `Arrow${{ L: "Left", R: "Right", U: "Up", D: "Down" }[k]}`, bubbles: true, cancelable: true }))));
const zone = () => host.querySelector(".xp-dash-btn.active")?.getAttribute("data-xp-zone");
const cols = () => [...host.querySelectorAll("[data-xp-col]")].map((c) => c.getAttribute("data-xp-col"));
const row = () => [...host.querySelectorAll(".xp-row.on")].pop()?.getAttribute("data-xp-row");

describe("«Опытный пилот»: одно правило стрелок", () => {
  it("на пустом экране только ленты: ни меню, ни списков", () => {
    show();
    expect(host.querySelectorAll("[data-xp-zone]")).toHaveLength(ZONE_ORDER.length + 1);
    expect(host.querySelectorAll("[data-xp-side]")).toHaveLength(5);
    expect(host.querySelector(".xp-col, .xp-top-menu")).toBeNull();
  });

  it("← → меняют раздел, правая лента показывает его содержимое", () => {
    show();
    press("R");
    expect(zone()).toBe("languages");
    expect(host.querySelectorAll("[data-xp-side]")).toHaveLength(5);
    press("R");
    expect([...host.querySelectorAll("[data-xp-side]")].map((e) => e.getAttribute("data-xp-side"))).toEqual(leaves("speedread").map((n) => n.id));
    press("L", "L", "Enter");
    expect(onOpenZone).toHaveBeenCalledWith("bridge");
  });

  it("← входит в список, → выходит, и так на любую глубину", () => {
    show();
    press("R", "D");
    expect(cols()).toEqual(["languages:en"]);
    expect(row()).toBeUndefined();
    press("L", "D", "D", "D");
    expect(row()).toBe("languages:en/g-words");
    press("L", "L");
    expect(row()).toBe("languages:en/sets/std");
    press("L");
    expect(row()).toBe("languages:en/sets/std");
    press("R", "R");
    expect(row()).toBe("languages:en/g-words");
    press("R");
    expect(row()).toBeUndefined();
    press("R", "R");
    expect(zone()).toBe("speedread");
  });

  it("Enter открывает выбранное место, Esc — шаг назад, ↑ с первого — наверх", () => {
    show();
    press("R", "D", "D", "L", "D", "L");
    expect(row()).toBe("languages:de/path/A1");
    press("Escape");
    expect(row()).toBe("languages:de/path");
    press("L", "D", "D", "Enter");
    expect((onOpen.mock.calls[0]![0] as NavNode).path).toEqual(["de", "path", "B1"]);
    press("D", "U", "U", "U", "R");
    expect(zone()).toBe("speedread");
  });

  it("список с сервера: ждёт загрузки и пускает внутрь", async () => {
    show("lounge");
    press("D", "D", "L", "D", "D");                 // «Тренажёры» → Linux
    expect(row()).toBe("lounge:linux");
    press("L");
    expect(row(), "ещё грузится: стоим на той же строке").toBe("lounge:linux");
    await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
    press("L", ...Array<string>(25).fill("D"), "Enter");
    expect((onOpen.mock.calls[0]![0] as NavNode).path).toEqual(["linux", "18"]);
  });

  it("«Домой»: смена скина и снятие оболочки", () => {
    show();
    press("L", "D", "D", "Enter");
    expect(onOpen.mock.calls[0]![0]).toMatchObject({ act: "shell" });
  });

  it("в открытом разделе стрелки принадлежат ему", () => {
    show("radio", true);
    press("D", "L", "Enter");
    expect(onOpen).not.toHaveBeenCalled();
    expect(host.querySelector(".xp-col")).toBeNull();
    act(() => host.querySelector<HTMLButtonElement>('[data-xp-zone="home"]')!.click());
    expect(onCloseWork).toHaveBeenCalled();
  });
});

describe("содержимое лент", () => {
  it("у «Отдыха» те же игры и курсы, что в самом разделе", () => {
    const inside = leaves("lounge").flatMap((p) => p.kids!() as NavNode[]);
    expect(inside.map((n) => n.path![0]).sort()).toEqual(ALL_IDS.filter((id) => fitsSkin(id, "spaceship")).sort());
  });

  it("у каждого пункта есть подпись, id не повторяются", () => {
    const seen: string[] = [];
    const walk = (n: NavNode) => {
      seen.push(n.id);
      expect(n.label, n.id).toBeTruthy();
      expect(n.label, n.id).not.toMatch(/^[a-z]+_[a-z_]+$/);
      const kids = /^(lounge|speedread|missions\/)/.test(n.id) ? [] : n.kids?.();
      if (Array.isArray(kids)) kids.forEach(walk);
    };
    ZONE_ORDER.forEach((z) => leaves(z).forEach(walk));
    expect(new Set(seen).size).toBe(seen.length);
    expect(seen.length).toBeGreaterThan(150);
  });

  it("слова есть на всех языках", () => {
    const keys = Object.keys(XP_DICTS.ru!).sort();
    for (const [lang, d] of Object.entries(XP_DICTS)) expect(Object.keys(d).sort(), lang).toEqual(keys);
  });

  it("у каждого мира свои фотографии", () => {
    expect(slidesFor("spaceship").every((u) => u.includes("starship"))).toBe(true);
    for (const s of ["steampunk", "bathyscaphe", "scriptorium", "neon_city", "zen_garden", "old_england"])
      expect(slidesFor(s).every((u) => u.includes(`/${s}/`)), s).toBe(true);
  });

  it("F10 возвращает вид, который был под оболочкой", () => {
    const ui = useUiVariant.getState();
    ui.setVariant("alt");
    ui.toggleShell();
    expect(useUiVariant.getState().variant).toBe("experienced");
    ui.toggleShell();
    expect(useUiVariant.getState().variant).toBe("alt");
    ui.setVariant("classic");
  });
});
