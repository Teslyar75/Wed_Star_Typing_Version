/**
 * «Мобильные модули» — состояние плавающих окон: языки (MyLingoStar), радио, проигрыватель, читалка и справочник по курсам.
 * Окно немодальное: основное приложение под ним продолжает жить (слайдшоу простоя, радио, звук).
 */
import { create, type StoreApi, type UseBoundStore } from "zustand";

export type ModuleId = "languages" | "radio" | "player" | "reader" | "courses";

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

export function defaultGeom(vw: number, vh: number, shift = 0, top = 64): Geom {
  const w = Math.min(390, Math.floor(vw * 0.95));
  const h = Math.min(740, Math.floor(vh * 0.92), Math.max(MIN_H, vh - top - 32));
  return clampGeom({ x: vw - w - 24 - shift, y: top, w, h }, vw, vh);
}

export function loadGeom(key = GEOM_KEY): Geom | null {
  try {
    const v = JSON.parse(localStorage.getItem(key) || "null");
    if (v && ["x", "y", "w", "h"].every((k) => typeof v[k] === "number" && Number.isFinite(v[k]))) {
      return { x: v.x, y: v.y, w: v.w, h: v.h };
    }
  } catch {
    /* битое значение */
  }
  return null;
}

export function saveGeom(g: Geom, key = GEOM_KEY): void {
  try {
    localStorage.setItem(key, JSON.stringify(g));
  } catch {
    /* приватный режим */
  }
}

type State = {
  open: boolean;
  collapsed: boolean;
  geom: Geom | null;
  openModule: () => void;
  closeModule: () => void;
  toggleCollapsed: () => void;
  setGeom: (g: Geom, persist?: boolean) => void;
};

const moduleStore = (key: string, shift?: number, top?: number) => create<State>((set, get) => ({
  open: false,
  collapsed: false,
  geom: null,
  openModule: () => {
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const g = get().geom ?? loadGeom(key) ?? defaultGeom(vw, vh, shift, top);
    set({ open: true, collapsed: false, geom: clampGeom(g, vw, vh) });
  },
  closeModule: () => set({ open: false }),
  toggleCollapsed: () => set((s) => ({ collapsed: !s.collapsed })),
  setGeom: (g, persist = false) => {
    const c = clampGeom(g, window.innerWidth, window.innerHeight, get().collapsed);
    if (persist) saveGeom(c, key);
    set({ geom: c });
  },
}));

export const useMobileModule = moduleStore(GEOM_KEY);
/** Радио и проигрыватель при первом открытии встают рядом и ниже шапки отсека: её кнопки видны. */
export const useRadioModule = moduleStore(`${GEOM_KEY}_radio`, 0, 150);
export const usePlayerModule = moduleStore(`${GEOM_KEY}_player`, 410, 150);

export const useReaderModule = moduleStore(`${GEOM_KEY}_reader`, 0, 150);
export const useCoursesModule = moduleStore(`${GEOM_KEY}_courses`, 0, 172);

export type ModuleStore = UseBoundStore<StoreApi<State>>;
export const MODULES: Record<ModuleId, { src: string; icon: string; label: string; store: ModuleStore }> = {
  languages: { src: "/mobile-module/", icon: "📱", label: "lang_mobile_module", store: useMobileModule },
  radio: { src: "/radio-module/", icon: "📻", label: "radio_mobile", store: useRadioModule },
  player: { src: "/player-module/", icon: "🎵", label: "radio_player_module", store: usePlayerModule },
  reader: { src: "/reader-module/", icon: "📖", label: "reader_mobile", store: useReaderModule },
  courses: { src: "/courses-module/", icon: "📘", label: "courses_mobile", store: useCoursesModule },
};

/** Окно «На телефон»: для какого приложения открыто. */
export const usePhone = create<{ app: ModuleId | null; show: (app: ModuleId | null) => void }>((set) => ({
  app: null,
  show: (app) => set({ app }),
}));
