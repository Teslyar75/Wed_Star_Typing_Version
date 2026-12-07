/** Колёсико мыши прокручивает грамматику: глобальный блок не должен её гасить. */
import { describe, expect, it } from "vitest";
import { installNoWheelScroll } from "./noWheelScroll";

function wheelOn(el: Element | null): boolean {
  const target = el ?? document.body;
  const ev = new WheelEvent("wheel", { bubbles: true, cancelable: true, deltaY: 100 });
  target.dispatchEvent(ev);
  // true = колесо разрешено (не отменено), false = заблокировано
  return !ev.defaultPrevented;
}

describe("колесо мыши в грамматике", () => {
  it("грамматика и её колонки прокручиваются", () => {
    const dispose = installNoWheelScroll();
    try {
      const page = document.createElement("div");
      page.className = "en-grammar";
      const work = document.createElement("section");
      work.className = "gram-work";
      const inner = document.createElement("p");
      work.append(inner);
      const side = document.createElement("aside");
      side.className = "gram-sidebar";
      page.append(work, side);
      document.body.append(page);

      expect(wheelOn(page), "страница грамматики").toBe(true);
      expect(wheelOn(inner), "внутри колонки урока").toBe(true);
      expect(wheelOn(side), "список уроков").toBe(true);

      page.remove();
    } finally {
      dispose();
    }
  });

  it("языковой отсек прокручивается", () => {
    const dispose = installNoWheelScroll();
    try {
      const zone = document.createElement("div");
      zone.className = "languages";
      const grid = document.createElement("div");
      grid.className = "lang-overview-grid";
      zone.append(grid);
      document.body.append(zone);
      expect(wheelOn(grid)).toBe(true);
      zone.remove();
    } finally {
      dispose();
    }
  });

  it("остальная кабина по-прежнему не ездит колёсиком", () => {
    const dispose = installNoWheelScroll();
    try {
      const other = document.createElement("div");
      other.className = "bridge-actions";
      document.body.append(other);
      expect(wheelOn(other)).toBe(false);
      other.remove();
    } finally {
      dispose();
    }
  });
});
