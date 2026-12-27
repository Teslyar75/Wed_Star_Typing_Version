/**
 * Клавиши окна личной переписки не должны попадать в отсек под ним: тренажёр печати, игры и курсы
 * слушают window. Модуль подключается раньше экранов, поэтому его обработчик стоит первым: событие
 * дальше не идёт, буква всё равно печатается, а Enter и Esc передаются окну отдельным событием.
 */
export const MINI_KEY = "st-mini-key";
export const MINI_CLASS = "mini-chat";

function guard(e: KeyboardEvent) {
  const el = e.target instanceof Element ? e.target : null;
  if (!el?.closest(`.${MINI_CLASS}`)) return;
  e.stopImmediatePropagation();
  if (e.type !== "keydown") return;
  window.dispatchEvent(new Event("st-activity")); // пилот за клавиатурой: слайдшоу простоя не нужно
  if (e.isComposing || (e.key !== "Enter" && e.key !== "Escape")) return;
  const done = !el.dispatchEvent(
    new CustomEvent(MINI_KEY, { bubbles: true, cancelable: true, detail: { key: e.key, shift: e.shiftKey } }),
  );
  if (done) e.preventDefault();
}

for (const type of ["keydown", "keyup", "keypress"] as const) window.addEventListener(type, guard, true);
