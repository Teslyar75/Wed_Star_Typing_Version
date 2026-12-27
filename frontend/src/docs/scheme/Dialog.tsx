/** Небольшое окно поверх страницы: Esc — закрыть, фокус не уходит наружу и возвращается на место. */
import { type ReactNode, useEffect, useRef } from "react";
import { createPortal } from "react-dom";

export function Dialog({ title, children, onClose, wide }: { title: string; children: ReactNode; onClose: () => void; wide?: boolean }) {
  const box = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    const el = box.current!;
    (el.querySelector<HTMLElement>("[data-first]") ?? el.querySelector<HTMLElement>("input,textarea,button") ?? el).focus();
    return () => before?.focus?.();
  }, []);
  return createPortal(
    <div className="sch-shade" onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <div ref={box} className={"sch-dialog" + (wide ? " wide" : "")} role="dialog" aria-modal="true" aria-label={title} tabIndex={-1} data-testid="sch-dialog"
        onKeyDown={(e) => {
          e.stopPropagation();
          if (e.key === "Escape") {
            e.preventDefault();
            onClose();
          } else if (e.key === "Tab") {
            const all = [...box.current!.querySelectorAll<HTMLElement>("input,textarea,select,button:not(:disabled)")];
            const edge = e.shiftKey ? all[0] : all[all.length - 1];
            if (document.activeElement === edge) {
              e.preventDefault();
              (e.shiftKey ? all[all.length - 1] : all[0])?.focus();
            }
          }
        }}>
        <h3>{title}</h3>
        {children}
      </div>
    </div>,
    document.body,
  );
}
