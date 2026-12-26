/** Каталог тренажёров по группам с тренировкой дня — ExercisesPage десктопа. */
import { t } from "../i18n";
import { bestText, type DrillCatalog as Data } from "./drillApi";
import "./drills.css";

export default function DrillCatalog({ data, onOpen }: { data: Data | null; onOpen: (code: string) => void }) {
  if (!data) return <p className="muted">…</p>;
  return (
    <div className="drills-page">
      <p className="drills-lead">
        {t(
          "Тренировка дня — карточки с пометкой «СЕГОДНЯ»: чтение, узнавание слов и поиск, около 7 минут. Раз в неделю делайте контрольный замер.",
        )}
      </p>
      {data.groups.map((g) => (
        <section key={g.id} aria-label={t(g.title)}>
          <h3 className="sr-trainers-title">{t(g.title)}</h3>
          <p className="muted drills-about">{t(g.about)}</p>
          <div className="drills-grid" data-nav-group={`drills-${g.id}`}>
            {data.drills
              .filter((d) => d.group === g.id)
              .map((d) => {
                const today = data.today.includes(d.code);
                return (
                  <button
                    key={d.code}
                    type="button"
                    data-drill={d.code}
                    className={`sr-trainer ready${today ? " today" : ""}`}
                    onClick={() => onOpen(d.code)}
                  >
                    <span className="sr-tr-code">
                      {t("{0} мин").replace("{0}", String(d.minutes))}
                      {today ? ` · ${t("СЕГОДНЯ")}` : ""}
                    </span>
                    <strong className="sr-tr-title">{t(d.title)}</strong>
                    <span className="muted sr-tr-desc">{t(d.short)}</span>
                    <span className="sr-tr-best ok">
                      {t("sr_best")}: {bestText(d.code, d.best, t)}
                    </span>
                  </button>
                );
              })}
          </div>
        </section>
      ))}
    </div>
  );
}
