/** «◧ ПАНЕЛЬ»: убрать боковую панель, чтобы основная заняла всю ширину. Выбор помнится у каждого экрана свой. */
import { useState } from "react";
import { t } from "../i18n";

const key = (screen: string) => `st_side_${screen}`;

export function useSide(screen: "bridge" | "docs"): [boolean, () => void] {
  const [on, setOn] = useState(() => localStorage.getItem(key(screen)) !== "0");
  return [on, () => setOn((v) => {
    localStorage.setItem(key(screen), v ? "0" : "1");
    return !v;
  })];
}

export default function SideToggle({ on, onToggle, className = "hud-btn" }: { on: boolean; onToggle: () => void; className?: string }) {
  return (
    <button type="button" className={`${className}${on ? " on" : ""}`} data-testid="side-toggle" aria-pressed={on}
      title={t("Показать или спрятать боковую панель")} onMouseDown={(e) => e.preventDefault()} onClick={onToggle}>
      {t("◧ ПАНЕЛЬ")}
    </button>
  );
}
