// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { calmBackground, startPacer } from "./pacer";

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal("matchMedia", () => ({ matches: false }));
  vi.stubGlobal("requestAnimationFrame", (f: () => void) => setTimeout(f, 8));
  vi.stubGlobal("cancelAnimationFrame", (id: number) => clearTimeout(id));
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

it("рисует с частотой профиля и замирает, пока идёт игра", () => {
  const paint = vi.fn();
  const stop = startPacer(1 / 8, () => undefined, paint);
  vi.advanceTimersByTime(1000);
  expect(paint.mock.calls.length).toBeGreaterThanOrEqual(8);
  expect(paint.mock.calls.length).toBeLessThanOrEqual(9);
  const free = calmBackground();
  paint.mockClear();
  vi.advanceTimersByTime(1000);
  expect(paint).not.toHaveBeenCalled();
  free();
  free();
  vi.advanceTimersByTime(1000);
  expect(paint.mock.calls.length).toBeGreaterThanOrEqual(8);
  stop();
});
