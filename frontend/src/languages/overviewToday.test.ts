import { describe, it, expect, vi } from "vitest";
import { todayRing, ringColorVar, streakText, quickMissionLabel } from "./overviewToday";
import type { LanguageProgress, LanguageOverviewCourse } from "./types";

function makeProgress(overrides: Partial<LanguageProgress> = {}): LanguageProgress {
  const base: LanguageProgress = {
    xp: { total: 1000, by_day: {} },
    cards: {},
    words: {},
    settings: {
      daily_goal: 30,
      new_per_day: 10,
      reviews_per_day: 50,
      session_len: 15,
      rate: 1,
      speech_strictness: "normal",
      gloss_lang: "ru",
      autoplay: false,
      asr: false,
      self_assess: false,
      reverse: false,
      show_tr: true,
      xp_to_rank: false,
    },
    data: { xp: { total: 1000, by_day: {} }, best_streak: 5 },
    ...overrides,
  };
  return base;
}

describe("todayRing", () => {
  it("uses progress.today from backend when present", () => {
    const progress = makeProgress({
      today: { date: "2026-12-03", xp: 25, goal: 30 },
    });
    const result = todayRing(progress);
    expect(result.xp).toBe(25);
    expect(result.goal).toBe(30);
    expect(result.pct).toBeCloseTo(83.33, 1);
    expect(result.sub).toBe("25 / 30 XP");
  });

  it("falls back to by_day and daily_goal when today is absent", () => {
    const todayStr = new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().split("T")[0];
    const progress = makeProgress({
      xp: { total: 1000, by_day: { [todayStr]: 12 } },
      settings: { ...makeProgress().settings, daily_goal: 30 },
    });
    const result = todayRing(progress);
    expect(result.xp).toBe(12);
    expect(result.goal).toBe(30);
    expect(result.pct).toBe(40);
    expect(result.sub).toBe("12 / 30 XP");
  });

  it("defaults goal to 30 when daily_goal is 0", () => {
    const todayStr = new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().split("T")[0];
    const progress = makeProgress({
      xp: { total: 1000, by_day: { [todayStr]: 15 } },
      settings: { ...makeProgress().settings, daily_goal: 0 },
    });
    const result = todayRing(progress);
    expect(result.goal).toBe(30);
    expect(result.xp).toBe(15);
    expect(result.pct).toBe(50);
  });

  it("caps pct at 100", () => {
    const progress = makeProgress({
      today: { date: "2026-12-03", xp: 50, goal: 30 },
    });
    const result = todayRing(progress);
    expect(result.pct).toBe(100);
  });

  it("sub matches format '12 / 30 XP'", () => {
    const todayStr = new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().split("T")[0];
    const progress = makeProgress({
      xp: { total: 1000, by_day: { [todayStr]: 12 } },
      settings: { ...makeProgress().settings, daily_goal: 30 },
    });
    const result = todayRing(progress);
    expect(result.sub).toBe("12 / 30 XP");
  });
});

describe("ringColorVar", () => {
  it("returns var(--st-error) below 90", () => {
    expect(ringColorVar(89.9)).toBe("var(--st-error)");
    expect(ringColorVar(0)).toBe("var(--st-error)");
  });

  it("returns var(--st-accent) at 90 and up to 95.9", () => {
    expect(ringColorVar(90)).toBe("var(--st-accent)");
    expect(ringColorVar(95.9)).toBe("var(--st-accent)");
  });

  it("returns var(--st-ok) at 96 and above", () => {
    expect(ringColorVar(96)).toBe("var(--st-ok)");
    expect(ringColorVar(100)).toBe("var(--st-ok)");
  });
});

describe("streakText", () => {
  it("returns em dash for null", () => {
    expect(streakText(null)).toBe("—");
  });

  it("formats streak / best_streak when best_streak >= streak", () => {
    const course: LanguageOverviewCourse = {
      due: 5,
      new_available: 10,
      streak: 3,
      best_streak: 7,
      session_len: 10,
    };
    expect(streakText(course)).toBe("3 / 7");
  });

  it("formats streak / streak when streak > best_streak", () => {
    const course: LanguageOverviewCourse = {
      due: 5,
      new_available: 10,
      streak: 10,
      best_streak: 7,
      session_len: 10,
    };
    expect(streakText(course)).toBe("10 / 10");
  });
});

describe("quickMissionLabel", () => {
  it("replaces {0} with provided sessionLen", () => {
    expect(quickMissionLabel("БЫСТРАЯ МИССИЯ · {0}", 15)).toBe("БЫСТРАЯ МИССИЯ · 15");
  });

  it("defaults to 10 when sessionLen is null or undefined", () => {
    expect(quickMissionLabel("БЫСТРАЯ МИССИЯ · {0}", null)).toBe("БЫСТРАЯ МИССИЯ · 10");
    expect(quickMissionLabel("БЫСТРАЯ МИССИЯ · {0}", undefined)).toBe("БЫСТРАЯ МИССИЯ · 10");
  });
});