import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it } from "vitest";
import ZenThemes, { type Look } from "./ZenThemes";
import { contrast, normalizeColors, paint, SERIKA, themeOf, weak } from "./zenColors";
import { loadBook, tr } from "./zenOptions";

it("считает цвета как десктоп: темы читаются, без своих цветов всё прежнее", async () => {
  const b = await loadBook();
  expect(paint(SERIKA, {})).toBe(SERIKA);
  expect(normalizeColors({ bg: "red", x: "#000000", text: "#ABCDEF" })).toEqual({ text: "#abcdef" });
  expect(b.colors.themes.length).toBe(10);
  for (const [name, bg, text, main] of b.colors.themes) {
    const p = paint(SERIKA, { bg, text, main });
    expect(contrast(p.text, p.bg)).toBeGreaterThan(7);
    expect(Math.min(contrast(p.main, p.bg), contrast(p.err, p.bg))).toBeGreaterThan(2.5);
    expect([themeOf(b.colors, { bg, text, main }), weak(p)]).toEqual([name, ""]);
    for (const l of ["en", "de", "fr", "es", "it"]) expect(tr(b, name, l)).not.toMatch(/[а-я]/i);
  }
  // те же числа, что stamina/zen_colors.paint
  expect(paint(SERIKA, { bg: "#d03a3a" })).toMatchObject({"sub": "#d07974", "subalt": "#d04645", "err": "#331215", "errx": "#7a2426"});
  expect(weak(paint(SERIKA, { main: "#323437" }))).toBe("main");
});

it("тема меняет всё сразу, образец и сброс — один цвет", async () => {
  const b = await loadBook();
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  const box = document.body.appendChild(document.createElement("div"));
  const root = createRoot(box);
  let look: Look = { palette: "serika", colors: {} };
  const draw = () => act(() => root.render(
    <ZenThemes book={b.colors} T={(s) => s} look={look} now={paint(SERIKA, look.colors)} onLook={(l) => { look = l; }} />));
  const click = (q: string) => { act(() => (box.querySelector(q) as HTMLElement).click()); draw(); };
  draw();
  click('[data-theme="Бумага"]');
  expect(look.colors).toEqual({ bg: "#f4f1e8", text: "#2c2e31", main: "#c23b2e" });
  expect(box.querySelector('[data-theme="Бумага"]')!.getAttribute("aria-pressed")).toBe("true");
  click('[data-color="text:#ffffff"]');
  expect(box.querySelector(".zen-weak")).toBeTruthy();
  click('[data-reset="text"]');
  expect(look.colors).toEqual({ bg: "#f4f1e8", main: "#c23b2e" });
  click('[data-theme="skin"]');
  expect(look).toEqual({ palette: "skin", colors: {} });
  act(() => root.unmount());
  box.remove();
});
