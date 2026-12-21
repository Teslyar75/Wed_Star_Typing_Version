/**
 * «Мобильный модуль» — состояние плавающего окна MyLingoStar Mobile внутри Star Typing Web.
 * Окно немодальное: основное приложение под ним продолжает жить (слайдшоу простоя, радио, звук).
 */
import { create } from "zustand";

export const GEOM_KEY = "st_mobile_module_geom";
export const MIN_W = 320;
export const MIN_H = 480;
/** Высота шапки окна (для свёрнутого состояния). */
export const HEADER_H = 34;

export type Geom = { x: number; y: number; w: number; h: number };

export function clampGeom(g: Geom, vw: number, vh: number, collapsed = false): Geom {
  const maxW = Math.max(MIN_W, Math.floor(vw * 0.95));
  const maxH = Math.max(MIN_H, Math.floor(vh * 0.92));
  const w = Math.round(Math.min(maxW, Math.max(Math.min(MIN_W, vw), g.w)));
  const h = Math.round(Math.min(maxH, Math.max(Math.min(MIN_H, vh), g.h)));
  const visH = collapsed ? HEADER_H : h;
  // окно целиком в видимой области (если шире окна браузера — прижато к левому краю)
  const x = Math.round(Math.min(Math.max(0, vw - w), Math.max(0, g.x)));
  const y = Math.round(Math.min(Math.max(0, vh - Math.min(visH, vh)), Math.max(0, g.y)));
  return { x, y, w, h };
}

export function defaultGeom(vw: number, vh: number): Geom {
  const w = Math.min(390, Math.floor(vw * 0.95));
  const h = Math.min(740, Math.floor(vh * 0.92));
  return clampGeom({ x: vw - w - 24, y: 64, w, h }, vw, vh);
}

export function loadGeom(): Geom | null {
  try {
    const v = JSON.parse(localStorage.getItem(GEOM_KEY) || "null");
    if (v && ["x", "y", "w", "h"].every((k) => typeof v[k] === "number" && Number.isFinite(v[k]))) {
      return { x: v.x, y: v.y, w: v.w, h: v.h };
    }
  } catch {
    /* битое значение */
  }
  return null;
}

export function saveGeom(g: Geom): void {
  try {
    localStorage.setItem(GEOM_KEY, JSON.stringify(g));
  } catch {
    /* приватный режим */
  }
}

type State = {
  open: boolean;
  collapsed: boolean;
  chooserOpen: boolean;
  geom: Geom | null;
  openModule: () => void;
  closeModule: () => void;
  toggleCollapsed: () => void;
  showChooser: () => void;
  hideChooser: () => void;
  setGeom: (g: Geom, persist?: boolean) => void;
};

export const useMobileModule = create<State>((set, get) => ({
  open: false,
  collapsed: false,
  chooserOpen: false,
  geom: null,
  openModule: () => {
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const g = get().geom ?? loadGeom() ?? defaultGeom(vw, vh);
    set({ open: true, collapsed: false, chooserOpen: false, geom: clampGeom(g, vw, vh) });
  },
  closeModule: () => set({ open: false }),
  toggleCollapsed: () => set((s) => ({ collapsed: !s.collapsed })),
  showChooser: () => set({ chooserOpen: true }),
  hideChooser: () => set({ chooserOpen: false }),
  setGeom: (g, persist = false) => {
    const c = clampGeom(g, window.innerWidth, window.innerHeight, get().collapsed);
    if (persist) saveGeom(c);
    set({ geom: c });
  },
}));
