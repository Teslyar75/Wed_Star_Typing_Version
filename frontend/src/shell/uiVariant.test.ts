import { describe, expect, it } from "vitest";
import { readVariant, useUiVariant } from "./uiVariant";
import { screensForTab, titleKeyForTab } from "./compartments";

describe("ui variant", () => {
  it("defaults to classic", () => {
    expect(readVariant(null)).toBe("classic");
    expect(readVariant("junk")).toBe("classic");
    expect(readVariant("alt")).toBe("alt");
  });
});

describe("compartment screens (ОБЗОР ▾)", () => {
  it("bridge zone lists all bridge screens", () => {
    expect(screensForTab("cargo").map((s) => s.tab)).toEqual([
      "bridge",
      "missions",
      "cargo",
      "log",
      "bridgeSettings",
    ]);
  });
  it("every zone has at least one screen", () => {
    for (const t of ["languages", "speedread", "lounge", "radio", "comm", "docs", "orion", "settings"] as const) {
      expect(screensForTab(t).length).toBeGreaterThanOrEqual(1);
    }
  });
  it("title is the current screen", () => {
    expect(titleKeyForTab("log")).toBe("flight_log");
    expect(titleKeyForTab("radio")).toBe("radio");
  });
});

describe("uiVariant experienced", () => {
  it("читает и сохраняет experienced", () => {
    expect(readVariant("experienced")).toBe("experienced");
    useUiVariant.getState().setVariant("experienced");
    expect(document.documentElement.dataset.uiVariant).toBe("experienced");
    useUiVariant.getState().setVariant("classic");
  });
});
