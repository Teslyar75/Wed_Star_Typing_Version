import { describe, expect, it } from "vitest";
import { applyTheme, clearSkinArtifacts, readable, SKIN_FONTS_ID } from "./applyTheme";
import { clearSkinVoice, setSkinVoice, skinRank, voiceLookup } from "./voice";
import { ALL_SKINS, skinSoundsFor } from "./skinStore";
import oldEngland from "../../../packages/themes/old_england.json";
import spaceship from "../../../packages/themes/spaceship.json";
import type { SkinTheme } from "./applyTheme";
import { bgEngineOf } from "../fx/SkinBackground";
import { missionTitle, setSkinVoice as setV } from "./voice";

const OE = oldEngland as unknown as SkinTheme;
const SS = spaceship as unknown as SkinTheme;

describe("skin world (S8 E1)", () => {
  it("applies forms + fonts and hard-resets them on switch", () => {
    const root = document.documentElement;
    applyTheme(OE);
    expect(root.dataset.kitPanel).toBe("column");
    expect(root.dataset.kitBridge).toBe("desk");
    expect(root.dataset.shapeCard).toBe("newspaper");
    expect(root.style.getPropertyValue("--st-paper")).toBe("#efe7d4");
    expect(document.getElementById(SKIN_FONTS_ID)?.textContent).toContain("Playfair Display SC");

    applyTheme(SS);
    expect(root.dataset.kitPanel).toBe("bevel");
    expect(root.dataset.shapeCard).toBeUndefined();
    expect(root.style.getPropertyValue("--st-paper")).toBe("");
    expect(document.getElementById(SKIN_FONTS_ID)).toBeNull();
    clearSkinArtifacts();
    expect(root.dataset.kitPanel).toBeUndefined();
  });

  it("every skin has its own bridge, idea in seven languages and readable fills", () => {
    expect(new Set(ALL_SKINS.map((s) => s.kit?.bridge)).size).toBe(7);
    for (const s of ALL_SKINS) {
      for (const l of ["ru", "uk", "en", "de", "es", "fr", "it"]) expect(s.idea?.[l], `${s.id}.${l}`).toBeTruthy();
      if (s.id === "spaceship") continue;
      for (const l of ["ru", "uk", "en", "de"]) expect(s.voice?.[l]?.engine, `${s.id}.${l}`).toBeTruthy();
      expect(s.ranks_i18n?.ru).toHaveLength(8);
    }
    expect(readable("#7f4f36", "#292926", "#dcd8ca")).toBe("#ffffff");
    expect(readable("#FFB000", "#D6F4FF", "#03060C")).toBe("#03060C");
  });

  it("voice pack overlays with fallback and is cleared", () => {
    setSkinVoice(OE.voice, OE.ranks_i18n);
    expect(voiceLookup("bridge", "ru")).toBe("Флит-стрит");
    expect(voiceLookup("entry.takeoff", "en")).toBe("MIND THE GAP!");
    expect(voiceLookup("no_such_key", "ru")).toBeUndefined();
    expect(skinRank("Кадет", "ru")).toBe("Посыльный");
    expect(skinRank("Адмирал флота", "en")).toBe("Editor-in-chief of Fleet Street");
    expect(skinRank("Неизвестно", "ru")).toBe("Неизвестно");
    clearSkinVoice();
    expect(voiceLookup("bridge", "ru")).toBeUndefined();
    expect(skinRank("Кадет", "ru")).toBe("Кадет");
  });

  it("old_england vocabulary covers ru/uk/en/de and 8 ranks each", () => {
    for (const l of ["ru", "uk", "en", "de"]) {
      expect(OE.voice?.[l]?.bridge).toBeTruthy();
      expect(OE.voice?.[l]?.["entry.title"]).toBeTruthy();
      expect(OE.ranks_i18n?.[l]).toHaveLength(8);
    }
  });

  it("per-skin sounds only when sounds_ready, else starship fallback", () => {
    expect(skinSoundsFor(OE)?.click).toContain("old_england");
    expect(skinSoundsFor({ id: "steampunk", colors: {}, sounds: { click: "/x.wav" } })?.click).toContain("spaceship");
  });

  it("skin background replaces space; missions in-world", () => {
    expect(bgEngineOf(SS)).toBe("living_space");
    expect(bgEngineOf(OE)).toBe("london_fog");
    setV(OE.voice, OE.ranks_i18n);
    expect(missionTitle(1, "Стыковка", "ru")).toBe("Первая заметка");
    expect(missionTitle(1, "Docking", "en")).toBe("First column");
    clearSkinVoice();
    expect(missionTitle(1, "Стыковка", "ru")).toBe("Стыковка");
  });
});
