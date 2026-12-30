// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import LoungePanel from "./LoungePanel";

vi.mock("../terraformer/TerraformerStrategy", () => ({
  TerraformerStrategy: ({ backLabel }: { backLabel: string }) => (
    <div data-testid="terraformer-strategy">{backLabel}</div>
  ),
}));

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
  it("uses desktop card order and opens Terraformer from the lounge", async () => {
    globalThis.fetch = vi.fn(async () => new Response("[]", { status: 200 })) as typeof fetch;
    host = document.createElement("div");
    document.body.appendChild(host);
    root = createRoot(host);

    await act(async () => {
      root!.render(<LoungePanel />);
    });

    const cards = () => [...host!.querySelectorAll<HTMLElement>(".lounge-card")].map((card) => card.dataset.gameId);
    const part = (id: string) => act(async () => host!.querySelector<HTMLElement>(`[data-part="${id}"]`)!.click());
    expect(cards()).toEqual(["tetris", "snake", "breakout", "terraformer"]);
    expect(host.querySelector("[data-emblem]")).toBeNull();
    await part("trainers");
    expect(cards()).toEqual(["vim", "docker", "linux", "powershell"]);
    await part("courses");
    expect(cards()).toEqual(["python", "golang", "sql", "mongo", "html", "css", "javascript", "datascience", "ml", "neural", "pytorch",
      "algorithms", "patterns", "architecture"]);
    expect(host.querySelectorAll(".lounge-group")).toHaveLength(4);
    expect(host.querySelectorAll("[data-emblem]")).toHaveLength(14);
    await part("workshop");
    expect(cards()).toEqual(["player"]);
    expect(host.querySelector("[data-emblem]")).not.toBeNull();
    await part("games");

    await act(async () => {
      host!.querySelector<HTMLElement>('[data-game-id="terraformer"] button')!.click();
    });
    expect(host.querySelector('[data-testid="terraformer-strategy"]')).not.toBeNull();
  });
});
