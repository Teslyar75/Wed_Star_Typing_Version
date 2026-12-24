/** Тексты терраформера. Ключ — русская строка, как на десктопе; перевод берётся
 *  из stamina/i18n (tools/export_terraformer.py --texts) и грузится одним файлом
 *  для выбранного языка. */
import { useEffect, useState } from "react";
import { i18n } from "../i18n/setup";

const FILES = import.meta.glob<{ default: Record<string, string> }>("./i18n/*.json");
const dicts: Record<string, Record<string, string>> = {};

const lang = () => (i18n.language || "ru").slice(0, 2);

/** Пометка строки для сборщика переводов: перевод берётся позже через tt(переменная). */
export const N_ = (s: string) => s;

export function tt(key: string, ...args: (string | number)[]): string {
  const s = dicts[lang()]?.[key] ?? key;
  return args.length ? s.replace(/\{(\d)\}/g, (_, i) => String(args[Number(i)] ?? "")) : s;
}

export async function loadTerraTexts(code = lang()): Promise<void> {
  if (code === "ru" || dicts[code]) return;
  const load = FILES[`./i18n/${code}.json`];
  if (load) dicts[code] = (await load()).default;
}

/** Готовы ли тексты текущего языка; перерисовывает экран при смене языка. */
export function useTerraTexts(): boolean {
  const [code, setCode] = useState(() => (lang() === "ru" || dicts[lang()] ? lang() : ""));
  useEffect(() => {
    let alive = true;
    const go = () => {
      const c = lang();
      void loadTerraTexts(c).catch(() => undefined).then(() => alive && setCode(c));
    };
    go();
    i18n.on("languageChanged", go);
    return () => {
      alive = false;
      i18n.off("languageChanged", go);
    };
  }, []);
  return code !== "";
}
