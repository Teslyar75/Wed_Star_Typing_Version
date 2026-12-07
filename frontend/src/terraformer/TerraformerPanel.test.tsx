// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import TerraformerPanel from "./TerraformerPanel";

let root: ReturnType<typeof createRoot> | null = null;
let host: HTMLDivElement | null = null;

beforeEach(() => {
  vi.stubGlobal(
    "fetch",
    vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ levels: [{ code: "A1", pct: 75 }] }),
    }),
  );
});

afterEach(() => {
  if (root) act(() => root!.unmount());
  host?.remove();
  root = null;
  host = null;
  localStorage.clear();
  vi.unstubAllGlobals();
});

describe("TerraformerPanel", () => {
  it("открывает Ангар с 12 моделями и переключается в изометрическую стратегию", async () => {
    host = document.createElement("div");
    document.body.appendChild(host);
    root = createRoot(host);

    await act(async () => {
      root!.render(<TerraformerPanel />);
    });

    expect(host.textContent).toContain("Линейка CEFR (8)");
    expect(host.textContent).toContain("Частотные S-серии (4)");
    expect(host.textContent).toContain("A1");
    expect(host.textContent).toContain("C2");

    const launchBtn = Array.from(host.querySelectorAll("button")).find((b) =>
      b.textContent?.includes("Высадка на планету"),
    );
    expect(launchBtn).toBeTruthy();

    await act(async () => {
      launchBtn!.click();
    });

    expect(host.querySelector("canvas.tf-canvas")).toBeTruthy();
    expect(host.textContent).toContain("Железная платформа");
    expect(host.textContent).toContain("Биокупол");
  });
});
