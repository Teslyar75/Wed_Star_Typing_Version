import { existsSync } from "node:fs";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it } from "vitest";
import APPS from "../mobileModule/phoneApps.json";
import { MODULES, usePhone } from "../mobileModule/mobileModuleStore";
import { slideNavStrip, watchNavStrips } from "../shell/navStrip";
import { leaves } from "../shell/navTree";
import { openPlace } from "../shell/place";
import { CATALOG, iconOf, shotsOf } from "./catalog";
import ShopPanel from "./ShopPanel";
import texts from "./texts.json";

const LANGS = ["ru", "uk", "en", "de", "es", "fr", "it"];
let root: Root | null = null;
let host: HTMLElement;
function show() {
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
  act(() => root!.render(<ShopPanel />));
}
afterEach(() => {
  act(() => root?.unmount());
  root = null;
  document.body.innerHTML = "";
  localStorage.removeItem("st_lang");
});

describe("«Магазин»", () => {
  it("каталог полон: переводы, значки и снимки на месте", () => {
    expect(CATALOG.apps.map((a) => a.id).sort()).toEqual(Object.keys(APPS).sort());
    for (const lang of LANGS) {
      expect(Object.keys(texts[lang as "ru"])).toEqual(Object.keys(texts.ru));
      localStorage.setItem("st_lang", lang);
      for (const a of CATALOG.apps) {
        for (const text of [a.title, a.tagline, a.about, ...a.features]) expect(text[lang], a.id).toBeTruthy();
        for (const src of [iconOf(a), ...shotsOf(a)]) expect(existsSync(`public${src}`), src).toBe(true);
      }
    }
  });

  it("карточка открывает страницу с QR-кодом, Esc возвращает на витрину", () => {
    show();
    expect(host.querySelectorAll("[data-shop-app]")).toHaveLength(5);
    const card = host.querySelector('[data-shop-app="reader"]')!;
    act(() => card.querySelectorAll("button")[1]!.click());
    expect(usePhone.getState().app).toBe("reader");
    act(() => usePhone.getState().show(null));
    act(() => card.querySelectorAll("button")[0]!.click());
    expect(host.querySelector(".phone-qr")!.getAttribute("aria-label")).toContain("app=reader");
    act(() => host.querySelector<HTMLButtonElement>(".shop-get button")!.click());
    expect(MODULES.reader.store.getState().open).toBe(true);
    act(() => { window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", cancelable: true })); });
    expect(host.querySelectorAll("[data-shop-app]")).toHaveLength(5);
  });

  it("лента «Опытного пилота» ведёт к приложению", () => {
    expect(leaves("shop").map((n) => n.id)).toEqual(["shop:all", ...CATALOG.apps.map((a) => `shop:${a.id}`)]);
    show();
    act(() => openPlace("shop", ["radio"]));
    expect(host.querySelector('[data-shop-page="radio"]')).not.toBeNull();
  });
});

describe("длинное меню отсеков", () => {
  const strip = (cls: string, sizes: Record<string, number>) => {
    const nav = document.body.appendChild(document.createElement("nav"));
    nav.className = cls;
    const tab = nav.appendChild(document.createElement("button"));
    for (const [k, v] of Object.entries(sizes)) Object.defineProperty(nav, k, { value: v, configurable: true });
    nav.scrollBy = ((o: ScrollToOptions) => {
      nav.scrollLeft += o.left ?? 0;
      nav.scrollTop += o.top ?? 0;
    }) as typeof nav.scrollBy;
    return { nav, tab };
  };
  const wheel = { deltaX: 0, deltaY: 120, deltaMode: 0, ctrlKey: false };

  it("колесо крутит его вдоль и показывает, где продолжение", () => {
    const { nav, tab } = strip("top-nav nav-top", { scrollWidth: 900, clientWidth: 400, scrollHeight: 30, clientHeight: 30 });
    const stop = watchNavStrips();
    expect(nav.dataset.more).toBe("end");
    expect(slideNavStrip(tab, wheel)).toBe(true);
    expect(nav.scrollLeft).toBe(120);
    expect(nav.dataset.more).toBe("both");
    expect(slideNavStrip(tab, { ...wheel, ctrlKey: true })).toBe(false);
    stop();
  });

  it("столбец крутится вниз, а меню целиком на виду колесо не трогает", () => {
    const left = strip("top-nav nav-left", { scrollWidth: 40, clientWidth: 40, scrollHeight: 600, clientHeight: 300 });
    expect(slideNavStrip(left.tab, wheel)).toBe(true);
    expect(left.nav.scrollTop).toBe(120);
    const fits = strip("top-nav nav-top", { scrollWidth: 400, clientWidth: 400, scrollHeight: 30, clientHeight: 30 });
    expect(slideNavStrip(fits.tab, wheel)).toBe(false);
  });
});
