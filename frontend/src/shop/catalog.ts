/** Каталог «Магазина» — порт stamina/shop/catalog.py; catalog.json и картинки те же, что в программе. */
import { getLang } from "../i18n";
import QR from "../mobileModule/phoneApps.json";
import type { ModuleId } from "../mobileModule/mobileModuleStore";
import data from "./catalog.json";
import texts from "./texts.json";

type Text = Record<string, string>;
export type ShopApp = {
  id: string; kind: string; name: string; title: Text; tagline: Text; about: Text; features: Text[]; note?: Text;
  color: string; platforms: string[]; size_mb?: number; ui_langs?: number; shots: number; shot_langs: string[];
  /** Цена строкой; без неё — бесплатно. */
  price?: string;
  /** Адрес загрузки того, что ставится не по QR-коду. */
  url?: string;
};
export const CATALOG = data as { kinds: { id: string; title: Text }[]; apps: ShopApp[] };

/** Надпись магазина на языке интерфейса. */
export function st(key: keyof typeof texts.ru, arg?: string | number): string {
  const row = (texts as Record<string, Record<string, string>>)[getLang()] ?? texts.en;
  return (row[key] ?? texts.en[key]).replace("{0}", String(arg ?? ""));
}

/** Текст из каталога; нет перевода — английский. */
export const say = (value?: Text): string => value?.[getLang()] ?? value?.en ?? "";

export const phoneId = (a: ShopApp): ModuleId | null => (a.id in QR ? (a.id as ModuleId) : null);

export function linkOf(a: ShopApp): string {
  const id = phoneId(a);
  return id ? `${QR[id].url}&lang=${getLang()}` : a.url ?? "";
}

/** Снимки: русские для русского и украинского, остальным — английские, если они есть. */
export function shotsOf(a: ShopApp): string[] {
  const want = ["ru", "uk"].includes(getLang()) ? "ru" : "en";
  const lang = a.shot_langs.includes(want) ? want : a.shot_langs[0];
  return Array.from({ length: a.shots }, (_, i) => `/shop/${a.id}-${lang}-${i + 1}.jpg`);
}

export const iconOf = (a: ShopApp): string => `/shop/${a.id}-icon.png`;
export const priceOf = (a: ShopApp): string => a.price ?? st("free");
