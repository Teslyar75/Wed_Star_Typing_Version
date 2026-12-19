import { describe, expect, it, vi } from "vitest";

describe("stage fit", () => {
  it("does not shrink the lounge to fit its full game list", async () => {
    const stage = document.createElement("main");
    stage.className = "stage";
    const lounge = document.createElement("section");
    lounge.className = "lounge lounge-lobby";
    stage.append(lounge);
    document.body.append(stage);

    Object.defineProperties(stage, {
      clientHeight: { configurable: true, value: 500 },
      clientWidth: { configurable: true, value: 800 },
    });
    Object.defineProperties(lounge, {
      scrollHeight: { configurable: true, value: 1800 },
      scrollWidth: { configurable: true, value: 1200 },
    });

    class ResizeObserverStub {
      observe() {}
      disconnect() {}
    }

    vi.stubGlobal("ResizeObserver", ResizeObserverStub);
    vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => {
      callback(0);
      return 1;
    });
    vi.stubGlobal("cancelAnimationFrame", () => undefined);

    try {
      const { installStageFit } = await import("./stageFit");
      const dispose = installStageFit(() => stage);
      window.dispatchEvent(new Event("resize"));
      dispose();

      expect(stage.style.getPropertyValue("--st-fit-scale")).toBe("1");
      expect(lounge.style.overflow).toBe("");
    } finally {
      stage.remove();
      vi.unstubAllGlobals();
    }
  });
});
