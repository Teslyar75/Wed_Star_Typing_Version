/** Звёздная карта миссий — паритет stamina/screens.MissionsScreen. */
import { useCallback, useEffect, useRef, useState } from "react";
import { usePlace } from "../shell/place";
import { type Drill, missionAccent, missionKeycaps } from "../bridge/MissionRail";
import { t, getLang } from "../i18n";
import { missionTitle } from "../theme/voice";

type Props = {
  onOpenBridge?: () => void;
  onOpenCargo?: () => void;
};

const PASS_ACC = 92;
const PENDING_KEY = "st_pending_drill";
const FREE_KEY = "st_missions_unlock_all";

function Stars({ n }: { n: number }) {
  return <span className="stars">{"★".repeat(n)}{"☆".repeat(Math.max(0, 3 - n))}</span>;
}

export default function MissionsPanel({ onOpenBridge, onOpenCargo }: Props) {
  const [lang, setLang] = useState<"en" | "ru">("en");
  const [drills, setDrills] = useState<Drill[]>([]);
  const [weakKeys, setWeakKeys] = useState<string[]>([]);
  const [hint, setHint] = useState<string | null>(null);
  const [unlockAll, setUnlockAll] = useState(() => localStorage.getItem(FREE_KEY) === "1");

  /** Ответ на прошлую раскладку мог прийти позже новой — такой не показываем. */
  const asked = useRef(0);
  const refresh = useCallback(async () => {
    const n = ++asked.current;
    const q = unlockAll ? `&unlock_all=1` : "";
    const list = await (await fetch(`/api/missions/drills?lang=${lang}${q}`, { credentials: "include" })).json();
    if (n !== asked.current) return;
    setDrills(Array.isArray(list) ? list : []);
    const r = await fetch("/api/missions/key-errors?limit=6", { credentials: "include" });
    if (r.ok) {
      const rows = (await r.json()) as { key: string; rate: number }[];
      setWeakKeys(rows.slice(0, 4).map((x) => x.key));
    } else {
      setWeakKeys([]);
    }
  }, [lang, unlockAll]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const toggleUnlockAll = (on: boolean) => {
    setUnlockAll(on);
    localStorage.setItem(FREE_KEY, on ? "1" : "0");
  };

  const launchDrill = async (d: Drill) => {
    if (!d.unlocked) {
      setHint(t("mission_closed_hint"));
      window.setTimeout(() => setHint(null), 2800);
      return;
    }
    const q = unlockAll ? "?unlock_all=1" : "";
    const r = await fetch(`/api/missions/drills/${d.id}/start${q}`, { method: "POST", credentials: "include" });
    if (!r.ok) {
      setHint(t("mission_closed_hint"));
      window.setTimeout(() => setHint(null), 2800);
      return;
    }
    const j = await r.json();
    sessionStorage.setItem(
      PENDING_KEY,
      JSON.stringify({
        id: j.mission_id,
        text: j.text,
        lang,
        unlockAll,
        num: d.num,
        title: d.title,
        sector: d.sector,
        new: d.new,
        goal: d.goal,
        best_stars: d.best_stars,
      }),
    );
    onOpenBridge?.();
  };

  const [wanted, setWanted] = useState("");
  usePlace("missions", ([lng, id]) => {
    setLang(lng as "en" | "ru");
    setWanted(id ?? "");
  });
  useEffect(() => {
    const d = drills.find((x) => x.id === wanted);
    if (!d) return;
    setWanted("");
    void launchDrill(d);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- запуск один раз, когда карта загрузилась
  }, [drills, wanted]);

  const launchRepair = async () => {
    const r = await fetch("/api/missions/repair/start", {
      method: "POST",
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ lang, weak: weakKeys }),
    });
    if (!r.ok) return;
    const j = await r.json();
    sessionStorage.setItem(
      PENDING_KEY,
      JSON.stringify({
        id: "repair",
        text: j.text,
        lang,
        num: 0,
        title: t("repair_systems"),
        sector: t("repair"),
        new: weakKeys.join(""),
        goal: 0,
        best_stars: 0,
      }),
    );
    onOpenBridge?.();
  };

  return (
    <section className="missions-map">
      <header className="missions-map-head">
        <div>
          <h2 className="route-title">{t("star_map")}</h2>
          <p className="muted missions-blurb">
            {t("mission_blurb").replace("{0}", String(PASS_ACC))}
          </p>
        </div>
        <div className="missions-lang" data-nav-group="missions-lang">
          <button
            type="button"
            className={`hud-btn ${lang === "en" ? "on" : ""}`}
            onClick={() => setLang("en")}
          >
            ENGLISH QWERTY
          </button>
          <button
            type="button"
            className={`hud-btn ${lang === "ru" ? "on" : ""}`}
            onClick={() => setLang("ru")}
          >
            {t("russian_layout")}
          </button>
          <label className="missions-free-access">
            <input
              type="checkbox"
              checked={unlockAll}
              onChange={(e) => toggleUnlockAll(e.target.checked)}
            />
            <span>{t("missions_unlock_all")}</span>
          </label>
        </div>
      </header>

      {hint ? <p className="mission-map-hint">{hint}</p> : null}

      <div className="mission-grid" role="list" data-nav-group="mission-cards">
        {drills.map((d) => {
          const tone = missionAccent(d);
          const caps = missionKeycaps(d);
          return (
            <button
              key={d.id}
              type="button"
              role="listitem"
              className={`mission-card tone-${tone}`}
              aria-disabled={!d.unlocked}
              onClick={() => void launchDrill(d)}
            >
              <div className="mc-top">
                <span className="mc-id">
                  {d.lang.toUpperCase()}-{String(d.num).padStart(2, "0")}
                </span>
                <span className="mc-sector">{d.sector}</span>
              </div>
              <div className="mc-title">{missionTitle(d.num, d.title, getLang())}</div>
              <div className="mc-new muted">
                {d.new ? `${t("new_keys")}: ${/^\d{10}$/.test(d.new) ? "0–9" : d.new.toUpperCase().split("").join(" ")}` : t("all_letters")}
              </div>
              <div className="mc-keys" aria-hidden>
                {caps.map((cap) => (
                  <span key={cap} className="mc-keycap">
                    {cap}
                  </span>
                ))}
              </div>
              <div className="mc-foot">
                <span className="mc-goal">
                  {t("goal_cpm").replace("{0}", String(d.goal))}
                </span>
                {d.unlocked ? (
                  <span className="mc-score">
                    {d.best_cpm ? (
                      <span className="mc-rec muted">{t("record_cpm").replace("{0}", String(Math.round(d.best_cpm)))}</span>
                    ) : null}
                    <Stars n={d.best_stars} />
                  </span>
                ) : (
                  <span className="mc-locked">{t("mission_locked")}</span>
                )}
              </div>
            </button>
          );
        })}
      </div>

      <div className="missions-special">
        <aside className="inst-panel mission-special tone-amber">
          <h3>{t("repair_systems")}</h3>
          <div className="mission-special-body">
            <p className="muted">
              {weakKeys.length
                ? t("weak_keys").replace("{0}", weakKeys.map((k) => `«${k}»`).join("  "))
                : t("repair_need_data")}
            </p>
            <button type="button" className="hud-btn amber" onClick={() => void launchRepair()}>
              ⚙ {t("launch")}
            </button>
          </div>
        </aside>
        <aside className="inst-panel mission-special">
          <h3>{t("cargo_on_board")}</h3>
          <div className="mission-special-body">
            <p className="muted">{t("cargo_hint")}</p>
            <button
              type="button"
              className="hud-btn"
              style={{ color: "var(--st-ok)", borderColor: "color-mix(in srgb, var(--st-ok) 55%, var(--st-line))" }}
              onClick={() => (onOpenCargo ? onOpenCargo() : onOpenBridge?.())}
            >
              ▶ {t("continue")}
            </button>
          </div>
        </aside>
      </div>
    </section>
  );
}
