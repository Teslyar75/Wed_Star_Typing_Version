/** Применяет JSON-тему (формат docs/skins/SKINS.md) к :root. */

import type { SkinKit } from "./kit";

export type SkinSounds = {
  click?: string;
  error?: string;
  finish?: string;
  ok?: string;
  start?: string;
  bell?: string;
};

export type SkinTheme = {
  id: string;
  name?: Record<string, string> | string;
  /** Одна фраза о том, чем скин отличается в работе. */
  idea?: Record<string, string>;
  /** Набор форм: приборы, клавиши, рамки, порядок мостика (kit.css). */
  kit?: Partial<SkinKit>;
  colors: Record<string, string>;
  fonts?: {
    ui?: string[];
    title?: string[];
    typing?: string[];
    /** Локальные OFL-файлы шрифтов скина (public/fonts/<id>/). */
    files?: { family: string; src: string; weight?: string; style?: string }[];
  };
  /** Карточки-«газета» (CSS по data-shape-card). */
  shape?: { card?: string };
  /** Voice pack: lang → key → строка (ui-ключи, `entry.*`, `skin.help`). */
  voice?: Record<string, Record<string, string>>;
  ranks?: string[];
  ranks_i18n?: Record<string, string[]>;
  /** true — у скина полный свой набор звуков (иначе FX как у Звездолёта). */
  sounds_ready?: boolean;
  icon?: string;
  background?: { engine?: string; params?: Record<string, unknown> };
  assets?: { images?: string; icon?: string };
  sounds?: SkinSounds;
  alt_ui?: { profile?: string };
};

const COLOR_MAP: Record<string, string> = {
  bg: "--st-bg",
  bg2: "--st-bg2",
  panel: "--st-panel",
  panel_hi: "--st-panel-hi",
  panel_border: "--st-line",
  line: "--st-line",
  line_hi: "--st-line-hi",
  text: "--st-text",
  muted: "--st-muted",
  faint: "--st-faint",
  accent: "--st-accent",
  accent_dim: "--st-accent-dim",
  cyan: "--st-cyan",
  cyan_dim: "--st-cyan-dim",
  cyan_deep: "--st-cyan-deep",
  ok: "--st-ok",
  ok_dim: "--st-ok-dim",
  error: "--st-error",
  error_dim: "--st-error-dim",
  purple: "--st-purple",
};

export const SKIN_FONTS_ID = "st-skin-fonts";

function luminance(hex: string | undefined): number | null {
  if (!hex || !hex.startsWith("#")) return null;
  let h = hex.slice(1).trim();
  if (h.length === 3) h = h.split("").map((c) => c + c).join("");
  if (h.length !== 6) return null;
  const n = parseInt(h, 16);
  if (Number.isNaN(n)) return null;
  const lin = (c: number) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * lin((n >> 16) & 255) + 0.7152 * lin((n >> 8) & 255) + 0.0722 * lin(n & 255);
}

/** Самый контрастный цвет текста на заливке (skinkit.readable). */
export function readable(fill: string, ...own: string[]): string {
  const at = luminance(fill) ?? 0;
  const contrast = (c: string) => {
    const l = luminance(c) ?? 0;
    return (Math.max(l, at) + 0.05) / (Math.min(l, at) + 0.05);
  };
  return [...own, "#ffffff", "#111111"].reduce((a, b) => (contrast(b) > contrast(a) ? b : a));
}

function fontStack(list: string[] | undefined, fallback: string): string | null {
  if (!list?.length) return null;
  return [...list.map((f) => `"${f}"`), fallback].join(", ");
}

/**
 * Полный сброс визуальных артефактов прошлого скина:
 * все inline --st-*, data-skin/bgEngine, фоновые canvas от старых backdrop.
 */
export function clearSkinArtifacts(root: HTMLElement = document.documentElement): void {
  const toRemove: string[] = [];
  for (let i = 0; i < root.style.length; i++) {
    const name = root.style.item(i);
    /* масштаб, шрифт строки и свечение — настройки пилота, скин их не сбрасывает */
    if (name.startsWith("--st-") && !/^--st-(ui-scale|viewport-font|sight-|glow-|fit-)/.test(name)) toRemove.push(name);
  }
  for (const name of toRemove) root.style.removeProperty(name);

  delete root.dataset.skin;
  delete root.dataset.bgEngine;
  for (const key of Object.keys(root.dataset)) if (key.startsWith("kit")) delete root.dataset[key];
  delete root.dataset.shapeCard;
  delete root.dataset.skinTone;
  delete root.dataset.altProfile;
  root.style.removeProperty("color-scheme");

  // снять возможные inline-фоны с body/html
  if (typeof document !== "undefined") {
    document.body?.style.removeProperty("background");
    document.body?.style.removeProperty("background-image");
    document.body?.style.removeProperty("background-color");
    document.documentElement.style.removeProperty("background");
    document.documentElement.style.removeProperty("background-image");

    document.getElementById(SKIN_FONTS_ID)?.remove();
    // старые canvas backdrop (если остались в DOM после прошлых версий)
    document.querySelectorAll("[data-skin-backdrop], .skin-backdrop-canvas").forEach((el) => el.remove());
  }
}

/** Сброс + чистая установка палитры/шрифтов нового скина. */
export function applyTheme(theme: SkinTheme): void {
  const root = document.documentElement;
  clearSkinArtifacts(root);

  for (const [key, cssVar] of Object.entries(COLOR_MAP)) {
    const hex = theme.colors[key];
    if (hex) root.style.setProperty(cssVar, hex);
  }

  /* список целиком: первого шрифта на компьютере может не быть */
  root.style.setProperty("--st-font-ui", fontStack(theme.fonts?.ui, "system-ui, sans-serif") ?? '"Bahnschrift", "Segoe UI", system-ui, sans-serif');
  root.style.setProperty("--st-font-mono", fontStack(theme.fonts?.typing, "Consolas, monospace") ?? '"Cascadia Mono", Consolas, monospace');
  const { text = "#ffffff", bg = "#111111", accent, cyan } = theme.colors;
  if (accent) root.style.setProperty("--st-on-accent", readable(accent, text, bg));
  if (cyan) root.style.setProperty("--st-on-cyan", readable(cyan, text, bg));

  /* особый шрифт заголовков — только если он поставляется со скином; иначе заголовки шрифтом кабины, как на десктопе */
  const title = theme.fonts?.files ? fontStack(theme.fonts.title, "serif") : null;
  if (title) root.style.setProperty("--st-font-title", title);

  const files = theme.fonts?.files;
  if (files?.length && typeof document !== "undefined") {
    const st = document.createElement("style");
    st.id = SKIN_FONTS_ID;
    st.textContent = files
      .map(
        (f) =>
          `@font-face{font-family:"${f.family}";src:url("${f.src}") format("woff2");font-weight:${f.weight || "400"};font-style:${f.style || "normal"};font-display:swap}`,
      )
      .join("\n");
    document.head.appendChild(st);
  }

  if (theme.shape?.card) root.dataset.shapeCard = theme.shape.card;
  for (const [part, form] of Object.entries(theme.kit ?? {})) {
    root.dataset[`kit${part[0]!.toUpperCase()}${part.slice(1)}`] = String(form);
  }
  for (const [k, v] of Object.entries(theme.colors)) {
    if (!COLOR_MAP[k] && /^[a-z]+$/.test(k) && ["paper", "ink", "enamel"].includes(k)) {
      root.style.setProperty(`--st-${k}`, v);
    }
  }

  const tone = (luminance(theme.colors.bg) ?? 0) > 0.4 ? "light" : "dark";
  root.dataset.skinTone = tone;
  root.style.colorScheme = tone;
  if (theme.alt_ui?.profile) root.dataset.altProfile = theme.alt_ui.profile;
  root.dataset.skin = theme.id;
}

/** @deprecated alias — используйте clearSkinArtifacts */
export const clearSkinCss = clearSkinArtifacts;
