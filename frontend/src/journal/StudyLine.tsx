/** Итоги двух недель со всех устройств пилота одной строкой — в «Журнале» языка. */
import { useEffect, useState } from "react";
import { getLang } from "../i18n";

type Sums = { items: number; good: number; seconds: number };
type Days = { days: ({ day: string } & Sums)[]; clients: Record<string, number> };
type Words = { title: string; items: string; time: string; web: string; desktop: string; mobile: string };

export const PERIOD = 14;

export const TEXT: Record<string, Words> = {
  ru: { title: "14 дней, все устройства", items: "Заданий", time: "Время", web: "Сайт", desktop: "Компьютер", mobile: "Мобильный модуль" },
  uk: { title: "14 днів, усі пристрої", items: "Завдань", time: "Час", web: "Сайт", desktop: "Комп’ютер", mobile: "Мобільний модуль" },
  en: { title: "14 days, all devices", items: "Exercises", time: "Time", web: "Website", desktop: "Computer", mobile: "Mobile module" },
  de: { title: "14 Tage, alle Geräte", items: "Übungen", time: "Zeit", web: "Website", desktop: "Computer", mobile: "Mobilmodul" },
  fr: { title: "14 jours, tous les appareils", items: "Exercices", time: "Temps", web: "Site", desktop: "Ordinateur", mobile: "Module mobile" },
  es: { title: "14 días, todos los dispositivos", items: "Ejercicios", time: "Tiempo", web: "Sitio web", desktop: "Ordenador", mobile: "Módulo móvil" },
  it: { title: "14 giorni, tutti i dispositivi", items: "Esercizi", time: "Tempo", web: "Sito", desktop: "Computer", mobile: "Modulo mobile" },
};

/** 4210 с → «1:10»; меньше минуты — «0:01», чтобы сделанное не выглядело нулём. */
export function clock(seconds: number): string {
  const min = seconds > 0 ? Math.max(1, Math.round(seconds / 60)) : 0;
  return `${Math.floor(min / 60)}:${String(min % 60).padStart(2, "0")}`;
}

export default function StudyLine({ lang }: { lang: string }) {
  const [data, setData] = useState<Days | null>(null);

  useEffect(() => {
    let alive = true;
    setData(null);
    void (async () => {
      try {
        const r = await fetch(`/api/journal/days?days=${PERIOD}&lang=${encodeURIComponent(lang)}`, { credentials: "include" });
        if (r.ok && alive) setData((await r.json()) as Days);
      } catch {
        /* нет связи — «Журнал» работает и без этой строки */
      }
    })();
    return () => {
      alive = false;
    };
  }, [lang]);

  const days = data?.days ?? [];
  const items = days.reduce((n, d) => n + d.items, 0);
  if (!items) return null;
  const w = TEXT[getLang()] ?? TEXT.en;
  const seconds = days.reduce((n, d) => n + d.seconds, 0);
  const from = (["web", "desktop", "mobile"] as const).filter((c) => data?.clients?.[c]);
  return (
    <p className="study-line muted" data-testid="study-line">
      <strong>{w.title}</strong> · {w.items}: {items} · {w.time}: {clock(seconds)}
      {from.map((c) => ` · ${w[c]}: ${data?.clients[c]}`).join("")}
    </p>
  );
}
