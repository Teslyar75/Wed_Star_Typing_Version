/** Бортжурнал → «Достижения»: всё полученное, общий рейтинг по желанию и свои данные файлом. */
import { useCallback, useEffect, useState } from "react";
import { getLang, t } from "../i18n";
import { skinRank } from "../theme/voice";
import { AchievementGrid } from "./AchievementGrid";
import { DATA_URL, fetchAchievements, fetchLeaders, HttpError, LANGS, setRating, type AchievementList, type Leader } from "./api";

const GROUPS = ["typing", "reading", "days", "rank"] as const;

function langName(code: string): string {
  const name = new Intl.DisplayNames([getLang()], { type: "language" }).of(code) ?? code;
  return name.charAt(0).toLocaleUpperCase() + name.slice(1);
}

export default function AchievementsPanel() {
  const [data, setData] = useState<AchievementList | null>(null);
  const [error, setError] = useState<"" | "ach_login" | "ach_error">("");
  const [leaders, setLeaders] = useState<Leader[] | null>(null);
  const [busy, setBusy] = useState(false);

  const loadLeaders = useCallback(() => {
    fetchLeaders().then((d) => setLeaders(d.leaders), () => setLeaders(null));
  }, []);
  const load = useCallback(() => {
    setError("");
    fetchAchievements().then(setData, (e: unknown) =>
      setError(e instanceof HttpError && e.status === 401 ? "ach_login" : "ach_error"),
    );
    loadLeaders();
  }, [loadLeaders]);
  useEffect(load, [load]);

  const toggle = async (on: boolean) => {
    if (!data) return;
    setBusy(true);
    setError("");
    setData({ ...data, in_rating: on });
    try {
      await setRating(on);
      loadLeaders();
    } catch {
      setData(data);
      setError("ach_error");
    } finally {
      setBusy(false);
    }
  };

  if (error && !data)
    return (
      <div className="inst-panel ach-section" role="alert">
        <p>{t(error)}</p>
        {error === "ach_error" ? (
          <button type="button" className="hud-btn" onClick={load}>
            {t("ach_retry")}
          </button>
        ) : null}
      </div>
    );
  if (!data) return <p className="muted">…</p>;

  const sections = [
    ...GROUPS.map((g) => ({ id: g, title: t(`ach_g_${g}`), items: data.items.filter((x) => x.group === g) })),
    ...LANGS.map((c) => ({ id: c, title: langName(c), items: data.items.filter((x) => x.lang === c) })),
  ].filter((s) => s.items.length);

  return (
    <div className="ach-page">
      <p className="ach-top">
        <strong data-ach-count>{t("ach_of").replace("{0}", String(data.done)).replace("{1}", String(data.total))}</strong>
        <span className="muted">{t("ach_note")}</span>
      </p>
      {error ? <p role="alert">{t(error)}</p> : null}
      {sections.map((s) => (
        <section key={s.id} className="inst-panel ach-section">
          <h3>
            {s.title} · {s.items.filter((x) => x.earned).length} / {s.items.length}
          </h3>
          <AchievementGrid items={s.items} />
        </section>
      ))}
      <section className="inst-panel ach-section">
        <h3>{t("ach_rating")}</h3>
        <label className="ach-join">
          <input
            type="checkbox"
            data-ach-rating
            checked={data.in_rating}
            disabled={busy}
            onChange={(e) => void toggle(e.target.checked)}
          />
          {t("ach_rating_join")}
        </label>
        <p className="muted">{t("ach_rating_about")}</p>
        {leaders?.length ? (
          <ol className="ach-leaders">
            {leaders.map((x) => (
              <li key={x.callsign}>
                <strong>{x.callsign}</strong> · {skinRank(x.rank_name, getLang())} · {x.xp} XP{x.best_cpm ? ` · ${x.best_cpm} ${t("cpm_unit").toLocaleLowerCase()}` : ""} · ★ {x.achievements_done}
              </li>
            ))}
          </ol>
        ) : leaders ? (
          <p className="muted">{t("ach_rating_empty")}</p>
        ) : null}
      </section>
      <section className="inst-panel ach-section">
        <a className="hud-btn" href={DATA_URL} download="star-typing-data.json">
          {t("ach_mydata")}
        </a>
        <p className="muted">{t("ach_mydata_about")}</p>
      </section>
    </div>
  );
}
