/** Кнопка с выпадающим списком: мышь, стрелки, Esc. Список в document.body — скины отменяют position: fixed внутри страницы. */
import { type ReactNode, useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

export type MenuItem = { label: ReactNode; run?: () => void; off?: boolean; on?: boolean; head?: boolean; line?: boolean; id?: string };

export function MenuList({ items, at, onClose }: { items: MenuItem[]; at: { x: number; y: number }; onClose: (back: boolean) => void }) {
  const box = useRef<HTMLDivElement | null>(null);
  const [pos, setPos] = useState(at);
  useLayoutEffect(() => {
    const r = box.current?.getBoundingClientRect();
    if (r) setPos({ x: Math.max(4, Math.min(at.x, window.innerWidth - r.width - 4)), y: Math.max(4, Math.min(at.y, window.innerHeight - r.height - 4)) });
    box.current?.querySelector<HTMLElement>("button:not(:disabled)")?.focus();
  }, [at]);
  useEffect(() => {
    const away = (e: PointerEvent) => {
      if (!box.current?.contains(e.target as Node)) onClose(false);
    };
    window.addEventListener("pointerdown", away, true);
    return () => window.removeEventListener("pointerdown", away, true);
  }, [onClose]);
  const onKey = (e: React.KeyboardEvent) => {
    e.stopPropagation();
    if (e.key === "Escape" || e.key === "Tab") {
      e.preventDefault();
      onClose(true);
      return;
    }
    const all = [...(box.current?.querySelectorAll<HTMLElement>("button:not(:disabled)") ?? [])];
    const i = all.indexOf(document.activeElement as HTMLElement);
    const to = { ArrowDown: i + 1, ArrowUp: i - 1, Home: 0, End: all.length - 1 }[e.key];
    if (to !== undefined) {
      e.preventDefault();
      all[(to + all.length) % all.length]?.focus();
    }
  };
  return createPortal(
    <div ref={box} className="sch-menu" role="menu" style={{ left: pos.x, top: pos.y }} onKeyDown={onKey} data-testid="sch-menu">
      {items.map((it, i) =>
        it.line ? (
          <hr key={i} />
        ) : it.head ? (
          <div key={i} className="sch-menu-head">
            {it.label}
          </div>
        ) : (
          <button key={i} type="button" role="menuitem" disabled={it.off} className={it.on ? "on" : ""} data-testid={it.id}
            onClick={() => {
              onClose(true);
              it.run?.();
            }}>
            {it.label}
          </button>
        ),
      )}
    </div>,
    document.body,
  );
}

export function MenuButton({ label, items, id, className = "btn ghost", title, disabled }: {
  label: ReactNode; items: () => MenuItem[]; id?: string; className?: string; title?: string; disabled?: boolean;
}) {
  const ref = useRef<HTMLButtonElement | null>(null);
  const [at, setAt] = useState<{ x: number; y: number } | null>(null);
  return (
    <>
      <button ref={ref} type="button" className={className} data-testid={id} title={title} disabled={disabled} aria-haspopup="menu" aria-expanded={at !== null}
        onClick={() => {
          const r = ref.current!.getBoundingClientRect();
          setAt(at ? null : { x: r.left, y: r.bottom + 2 });
        }}>
        {label}
      </button>
      {at ? (
        <MenuList items={items()} at={at} onClose={(back) => {
          setAt(null);
          if (back) ref.current?.focus();
        }} />
      ) : null}
    </>
  );
}
