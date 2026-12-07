import { describe, expect, it } from "vitest";
import { applyTheme, clearSkinArtifacts } from "./applyTheme";

describe("applyTheme hard reset", () => {
  it("wipes previous skin vars before applying the next", () => {
    const root = document.documentElement;
    applyTheme({
      id: "bathyscaphe",
      colors: { bg: "#021219", accent: "#ffcf4a", cyan: "#2ee6c5", text: "#bff7ee", purple: "#6bb8ff" },
    });
    expect(root.style.getPropertyValue("--st-purple")).toBe("#6bb8ff");
    expect(root.dataset.skin).toBe("bathyscaphe");

    applyTheme({
      id: "spaceship",
      colors: { bg: "#03060C", accent: "#FFB000", cyan: "#00E5FF", text: "#D6F4FF" },
    });
    expect(root.dataset.skin).toBe("spaceship");
    expect(root.style.getPropertyValue("--st-bg")).toBe("#03060C");
    expect(root.style.getPropertyValue("--st-accent")).toBe("#FFB000");
    // ключ, которого нет в новом скине — не должен остаться от прошлого
    expect(root.style.getPropertyValue("--st-purple")).toBe("");
  });

  it("clearSkinArtifacts removes all --st-* and dataset", () => {
    const root = document.documentElement;
    applyTheme({ id: "x", colors: { bg: "#111", accent: "#222", cyan: "#333" } });
    root.dataset.bgEngine = "sonar";
    clearSkinArtifacts(root);
    expect(root.style.getPropertyValue("--st-bg")).toBe("");
    expect(root.dataset.skin).toBeUndefined();
    expect(root.dataset.bgEngine).toBeUndefined();
  });
});

import bathyscaphe from "../../../packages/themes/bathyscaphe.json";
import neonCity from "../../../packages/themes/neon_city.json";
import oldEngland from "../../../packages/themes/old_england.json";
import scriptorium from "../../../packages/themes/scriptorium.json";
import spaceship from "../../../packages/themes/spaceship.json";
import steampunk from "../../../packages/themes/steampunk.json";
import zenGarden from "../../../packages/themes/zen_garden.json";
import type { SkinTheme } from "./applyTheme";

function luminance(hex: string): number {
  const h = hex.replace("#", "");
  const n = parseInt(h, 16);
  const lin = (c: number) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * lin((n >> 16) & 255) + 0.7152 * lin((n >> 8) & 255) + 0.0722 * lin(n & 255);
}

function contrast(a: string, b: string): number {
  const la = luminance(a);
  const lb = luminance(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

describe("all 7 skins contrast & tone", () => {
  const SKINS = [
    bathyscaphe,
    neonCity,
    oldEngland,
    scriptorium,
    spaceship,
    steampunk,
    zenGarden,
  ] as unknown as SkinTheme[];

  it("sets light tone for scriptorium/zen_garden and dark for others, passes cyan_deep/alt_ui", () => {
    const root = document.documentElement;
    applyTheme(scriptorium as unknown as SkinTheme);
    expect(root.dataset.skinTone).toBe("light");
    expect(root.style.colorScheme).toBe("light");

    applyTheme(zenGarden as unknown as SkinTheme);
    expect(root.dataset.skinTone).toBe("light");

    applyTheme(spaceship as unknown as SkinTheme);
    expect(root.dataset.skinTone).toBe("dark");
    expect(root.dataset.altProfile).toBe("starship");
    expect(root.style.getPropertyValue("--st-cyan-deep")).toBe("#06303B");

    clearSkinArtifacts(root);
    expect(root.dataset.skinTone).toBeUndefined();
    expect(root.dataset.altProfile).toBeUndefined();
  });

  it("every skin has WCAG AA (>= 4.5) contrast for text on bg and panel", () => {
    for (const s of SKINS) {
      expect(contrast(s.colors.text, s.colors.bg), `${s.id} text/bg`).toBeGreaterThanOrEqual(4.5);
      expect(contrast(s.colors.text, s.colors.panel), `${s.id} text/panel`).toBeGreaterThanOrEqual(4.5);
    }
  });
});
