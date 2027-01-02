/** Зоны верхнего ряда и состав зоны «Мостик». Канон — этот файл (NAV_ZONES.md в web-репо нет). */
import type { Tab } from "./tabs";

export type ZoneId =
  | "bridge"
  | "speedread"
  | "lounge"
  | "radio"
  | "comm"
  | "docs"
  | "orion"
  | "lab"
  | "terraformer"
  | "shop"
  | "settings"
  | "languages";

/** Не в шапке: «Лаборатория» и «Терраформер» теперь вкладки «Оживи планету» (решение Сергея, 01.01.2027). */
export const DEFERRED_ZONES: readonly ZoneId[] = ["lab", "terraformer"];

/** Прежний раздел → вкладка игры, как GAME_TABS в stamina/nav.py: старые переходы и Ctrl+0 ведут туда. */
export const GAME_TABS: Partial<Record<Tab, string>> = { lab: "lab", terraformer: "hangar" };

/**
 * Порядок зон в шапке. Desktop: bridge → languages → speedread → lounge → radio → comm → docs → orion → lab → terraformer → shop → settings.
 * Ctrl+1…9 нумеруют зоны без FIXED_HOTKEYS; lab = Ctrl+0, settings = Ctrl+9; terraformer/languages закреплены без хоткея.
 */
export const ZONE_ORDER: ZoneId[] = ([
  "bridge",
  "languages",
  "speedread",
  "lounge",
  "radio",
  "comm",
  "docs",
  "orion",
  "lab",
  "terraformer",
  "shop",
  "settings",
] as ZoneId[]).filter((z) => !DEFERRED_ZONES.includes(z));

/** Постоянные хоткеи вне счёта 1…9 — как stamina/nav.FIXED_HOTKEYS. */
export const FIXED_HOTKEYS: Partial<Record<ZoneId, string>> = { lab: "0", terraformer: undefined, shop: undefined, languages: undefined, settings: "9" };

/** Ctrl/Cmd + цифра → зона; «0» = lab; 1…9: сначала FIXED_HOTKEYS, потом нумерованные. */
export function zoneFromDigit(digit: string): ZoneId | undefined {
  if (digit === "0") return FIXED_HOTKEYS.lab === "0" ? "lab" : undefined;
  if (!/^[1-9]$/.test(digit)) return undefined;
  // Сначала проверяем явные хоткеи 1…9
  const fixed = (Object.entries(FIXED_HOTKEYS) as [ZoneId, string | undefined][]).find(
    ([, v]) => v === digit,
  );
  if (fixed) return fixed[0];
  // Иначе — нумерованные зоны без FIXED_HOTKEYS
  const numbered = ZONE_ORDER.filter((z) => FIXED_HOTKEYS[z] === undefined);
  return numbered[Number(digit) - 1];
}

/** Цифра зоны для подсказки «· Ctrl+3». */
export function zoneKey(z: ZoneId): string | undefined {
  return "1234567890".split("").find((d) => zoneFromDigit(d) === z);
}

/** Подменю Мостика (не на верхнем ряду). */
export const BRIDGE_SUBTABS: Tab[] = ["missions", "cargo", "log", "bridgeSettings"];

export function zoneOf(tab: Tab): ZoneId {
  if (
    tab === "missions" ||
    tab === "cargo" ||
    tab === "log" ||
    tab === "bridgeSettings" ||
    tab === "bridge"
  ) {
    return "bridge";
  }
  if (tab === "english") return "languages"; // legacy tab → зона «Иностранные языки»
  if (tab === "terraformer") return "terraformer";
  return tab;
}

export function isBridgeZone(tab: Tab): boolean {
  return zoneOf(tab) === "bridge";
}

/** Клик по зоне в шапке: Мостик всегда «домой» на полёт. */
export function homeTabForZone(zone: ZoneId): Tab {
  if (zone === "languages") return "languages" as Tab;
  if (zone === "terraformer") return "terraformer" as Tab;
  return zone;
}
