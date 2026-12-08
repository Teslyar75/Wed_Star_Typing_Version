import type { LanguageProgress, LanguageOverviewCourse } from "./types";

function localDateStr(): string {
  const d = new Date();
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const dd = String(d.getDate()).padStart(2, "0");
  return `${yyyy}-${mm}-${dd}`;
}

export function todayRing(progress: LanguageProgress): {
  xp: number;
  goal: number;
  pct: number;
  sub: string;
} {
  if (progress.today) {
    const { xp, goal } = progress.today;
    const pct = Math.min(100, (100 * xp) / goal);
    return { xp, goal, pct, sub: `${xp} / ${goal} XP` };
  }

  const goal = progress.settings.daily_goal || 30;
  const todayKey = localDateStr();
  const xp = progress.xp.by_day[todayKey] ?? 0;
  const pct = Math.min(100, (100 * xp) / goal);
  return { xp, goal, pct, sub: `${xp} / ${goal} XP` };
}

export function ringColorVar(pct: number): string {
  if (pct >= 96) return "var(--st-ok)";
  if (pct >= 90) return "var(--st-accent)";
  return "var(--st-error)";
}

export function streakText(c: LanguageOverviewCourse | null): string {
  if (!c) return "—";
  return `${c.streak} / ${Math.max(c.streak, c.best_streak)}`;
}

export function quickMissionLabel(template: string, sessionLen: number | null | undefined): string {
  return template.replace("{0}", String(sessionLen ?? 10));
}