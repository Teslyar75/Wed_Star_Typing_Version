/** Карточки достижений — та же сетка, что stamina/achievements_page.py. */
import { useEffect, useState } from "react";
import { getLang, t } from "../i18n";
import { skinRank } from "../theme/voice";
import { fetchAchievements, type Achievement } from "./api";
import "./achievements.css";

const fill = (s: string, x: Achievement) =>
  s
    .replace("{0}", x.text === "rank" ? skinRank(String(x.arg), getLang()) : String(x.arg))
    .replace("{1}", String(x.need));
export const titleOf = (x: Achievement) => fill(t(`ach_${x.text}`), x);

function stateOf(x: Achievement): string {
  if (x.earned) {
    const when = x.day ? t("ach_got").replace("{0}", x.day.split("-").reverse().join(".")) : t("ach_before");
    return x.source === "device" ? `${when} · ${t("ach_device")}` : when;
  }
  if (!x.value || x.need <= 1 || x.metric === "schulte") return "";
  return t("ach_of").replace("{0}", String(Math.min(x.value, x.need))).replace("{1}", String(x.need));
}

export function AchievementGrid({ items }: { items: Achievement[] }) {
  return (
    <ul className="ach-grid">
      {items.map((x) => (
        <li key={x.key} data-ach={x.key} className={`ach-card${x.earned ? " on" : ""}`}>
          <strong>
            <span aria-hidden>{x.earned ? "★ " : "☆ "}</span>
            {titleOf(x)}
          </strong>
          <span className="ach-desc">{fill(t(`ach_${x.text}_d`), x)}</span>
          <span className="ach-state">{stateOf(x)}</span>
        </li>
      ))}
    </ul>
  );
}

/** Достижения одного языка — для его «Журнала». Гостю и без связи блок не показываем. */
export function LanguageAchievements({ lang }: { lang: string }) {
  const [items, setItems] = useState<Achievement[]>([]);
  useEffect(() => {
    let live = true;
    fetchAchievements(lang).then(
      (d) => live && setItems(d.items.filter((x) => x.lang === lang)),
      () => live && setItems([]),
    );
    return () => {
      live = false;
    };
  }, [lang]);
  if (!items.length) return null;
  return (
    <section className="inst-panel ach-section" data-ach-lang={lang}>
      <h3>
        {t("ach_title")} · {items.filter((x) => x.earned).length} / {items.length}
      </h3>
      <AchievementGrid items={items} />
    </section>
  );
}
