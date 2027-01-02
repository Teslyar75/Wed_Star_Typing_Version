import { describe, expect, it } from "vitest";
import { DEFERRED_ZONES, ZONE_ORDER, zoneFromDigit } from "./zones";
import { EN_PAGES } from "./routes";

describe("S1 zone contract", () => {
  it("шапка — без «Лаборатории» и «Терраформера»; Эфир после радио", () => {
    expect(ZONE_ORDER).toEqual([
      "bridge",
      "languages",
      "speedread",
      "lounge",
      "radio",
      "comm",
      "docs",
      "orion",
      "shop",
      "settings",
    ]);
    expect(ZONE_ORDER).toHaveLength(10);
    expect(ZONE_ORDER.indexOf("comm")).toBeGreaterThan(ZONE_ORDER.indexOf("radio"));
    expect(ZONE_ORDER.indexOf("docs")).toBeLessThan(ZONE_ORDER.indexOf("orion"));
    expect(DEFERRED_ZONES).toEqual(["lab", "terraformer"]);
    expect(ZONE_ORDER.indexOf("shop")).toBe(ZONE_ORDER.indexOf("settings") - 1);
    for (const z of DEFERRED_ZONES) {
      expect(ZONE_ORDER).not.toContain(z);
    }
  });

  it("Ctrl+1…9 на своих местах; Ctrl+0 — «Лаборатория» в игре; settings остаётся Ctrl+9", () => {
    expect(zoneFromDigit("1")).toBe("bridge");
    expect(zoneFromDigit("2")).toBe("languages");
    expect(zoneFromDigit("3")).toBe("speedread");
    expect(zoneFromDigit("4")).toBe("lounge");
    expect(zoneFromDigit("5")).toBe("radio");
    expect(zoneFromDigit("6")).toBe("comm");
    expect(zoneFromDigit("7")).toBe("docs");
    expect(zoneFromDigit("8")).toBe("orion");
    expect(zoneFromDigit("9")).toBe("settings");
    expect(zoneFromDigit("0")).toBe("lab");
    expect(zoneFromDigit("a")).toBeUndefined();
  });

  it("EN_PAGES совпадает с активными подстраницами English", () => {
    expect([...EN_PAGES]).toEqual([
      "overview",
      "lessons",
      "path",
      "drills",
      "sets",
      "practice",
      "review",
      "warehouse",
      "book",
      "phrasal-verbs",
      "word-formation",
      "grammar",
      "lists",
      "log",
      "settings",
    ]);
  });
});
