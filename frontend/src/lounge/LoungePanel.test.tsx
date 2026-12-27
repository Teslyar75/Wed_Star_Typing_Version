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

    const ids = [...host.querySelectorAll<HTMLElement>(".lounge-card")].map((card) => card.dataset.gameId);
    expect(ids).toEqual([
      "tetris",
      "snake",
      "breakout",
      "terraformer",
      "vim",
      "docker",
      "linux",
      "powershell",
      "sql", "mongo", "python", "golang", "datascience", "ml", "neural", "pytorch",
      "algorithms", "patterns", "architecture", "html", "css", "javascript",
    ]);
    const emblems = [...host.querySelectorAll("[data-emblem]")].map((node) => node.getAttribute("data-emblem"));
    expect(emblems).toHaveLength(18);                     // все, кроме четырёх аркад
    expect(emblems).not.toContain("tetris");

    await act(async () => {
      host!.querySelector<HTMLElement>('[data-game-id="terraformer"] button')!.click();
    });
    expect(host.querySelector('[data-testid="terraformer-strategy"]')).not.toBeNull();
  });
});
