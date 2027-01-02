// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import LoungePanel from "./LoungePanel";
import { useSkin } from "../theme/skinStore";
import { MODULES, usePhone } from "../mobileModule/mobileModuleStore";

let host: HTMLDivElement | null = null;
let root: Root | null = null;
const originalFetch = globalThis.fetch;

afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
  root = null;
  host = null;
  globalThis.fetch = originalFetch;
  localStorage.clear();
});

describe("LoungePanel", () => {
  it("uses desktop card order and keeps the comic on its own shelf", async () => {
    globalThis.fetch = vi.fn(async () => new Response("[]", { status: 200 })) as typeof fetch;
    host = document.createElement("div");
    document.body.appendChild(host);
    root = createRoot(host);

    await act(async () => {
      root!.render(<LoungePanel />);
    });

    const cards = () => [...host!.querySelectorAll<HTMLElement>(".lounge-card")].map((card) => card.dataset.gameId);
    const part = (id: string) => act(async () => host!.querySelector<HTMLElement>(`[data-part="${id}"]`)!.click());
    expect(cards()).toEqual(["tetris", "snake", "breakout"]);
    expect(host.querySelector("[data-emblem]")).toBeNull();
    await part("trainers");
    expect(cards()).toEqual(["vim", "docker", "linux", "powershell"]);
    await part("courses");
    expect(cards()).toEqual(["python", "golang", "sql", "mongo", "html", "css", "javascript", "datascience", "ml", "neural", "pytorch",
      "networks", "algorithms", "patterns", "architecture"]);
    expect(host.querySelectorAll(".lounge-group")).toHaveLength(4);
    expect(host.querySelectorAll("[data-emblem]")).toHaveLength(15);
    expect(host.querySelectorAll("[data-lounge-module]")).toHaveLength(2);
    await act(async () => host!.querySelector<HTMLElement>('[data-lounge-module="phone"]')!.click());
    expect(usePhone.getState().app).toBe("courses");
    await act(async () => host!.querySelector<HTMLElement>('[data-lounge-module="courses"]')!.click());
    expect(MODULES.courses.store.getState().open).toBe(true);
    await part("workshop");
    expect(host.querySelector("[data-lounge-module]")).toBeNull();
    expect(cards()).toEqual(["player"]);
    expect(host.querySelector("[data-emblem]")).not.toBeNull();
    await part("games");

    // полка комикса видна в любом скине; играть — в «Звездолёте», карточка его включает
    await part("exams");
    expect(cards()).toEqual(["planet"]);
    expect(host.querySelector(".lounge-shot")?.getAttribute("src")).toBe("/planet/cover.webp");
    await act(async () => useSkin.setState({ skin: { ...useSkin.getState().skin, id: "zen_garden" } }));
    expect(cards()).toEqual(["planet"]);
    expect(host.querySelector("[data-skin-note]")).not.toBeNull();
    const button = () => host!.querySelector<HTMLElement>(".lounge-play-btn")!;
    expect(button().textContent).toContain("Звездолёт");
    await act(async () => button().click());
    expect(useSkin.getState().skin.id).toBe("spaceship");
    expect(host.querySelector(".lounge-play")).toBeNull();
    expect(host.querySelector("[data-skin-note]")).toBeNull();
    expect(button().textContent).toContain("▶");
  });
});
