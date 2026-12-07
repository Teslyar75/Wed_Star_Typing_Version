import { beforeEach, describe, expect, it } from "vitest";
import { EscDouble, sharedEsc, useZenith } from "./zenith";

beforeEach(() => {
  sharedEsc.reset();
  useZenith.setState({ zenith: false, xpWorkOpen: false, escHint: "" });
});

describe("EscDouble & общий зенит (zenith)", () => {
  it("двойной Esc срабатывает в пределах 600 мс и не срабатывает после окна", () => {
    const esc = new EscDouble(600);
    expect(esc.tap(1000)).toBe(false);
    expect(esc.pending(1200)).toBe(true);
    expect(esc.tap(1400)).toBe(true);
    expect(esc.pending(1450)).toBe(false);

    expect(esc.tap(2000)).toBe(false);
    expect(esc.tap(2800)).toBe(false); // прошло 800 мс > 600 мс
    expect(esc.tap(3100)).toBe(true);
  });

  it("в зените: первый Esc взводит подсказку, второй выходит из зенита", () => {
    useZenith.getState().enterZenith();
    expect(useZenith.getState().zenith).toBe(true);

    expect(useZenith.getState().tapEscape(false, 1000)).toBe("armed");
    expect(useZenith.getState().zenith).toBe(true);
    expect(useZenith.getState().escHint).toContain("Esc");

    expect(useZenith.getState().tapEscape(false, 1300)).toBe("closed_zenith");
    expect(useZenith.getState().zenith).toBe(false);
    expect(useZenith.getState().escHint).toBe("");
  });

  it("в Опытном пилоте: двойной Esc сворачивает рабочее окно в космос", () => {
    useZenith.getState().openXpWork();
    expect(useZenith.getState().xpWorkOpen).toBe(true);

    expect(useZenith.getState().tapEscape(true, 1000)).toBe("armed");
    expect(useZenith.getState().xpWorkOpen).toBe(true);

    expect(useZenith.getState().tapEscape(true, 1250)).toBe("closed_work");
    expect(useZenith.getState().xpWorkOpen).toBe(false);
  });
});
