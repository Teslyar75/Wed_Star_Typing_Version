/** Набор форм скина (stamina/skinkit.py): чем мир отличается, кроме цвета. CSS — kit.css по data-kit-*. */
import { useSkin } from "./skinStore";

export type SkinKit = {
  corner: "cut" | "round" | "square" | "scallop";
  button: "bevel" | "pill" | "plate" | "ribbon" | "bracket" | "plain" | "label";
  panel: "bevel" | "porthole" | "plate" | "page" | "bracket" | "soft" | "column";
  key: "bevel" | "round" | "typewriter" | "ink" | "wire" | "soft" | "enamel";
  gauge: "dial" | "depth" | "manometer" | "figure" | "meter" | "clock";
  channel: "bevel" | "porthole" | "platen" | "ruled" | "bracket" | "none" | "tape";
  /** Порядок вещей на мостике: stamina/bridge_layouts.py. */
  bridge: "console" | "left" | "bench" | "page" | "line" | "calm" | "desk";
  /** Где меню отсеков в классическом виде. */
  nav: "top" | "left" | "bottom";
  /** Чёрточки «Опытного пилота». */
  dash: "line" | "bubble" | "rivet" | "quill" | "bar" | "pebble" | "rule";
  stars: boolean;
};

export const DEFAULT_KIT: SkinKit = {
  corner: "cut", button: "bevel", panel: "bevel", key: "bevel", gauge: "dial",
  channel: "bevel", bridge: "console", nav: "top", dash: "line", stars: true,
};

/** Стиль детали у текущего скина; не задан — как у «Звездолёта». */
export function useKit<K extends keyof SkinKit>(name: K): SkinKit[K] {
  return useSkin((s) => s.skin.kit?.[name] ?? DEFAULT_KIT[name]) as SkinKit[K];
}

const BASE = {
  bridge: "◈", languages: "🌐", speedread: "»", lounge: "◐", radio: "≋", comm: "✉", docs: "✎",
  orion: "✦", lab: "✧", terraformer: "⌬", shop: "⊞", settings: "⚙",
};
/** Значки отсеков: stamina/alt_ui.py PROFILES. */
const GLYPHS: Record<string, Partial<typeof BASE>> = {
  bathyscaphe: { bridge: "⚓", radio: "◉" },
  steampunk: { bridge: "⚙", speedread: "§", lounge: "☕", radio: "☊", docs: "✒", orion: "☉", settings: "⚒" },
  scriptorium: { bridge: "✠", speedread: "¶", lounge: "❦", radio: "♪", comm: "✒", docs: "✍", orion: "☩" },
  neon_city: { bridge: "◢", speedread: "⚡", lounge: "☾" },
  zen_garden: { bridge: "◯", lounge: "☯", orion: "✿" },
  old_england: { bridge: "♔", speedread: "§", lounge: "☕", radio: "☎", docs: "✒", orion: "✠", settings: "⚒" },
};

export function zoneGlyph(skin: string, zone: string): string {
  const own = { ...BASE, ...GLYPHS[skin] } as Record<string, string>;
  /* знак текстом, а не цветной картинкой системы */
  return own[zone] ? `${own[zone]}\uFE0E` : "•";
}
