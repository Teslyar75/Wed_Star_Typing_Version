import { describe, expect, it } from "vitest";
import { clampGeom, defaultGeom } from "./mobileModuleStore";
import { applyResize } from "./MobileModuleWidget";

describe("mobile module geometry", () => {
  it("keeps size within min and 95vw/92vh", () => {
    const g = clampGeom({ x: 0, y: 0, w: 100, h: 100 }, 1200, 800);
    expect(g.w).toBe(320);
    expect(g.h).toBe(480);
    const big = clampGeom({ x: 0, y: 0, w: 5000, h: 5000 }, 1200, 800);
    expect(big.w).toBe(1140);
    expect(big.h).toBe(736);
  });
  it("never lets the window get lost off-screen", () => {
    const g = clampGeom({ x: -5000, y: 5000, w: 390, h: 740 }, 1200, 800);
    expect(g.x).toBe(0);
    expect(g.y).toBe(800 - g.h);
    const r = clampGeom({ x: 5000, y: -50, w: 390, h: 740 }, 1200, 800);
    expect(r.x).toBe(1200 - 390);
    expect(r.y).toBe(0);
  });
  it("default is phone-like and inside the viewport", () => {
    const g = defaultGeom(1600, 900);
    expect(g.w).toBe(390);
    expect(g.h).toBe(740);
    expect(g.x + g.w).toBeLessThanOrEqual(1600);
  });
  it("resizes from west/north edges keeping the opposite edge fixed", () => {
    const g0 = { x: 100, y: 100, w: 400, h: 600 };
    expect(applyResize(g0, "w", 50, 0)).toEqual({ x: 150, y: 100, w: 350, h: 600 });
    expect(applyResize(g0, "n", 0, -40)).toEqual({ x: 100, y: 60, w: 400, h: 640 });
    expect(applyResize(g0, "se", 20, 30)).toEqual({ x: 100, y: 100, w: 420, h: 630 });
    expect(applyResize(g0, "w", 500, 0).w).toBe(320);
  });
});
