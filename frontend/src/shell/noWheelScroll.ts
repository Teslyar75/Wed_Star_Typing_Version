/**
 * Глобально гасим wheel / trackpad scroll — кабина не должна ездить колёсиком.
 * Исключения: выпадающие списки, полоса вкладок, окна с собственной прокруткой.
 */

import { slideNavStrip } from "./navStrip";

const OPT: AddEventListenerOptions = { capture: true, passive: false };

/** Селекторы зон, где колёсико/тач должны работать. */
const WHEEL_OK =
  [
    ".hud-select-menu",
    // Документы: доска схемы сама масштабирует и сдвигает, у списков и полей своя прокрутка.
    ".sch", ".sch *", ".sch-menu", ".sch-menu *", ".sch-dialog", ".sch-dialog *", ".docs-pics", ".docs-pics *",
    ".hud-select.open",
    ".top-bar-scroll",
    ".top-bar-scroll *",
    ".zone-settings",
    ".zone-settings *",
    ".settings-hub",
    ".settings-hub *",
    ".settings-cabin",
    ".settings-cabin *",
    ".sr-book-reader",
    ".sr-book-reader *",
    ".sr-book-stage",
    ".sr-book-stage *",
    ".lib-shelf",
    ".lib-shelf *",
    ".lib-passport",
    ".lib-passport *",
    ".flog",
    ".flog *",
    ".en-lists",
    ".en-lists *",
    // Грамматика (все пять языков): колонки урока и списка уроков прокручиваются.
    ".en-grammar",
    ".en-grammar *",
    ".gram-sidebar",
    ".gram-sidebar *",
    ".gram-work",
    ".gram-work *",
    // Грамматика иностранных языков (DE/FR/ES/IT): такие же колонки, как у английской.
    ".lang-grammar",
    ".lang-grammar *",
    ".lang-grammar-levels",
    ".lang-grammar-levels *",
    ".lang-lesson-content",
    ".lang-lesson-content *",
    ".lang-selfcheck-exercise",
    ".lang-selfcheck-exercise *",
    // Языковой отсек: контент длинный, прокрутка разрешена только здесь.
    ".languages",
    ".languages *",
    ".lang-overview-grid",
    ".lang-overview-grid *",
    ".lang-words-list",
    ".lang-words-list *",
    ".help-modal-body",
    ".help-modal-body *",
    ".cmd-palette",
    ".cmd-palette *",
    ".lounge.lounge-lobby",
    ".lounge.lounge-lobby *",
    ".stage.is-fs",
    ".stage.is-fs *",
    ".stage:fullscreen",
    ".stage:fullscreen *",
  ].join(", ");

const TOUCH_OK =
  "canvas, input, textarea, select, [contenteditable='true'], " + WHEEL_OK;

/** Можно ли прокручивать этот элемент: есть ползунок и контент больше окна. */
function canScroll(el: Element, deltaY: number): boolean {
  if (!(el instanceof HTMLElement)) return false;
  const style = getComputedStyle(el);
  const scrollable = /(auto|scroll|overlay)/.test(style.overflowY);
  if (!scrollable) return false;
  if (el.scrollHeight <= el.clientHeight + 1) return false;
  // Уже упёрлись в край — даём событию уйти выше (прокрутится родитель).
  if (deltaY < 0 && el.scrollTop <= 0) return false;
  if (deltaY > 0 && el.scrollTop + el.clientHeight >= el.scrollHeight - 1) return false;
  return true;
}

/** Есть ли выше по дереву (или на самом элементе) что прокрутить колёсиком. */
function scrollableAncestor(target: EventTarget | null, deltaY: number): Element | null {
  let el = target instanceof Element ? target : null;
  while (el && el !== document.documentElement) {
    if (canScroll(el, deltaY)) return el;
    el = el.parentElement;
  }
  return null;
}

function blockWheel(e: WheelEvent) {
  const t = e.target;
  if (t instanceof Element && slideNavStrip(t, e)) {
    e.preventDefault();
    e.stopPropagation();
    return;
  }
  // Правило одно: колесо крутит там, где есть ползунок. Исключения по зонам
  // больше не нужны — они и ломали прокрутку в воркспейсах вроде грамматики.
  if (t instanceof Element && (t.closest(WHEEL_OK) || scrollableAncestor(t, e.deltaY))) return;
  e.preventDefault();
  e.stopPropagation();
}

function blockTouchMove(e: TouchEvent) {
  const t = e.target;
  if (!(t instanceof Element)) {
    e.preventDefault();
    return;
  }
  // То же правило, что у колеса: палец крутит там, где есть что прокручивать.
  if (t.closest(TOUCH_OK) || scrollableAncestor(t, 1) || scrollableAncestor(t, -1)) return;
  e.preventDefault();
}

export function installNoWheelScroll(): () => void {
  window.addEventListener("wheel", blockWheel, OPT);
  document.addEventListener("wheel", blockWheel, OPT);
  document.addEventListener("touchmove", blockTouchMove, OPT);
  return () => {
    window.removeEventListener("wheel", blockWheel, OPT);
    document.removeEventListener("wheel", blockWheel, OPT);
    document.removeEventListener("touchmove", blockTouchMove, OPT);
  };
}
