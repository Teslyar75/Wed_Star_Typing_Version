import { useEffect, type RefObject } from "react";
import { isTextEditTarget } from "../shell/keyboardNav";

/**
 * Держит курсор в невидимом поле набора, пока режим активен.
 *
 * Расширения вроде Vimium забирают буквы себе, если на странице не выбрано поле ввода: «o» открывает
 * строку поиска, «g» ждёт вторую клавишу, «j» прокручивает. Щелчок мышью или Esc уводили курсор из поля,
 * и набор обрывался. Полю нужен aria-controls: по нему Vimium C отдаёт Esc странице.
 *
 * Не мешаем: другим полям, открытым окнам, выделению текста и обходу кнопок с клавиатуры (Tab).
 */
export function useKeepFocus(ref: RefObject<HTMLInputElement | null>, active: boolean): void {
  useEffect(() => {
    if (!active) return;
    let timer = 0;
    let pressed: Element | null = null;
    const back = (fromClick: boolean) => {
      const el = ref.current;
      const now = document.activeElement;
      if (!el || now === el || isTextEditTarget(now) || now instanceof HTMLSelectElement) return;
      const modal = document.querySelector('[role="dialog"][aria-modal="true"]');
      if ((modal && !modal.contains(el)) || pressed?.closest('[role="dialog"]')) return;
      if (window.getSelection()?.isCollapsed === false) return;
      const free = !now || now === document.body;
      const clicked = fromClick && now instanceof HTMLButtonElement && !now.matches('[aria-expanded="true"]');
      if (free || clicked) el.focus({ preventScroll: true });
    };
    const later = (fromClick: boolean) => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => back(fromClick), 0);
    };
    const onDown = (e: PointerEvent) => { pressed = e.target instanceof Element ? e.target : null; };
    const onClick = (e: MouseEvent) => later(e.detail > 0); // detail 0 — «щелчок» клавишей
    const onOut = () => later(false);
    later(true);
    document.addEventListener("pointerdown", onDown, true);
    document.addEventListener("click", onClick);
    document.addEventListener("focusout", onOut);
    window.addEventListener("focus", onOut);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("pointerdown", onDown, true);
      document.removeEventListener("click", onClick);
      document.removeEventListener("focusout", onOut);
      window.removeEventListener("focus", onOut);
    };
  }, [ref, active]);
}
