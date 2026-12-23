/**
 * Плавающее окно «📱 Мобильный модуль» (MyLingoStar Mobile в iframe /mobile-module/).
 * Как плашка радио: position:fixed через портал в body, перетаскивание за шапку,
 * позиция и размер хранятся в localStorage. Дополнительно — растягивание по ширине
 * и высоте за края и углы. Окно немодальное: никакой подложки, клики вне окна
 * достаются основному приложению.
 */
import { useCallback, useEffect, useRef, useState, type PointerEvent as RPE } from "react";
import { createPortal } from "react-dom";
import { useModuleBridge } from "./useModuleBridge";
import { HEADER_H, MIN_H, MIN_W, useMobileModule, type Geom } from "./mobileModuleStore";
import "./mobileModule.css";

export const MOBILE_MODULE_SRC = "/mobile-module/";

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
  /** Позывной вошедшего пилота: модуль работает под ним же. */
  callsign?: string | null;
  onPilotChanged?: () => void;
};

const NOOP = () => undefined;

export default function MobileModuleWidget({ callsign = null, onPilotChanged = NOOP }: WidgetProps) {
  const { open, collapsed, geom, closeModule, toggleCollapsed, setGeom } = useMobileModule();
  const [busy, setBusy] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);
  const [, setTick] = useState(0);
  const drag = useRef<DragState | null>(null);
  const frameRef = useRef<HTMLIFrameElement | null>(null);
  useModuleBridge(frameRef, { open, callsign, onPilotChanged });

  useEffect(() => {
    if (!open) return;
    const on = () => {
      const g = useMobileModule.getState().geom;
      if (g) setGeom(g);
      setTick((n) => n + 1);
    };
    window.addEventListener("resize", on);
    return () => window.removeEventListener("resize", on);
  }, [open, setGeom]);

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
      const g = useMobileModule.getState().geom;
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
  }, [busy, setGeom]);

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
      aria-label="Мобильный модуль"
      data-testid="mobile-module-window"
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
        <span className="mm-title">📱 Мобильный модуль</span>
        <span className="mm-spacer" />
        {!collapsed &&
          PRESETS.map((p) => (
            <button key={p.id} type="button" className="mm-btn" title={p.title} onClick={() => preset(p.w, p.h)}>
              {p.label} <span className="mm-btn-label">{p.id === "phone" ? "Телефон" : "Планшет"}</span>
            </button>
          ))}
        <button
          type="button"
          className="mm-btn"
          title="Перезагрузить мобильный модуль"
          aria-label="Перезагрузить мобильный модуль"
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
        <button type="button" className="mm-btn mm-btn--close" title="Закрыть" aria-label="Закрыть мобильный модуль" onClick={closeModule}>
          ✕
        </button>
      </div>
      <div className="mm-body" hidden={collapsed}>
        <iframe
          key={reloadKey}
          ref={frameRef}
          className="mm-frame"
          src={MOBILE_MODULE_SRC}
          title="MyLingoStar Mobile"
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

/** Немодальный выбор режима при входе в отсек «Языки»: компактная полоса сверху раздела, ничего не перекрывает. */
export function LanguagesModeChooser() {
  const { chooserOpen, hideChooser, openModule, open } = useMobileModule();
  if (!chooserOpen) return null;
  const chooseStandard = () => {
    hideChooser();
    window.requestAnimationFrame(() => {
      document.querySelector<HTMLElement>('[data-testid="lang-panel"]')?.scrollIntoView({ block: "start" });
    });
  };
  /* Полоса в потоке раздела «Языки» (внутри .languages), а не плавающий слой поверх
     карточек языков: карточки под ней остаются свободными для кликов. */
  return (
    <div className="mm-chooser" role="group" aria-label="Режим раздела «Языки»" data-testid="lang-mode-chooser">
      <div className="mm-chooser-title">Раздел «Языки»: выбери режим</div>
      <div className="mm-chooser-actions">
        <button type="button" className="hud-btn amber" data-lang-mode="standard" onClick={chooseStandard}>
          🖥 Стандартный вариант
        </button>
        <button type="button" className="hud-btn" data-lang-mode="mobile" onClick={openModule}>
          📱 Мобильный модуль{open ? " (открыт)" : ""}
        </button>
        <button type="button" className="mm-btn mm-btn--close" title="Закрыть выбор" aria-label="Закрыть выбор режима" onClick={hideChooser}>
          ✕
        </button>
      </div>
      <div className="mm-chooser-hint">Мобильный модуль открывается плавающим окном — основное приложение продолжает работать.</div>
    </div>
  );
}
