/**
 * Плавающее окно мобильного модуля: языки (MyLingoStar), радио или проигрыватель в iframe.
 * Как плашка радио: position:fixed через портал в body, перетаскивание за шапку,
 * позиция и размер хранятся в localStorage. Дополнительно — растягивание по ширине
 * и высоте за края и углы. Окно немодальное: никакой подложки, клики вне окна
 * достаются основному приложению.
 */
import { useCallback, useEffect, useRef, useState, type PointerEvent as RPE } from "react";
import { createPortal } from "react-dom";
import { t } from "../i18n";
import { useMediaBridge } from "./useMediaBridge";
import { useModuleBridge } from "./useModuleBridge";
import { HEADER_H, MIN_H, MIN_W, MODULES, usePhone, type Geom, type ModuleId } from "./mobileModuleStore";
import "./mobileModule.css";

type Dir = "n" | "s" | "e" | "w" | "ne" | "nw" | "se" | "sw";
const DIRS: Dir[] = ["n", "s", "e", "w", "ne", "nw", "se", "sw"];

type DragState =
  | { kind: "move"; sx: number; sy: number; g0: Geom }
  | { kind: "resize"; dir: Dir; sx: number; sy: number; g0: Geom };

export function applyResize(g0: Geom, dir: Dir, dx: number, dy: number): Geom {
  let { x, y, w, h } = g0;
  if (dir.includes("e")) w = g0.w + dx;
  if (dir.includes("s")) h = g0.h + dy;
  if (dir.includes("w")) {
    w = Math.max(MIN_W, g0.w - dx);
    x = g0.x + (g0.w - w);
  }
  if (dir.includes("n")) {
    h = Math.max(MIN_H, g0.h - dy);
    y = g0.y + (g0.h - h);
  }
  return { x, y, w: Math.max(MIN_W, w), h: Math.max(MIN_H, h) };
}

const PRESETS: { id: string; label: string; title: string; w: number; h: number }[] = [
  { id: "phone", label: "▯", title: "Телефон 390×740", w: 390, h: 740 },
  { id: "tablet", label: "▭", title: "Планшет 768×960", w: 768, h: 960 },
];

type WidgetProps = {
  module?: ModuleId;
  /** Позывной вошедшего пилота: модуль работает под ним же. */
  callsign?: string | null;
  onPilotChanged?: () => void;
};

const NOOP = () => undefined;

export default function MobileModuleWidget({ module = "languages", callsign = null, onPilotChanged = NOOP }: WidgetProps) {
  const { src, icon, label, store } = MODULES[module];
  const { open, collapsed, geom, closeModule, toggleCollapsed, setGeom } = store();
  const name = t(label);
  const [busy, setBusy] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);
  const [, setTick] = useState(0);
  const drag = useRef<DragState | null>(null);
  const frameRef = useRef<HTMLIFrameElement | null>(null);
  useModuleBridge(frameRef, { open: open && module === "languages", callsign, onPilotChanged });
  useMediaBridge(frameRef, { open: open && module !== "languages", module, callsign });

  useEffect(() => {
    if (!open) return;
    const on = () => {
      const g = store.getState().geom;
      if (g) setGeom(g);
      setTick((n) => n + 1);
    };
    window.addEventListener("resize", on);
    return () => window.removeEventListener("resize", on);
  }, [open, setGeom, store]);

  const start = useCallback((e: RPE<HTMLElement>, st: DragState) => {
    if (e.button !== 0) return;
    drag.current = st;
    setBusy(true);
    e.preventDefault();
    e.stopPropagation();
  }, []);

  // движение и отпускание слушаем на window: курсор может уйти с шапки/ручки или над iframe
  useEffect(() => {
    if (!busy) return;
    const move = (e: PointerEvent) => {
      const d = drag.current;
      if (!d) return;
      const dx = e.clientX - d.sx;
      const dy = e.clientY - d.sy;
      if (d.kind === "move") setGeom({ ...d.g0, x: d.g0.x + dx, y: d.g0.y + dy });
      else setGeom(applyResize(d.g0, d.dir, dx, dy));
    };
    const up = () => {
      if (!drag.current) return;
      drag.current = null;
      setBusy(false);
      const g = store.getState().geom;
      if (g) setGeom(g, true);
    };
    window.addEventListener("pointermove", move, true);
    window.addEventListener("pointerup", up, true);
    window.addEventListener("pointercancel", up, true);
    window.addEventListener("blur", up);
    return () => {
      window.removeEventListener("pointermove", move, true);
      window.removeEventListener("pointerup", up, true);
      window.removeEventListener("pointercancel", up, true);
      window.removeEventListener("blur", up);
    };
  }, [busy, setGeom, store]);

  const preset = (w: number, h: number) => {
    if (!geom) return;
    setGeom({ ...geom, w, h }, true);
    if (collapsed) toggleCollapsed();
  };

  if (!open || !geom) return null;

  const height = collapsed ? HEADER_H : geom.h;
  const win = (
    <div
      className={"mm-window" + (collapsed ? " mm-window--collapsed" : "") + (busy ? " mm-window--busy" : "")}
      style={{ left: geom.x, top: geom.y, width: geom.w, height }}
      role="dialog"
      aria-modal="false"
      aria-label={name}
      data-testid={module === "languages" ? "mobile-module-window" : `${module}-module-window`}
    >
      <div
        className="mm-header"
        onPointerDown={(e) => {
          if ((e.target as HTMLElement).closest("button")) return;
          start(e, { kind: "move", sx: e.clientX, sy: e.clientY, g0: geom });
        }}
        title="Потяни за шапку, чтобы передвинуть окно"
      >
        <span className="mm-grip" aria-hidden>
          ⠿
        </span>
        <span className="mm-title">{icon} {name}</span>
        <span className="mm-spacer" />
        <button type="button" className="mm-btn" title={t("phone_get")} aria-label={t("phone_get")} onClick={() => usePhone.getState().show(module)}>
          📲 <span className="mm-btn-label">{t("phone_get")}</span>
        </button>
        {!collapsed && module === "languages" &&
          PRESETS.map((p) => (
            <button key={p.id} type="button" className="mm-btn" title={p.title} onClick={() => preset(p.w, p.h)}>
              {p.label} <span className="mm-btn-label">{p.id === "phone" ? "Телефон" : "Планшет"}</span>
            </button>
          ))}
        <button
          type="button"
          className="mm-btn"
          title="Перезагрузить модуль"
          aria-label="Перезагрузить модуль"
          onClick={() => setReloadKey((k) => k + 1)}
        >
          ⟳
        </button>
        <button
          type="button"
          className="mm-btn"
          title={collapsed ? "Развернуть" : "Свернуть до шапки"}
          aria-label={collapsed ? "Развернуть" : "Свернуть"}
          onClick={toggleCollapsed}
        >
          {collapsed ? "▢" : "—"}
        </button>
        <button type="button" className="mm-btn mm-btn--close" title="Закрыть" aria-label="Закрыть модуль" onClick={closeModule}>
          ✕
        </button>
      </div>
      <div className="mm-body" hidden={collapsed}>
        <iframe
          key={reloadKey}
          ref={frameRef}
          className="mm-frame"
          src={src}
          title={name}
          allow="microphone; autoplay; clipboard-read; clipboard-write"
        />
        {busy && <div className="mm-shield" aria-hidden />}
      </div>
      {!collapsed &&
        DIRS.map((d) => (
          <div
            key={d}
            className={"mm-resize mm-resize--" + d}
            data-resize={d}
            onPointerDown={(e) => start(e, { kind: "resize", dir: d, sx: e.clientX, sy: e.clientY, g0: geom })}
          />
        ))}
      {!collapsed && <div className="mm-corner-hint" aria-hidden />}
    </div>
  );
  return createPortal(win, document.body);
}
