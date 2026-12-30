/**
 * Меню отсеков, которое не помещается на экран: колесо мыши над ним крутит его вдоль длинной стороны
 * (десктоп — HScrollStrip и VScrollStrip в stamina/hud.py).
 */
const STRIPS = ".head-mid, nav.nav-top, nav.nav-bottom, nav.nav-left, .top-bar-scroll";
const tall = (el: Element) => el.matches(".nav-left");
const room = (el: Element) => (tall(el) ? el.scrollHeight - el.clientHeight : el.scrollWidth - el.clientWidth);
const LINE = 40;

/** Прокрутить меню под указателем. false — указатель не над меню или оно помещается целиком. */
export function slideNavStrip(target: Element, e: Pick<WheelEvent, "deltaX" | "deltaY" | "deltaMode" | "ctrlKey">): boolean {
  if (e.ctrlKey) return false;                       // Ctrl+колесо — масштаб страницы
  let el = target.closest(STRIPS);
  while (el && room(el) <= 1) el = el.parentElement?.closest(STRIPS) ?? null;
  if (el) {
    const by = (e.deltaY || e.deltaX) * (e.deltaMode === 1 ? LINE : 1);
    el.scrollBy({ [tall(el) ? "top" : "left"]: by, behavior: "instant" });
    mark(el);
    return true;
  }
  return false;
}

/** data-more — с какой стороны есть продолжение: край там тает (classicHeader.css). */
function mark(el: Element): void {
  const at = Math.abs(tall(el) ? el.scrollTop : el.scrollLeft);
  const more = [at > 1 ? "start" : "", at < room(el) - 1 ? "end" : ""].filter(Boolean);
  const value = room(el) <= 1 ? "" : more.length === 2 ? "both" : more[0] ?? "";
  if (value) el.setAttribute("data-more", value);
  else el.removeAttribute("data-more");
}

let shown = "";
/** После каждой отрисовки: сменился отсек или вид меню — показать вкладку открытого отсека. */
export function watchNavStrips(): () => void {
  const update = () => document.querySelectorAll(STRIPS).forEach(mark);
  const on = document.querySelector<HTMLElement>('.nav-tab[aria-selected="true"]');
  const now = `${on?.dataset.zone}|${on?.parentElement?.className}`;
  if (on && now !== shown) {
    shown = now;
    on.scrollIntoView?.({ block: "nearest", inline: "nearest", behavior: "instant" });
  }
  update();
  window.addEventListener("resize", update);
  document.addEventListener("scroll", update, true);
  return () => {
    window.removeEventListener("resize", update);
    document.removeEventListener("scroll", update, true);
  };
}
