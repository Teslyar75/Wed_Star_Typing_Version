import { describe, expect, it } from "vitest";
import { IDLE_DICTS } from "./idleI18n";
import { fitSide, mixDeck, needsWhole } from "./slidesApi";

describe("свои фотографии", () => {
  it("смесь — через одну, свои по порядку", () => {
    expect(mixDeck([1, 2], [7, 8, 9], "mix")).toEqual([1, 7, 2, 8, 1, 9]);
    expect(mixDeck([1, 2], [7], "mine")).toEqual([1, 2]);
    expect(mixDeck([1, 2], [7], "skin")).toEqual([7]);
    expect(mixDeck([], [7], "mine")).toEqual([7]);
  });
  it("копия не больше предела и без увеличения", () => {
    expect(fitSide(4000, 3000, 2560)).toEqual({ w: 2560, h: 1920 });
    expect(fitSide(800, 600, 2560)).toEqual({ w: 800, h: 600 });
  });
  it("портрет показываем целиком, обычный кадр — на весь экран", () => {
    expect(needsWhole(600, 1200, 1600, 900)).toBe(true);
    expect(needsWhole(4000, 3000, 1366, 768)).toBe(false);
    expect(needsWhole(1500, 1000, 1600, 900)).toBe(false);
  });
  it("все строки есть на семи языках", () => {
    const keys = Object.keys(IDLE_DICTS.ru!).sort();
    for (const l of ["uk", "en", "de", "es", "fr", "it"]) expect(Object.keys(IDLE_DICTS[l]!).sort()).toEqual(keys);
  });
});
