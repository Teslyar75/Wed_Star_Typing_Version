/** Обзор ИНОСТРАННЫХ ЯЗЫКОВ — сетка карточек DE/FR/ES/IT. */
import { useEffect, useRef, useState } from "react";
import { t } from "../i18n";
import type { LanguagePlugin, LanguageProfile, LanguageProgress, LangCode, LangPage, LanguageOverviewCourse } from "./types";
import { fetchLanguageWordOfDay, fetchLanguageOverview } from "./api";
import { todayRing, ringColorVar, streakText, quickMissionLabel } from "./overviewToday";

type Props =
  | {
      plugins: LanguagePlugin[];
      onSelectLanguage: (lang: LangCode) => void;
      onScanWord: (word: string) => void;
    }
  | {
      plugin: LanguageProfile;
      progress: LanguageProgress;
      settings: LanguageProgress["settings"] | null;
      whCount: number;
      onStartLesson: () => void;
      onQuickMission: () => void;
      onOpenSet: (setId: string) => void;
      onScanWord: (word: string) => void;
      onBack: () => void;
    };

function isGridMode(props: Props): props is { plugins: LanguagePlugin[]; onSelectLanguage: (lang: LangCode) => void; onScanWord: (word: string) => void } {
  return "plugins" in props;
}

function AccRingMini({ pct, sub }: { pct: number; sub: string }) {
  const r = 46;
  const circ = 2 * Math.PI * r;
  const frac = Math.max(0, Math.min(1, pct / 100));
  const col = ringColorVar(pct);
  return (
    <div className="en-ring">
      <div className="en-ring-title">{t("ДНЕВНАЯ ЦЕЛЬ")}</div>
      <svg viewBox="0 0 120 120" className="en-ring-svg" aria-hidden>
        <circle cx="60" cy="60" r={r} fill="none" stroke="color-mix(in srgb, var(--st-cyan) 25%, #061018)" strokeWidth="9" />
        <circle
          cx="60"
          cy="60"
          r={r}
          fill="none"
          stroke={col}
          strokeWidth="5"
          strokeDasharray={`${frac * circ} ${circ}`}
          transform="rotate(-90 60 60)"
        />
        <text x="60" y="56" textAnchor="middle" className="en-ring-pct">
          {pct.toFixed(1)}%
        </text>
        <text x="60" y="74" textAnchor="middle" className="en-ring-sub">
          {sub}
        </text>
      </svg>
    </div>
  );
}

function LanguageCard({ plugin, onSelectLanguage }: { plugin: LanguagePlugin; onSelectLanguage: (lang: LangCode) => void }) {
  return (
    <button
      type="button"
      className="lang-sector tone-ready"
      onClick={() => onSelectLanguage(plugin.code)}
    >
      <div className="lang-sector-flag">{plugin.flag_emoji}</div>
      <div className="lang-sector-code">{plugin.code.toUpperCase()}</div>
      <div className="lang-sector-name">{plugin.name_target}</div>
      <div className="lang-sector-sub">{plugin.name_native}</div>
      <div className="lang-sector-level">{t("beginner")}</div>
    </button>
  );
}

export default function LanguagesOverview(props: Props) {
  const [wod, setWod] = useState<{ word: string; translation: string; example: string; rank: number; pos: string } | null>(null);
  const activeTab = useRef<LangPage>("overview");

  function setActiveTab(tab: LangPage) {
    activeTab.current = tab;
  }

  if (isGridMode(props)) {
    // Режим: выбор языка (сетка 4 карточки)
    return (
      <div className="lang-overview-grid">
        <div className="lang-left-col">
          <aside className="inst-panel lang-today tone-amber">
            <h3>{t("lang_course_today")}</h3>
            <div className="lang-today-body">
              <p className="muted">{t("lang_select_hint")}</p>
            </div>
          </aside>

          <section className="lang-sectors-wrap">
            <h3 className="lang-sec-title">{t("languages")}</h3>
            <div className="lang-groups">
              {props.plugins.map((plugin) => (
                <LanguageCard plugin={plugin} onSelectLanguage={props.onSelectLanguage} />
              ))}
            </div>
          </section>
        </div>

        <div className="lang-right-col">
          <aside className="inst-panel lang-info">
            <h3>{t("lang_info")}</h3>
            <p className="muted">{t("lang_select_prompt")}</p>
          </aside>
        </div>
      </div>
    );
  }

  // Режим: обзор конкретного языка (после выбора)
  const { plugin, progress, settings, onStartLesson, onQuickMission, onOpenSet, onScanWord, onBack } = props;
  const { xp, goal, pct, sub } = todayRing(progress);
  const [course, setCourse] = useState<LanguageOverviewCourse | null>(null);

  // Загрузка обзора курса (due, new_available, streak, best_streak, session_len)
  useEffect(() => {
    let cancelled = false;
    fetchLanguageOverview(plugin.code)
      .then((c) => {
        if (!cancelled) setCourse(c);
      })
      .catch(() => {
        /* ignore */
      });
    return () => {
      cancelled = true;
    };
  }, [plugin.code]);

  // Загрузка "слова дня"
  useEffect(() => {
    let cancelled = false;
    fetchLanguageWordOfDay(plugin.code)
      .then((w) => {
        if (!cancelled) setWod(w);
      })
      .catch(() => {
        /* ignore */
      });
    return () => {
      cancelled = true;
    };
  }, [plugin.code]);

  const speak = (word: string) => {
    if (word) {
      fetch(`/api/tts?text=${encodeURIComponent(word)}&lang=${plugin.code}`, { credentials: "include" });
    }
  };

  return (
    <div className="lang-overview-grid" data-lang-overview={plugin.code}>
      <div className="lang-left-col">
        <button type="button" className="hud-btn muted lang-back-btn" onClick={onBack}>
          ← {t("languages")}
        </button>

        <header className="lang-header">
          <button type="button" className="hud-btn" onClick={onBack}>
            ← {t("languages")}
          </button>
          <div className="lang-header-flag">{plugin.flag}</div>
          <div className="lang-header-name">{plugin.name}</div>
          <div className="lang-header-level">Текущий уровень: Начальный</div>
        </header>

        <div className="lang-tabs">
          <button
            type="button"
            className={`lang-tab ${activeTab.current === "overview" ? "active" : ""}`}
            onClick={() => setActiveTab("overview")}
          >
            {t("overview")}
          </button>
          <button
            type="button"
            className={`lang-tab ${activeTab.current === "sets" ? "active" : ""}`}
            onClick={() => setActiveTab("sets")}
          >
            {t("sets")}
          </button>
          <button
            type="button"
            className={`lang-tab ${activeTab.current === "practice" ? "active" : ""}`}
            onClick={() => setActiveTab("practice")}
          >
            {t("missions")}
          </button>
          <button
            type="button"
            className={`lang-tab ${activeTab.current === "reading" ? "active" : ""}`}
            onClick={() => setActiveTab("reading")}
          >
            {t("reading")}
          </button>
          <button
            type="button"
            className={`lang-tab ${activeTab.current === "review" ? "active" : ""}`}
            onClick={() => setActiveTab("review")}
          >
            {t("review")}
          </button>
          <button
            type="button"
            className={`lang-tab ${activeTab.current === "warehouse" ? "active" : ""}`}
            onClick={() => setActiveTab("warehouse")}
          >
            {t("vocabulary")}
          </button>
          <button
            type="button"
            className={`lang-tab ${activeTab.current === "book" ? "active" : ""}`}
            onClick={() => setActiveTab("book")}
          >
            {t("from_book")}
          </button>
          <button
            type="button"
            className={`lang-tab ${activeTab.current === "log" ? "active" : ""}`}
            onClick={() => setActiveTab("log")}
          >
            {t("journal")}
          </button>
          <button
            type="button"
            className={`lang-tab ${activeTab.current === "settings" ? "active" : ""}`}
            onClick={() => setActiveTab("settings")}
          >
            {t("settings")}
          </button>
          <button
            type="button"
            className={`lang-tab ${activeTab.current === "grammar" ? "active" : ""}`}
            onClick={() => setActiveTab("grammar")}
          >
            {t("grammar")}
          </button>
        </div>

        <aside className="inst-panel lang-today tone-amber">
          <h3>{t("КУРС НА СЕГОДНЯ")}</h3>
          <div className="lang-today-body">
            <AccRingMini pct={pct} sub={sub} />
            <ul className="tele-list lang-today-stats">
              <li className="tele-time">
                <span className="lab">{t("К ПОВТОРЕНИЮ")}</span>
                <strong>{course?.due ?? "—"}</strong>
              </li>
              <li className="tele-ok">
                <span className="lab">{t("НОВЫХ ДОСТУПНО")}</span>
                <strong>{course?.new_available ?? "—"}</strong>
              </li>
              <li className="tele-ok">
                <span className="lab">{t("СЕРИЯ ДНЕЙ / ЛУЧШАЯ")}</span>
                <strong>{streakText(course)}</strong>
              </li>
            </ul>
            <div className="lang-today-acts">
              <button type="button" className="hud-btn amber" onClick={onStartLesson}>
                {t("▶ НАЧАТЬ ЗАНЯТИЕ")}
              </button>
              <button type="button" className="hud-btn" onClick={onQuickMission}>
                {quickMissionLabel(t("БЫСТРАЯ МИССИЯ · {0}"), course?.session_len ?? settings?.session_len)}
              </button>
            </div>
          </div>
        </aside>

        <section className="lang-sectors-wrap">
          <h3 className="lang-sec-title">{t("sectors_sets")}</h3>
          <div className="lang-sectors">
            {plugin.sections.includes("frequency") && plugin.freq_sets?.map((s: any) => (
              <button
                key={s.id}
                type="button"
                className={`lang-sector tone-${s.known >= s.total ? "done" : s.known > 0 ? "ready" : "idle"}`}
                onClick={() => onOpenSet(s.id)}
              >
                <div className="lang-sector-top">
                  <span className="lang-sector-code">{s.short_code || s.id.toUpperCase()}</span>
                  <span className="lang-sector-sub">{s.name_target}</span>
                </div>
                <div className="lang-sector-name">{s.name_en || s.name_target}</div>
                <div className="lang-sector-meta muted">
                  {s.total > 0 ? `${t("know").replace("{0}", String(s.known)).replace("{1}", String(s.total))}` : t("set_thematic")}
                </div>
              </button>
            ))}
            {plugin.sections.includes("cefr") && (
              <button
                type="button"
                className="lang-sector tone-ready"
                onClick={() => onOpenSet("cefr")}
              >
                <div className="lang-sector-top">
                  <span className="lang-sector-code">CEFR</span>
                  <span className="lang-sector-sub">{t("cefr_levels")}</span>
                </div>
                <div className="lang-sector-name">{t("cefr_title")}</div>
                <div className="lang-sector-meta muted">{t("cefr_preparing")}</div>
              </button>
            )}
          </div>
        </section>

        <p className="muted lang-sec-note">{t("sectors_note")}</p>
      </div>

      <div className="lang-right-col">
        <aside className="inst-panel lang-telemetry">
          <h3>{t("pilot_telemetry")}</h3>
          <div className="lang-lvl-row">
            <strong className="lang-lvl">{Math.floor((progress.xp.total || 0) / 300) + 1}</strong>
            <div className="lang-lvl-meta">
              <span className="lab">
                {t("level_meta")
                  .replace("{0}", String(progress.xp.total || 0))
                  .replace("{1}", String(Math.floor((progress.xp.total || 0) / 300) + 2))
                  .replace("{2}", String(Math.max(0, ((Math.floor((progress.xp.total || 0) / 300) + 1) * 300) - (progress.xp.total || 0))))}
              </span>
              <div className="lang-lvl-bar">
                <div style={{ width: `${Math.min(100, ((progress.xp.total || 0) % 300) / 3) }%` }} />
              </div>
            </div>
          </div>
          <div className="lang-learned-block">
            <div className="lab">{t("learned_words")}</div>
            <div className="lang-lvl-bar green">
              <div style={{ width: `${Math.min(100, ((Object.keys(progress.words || {}).length) / Math.max(1, plugin.counts.vocab || 1000)) * 100)}%` }} />
            </div>
            <span className="muted">
              {Object.keys(progress.words || {}).length} / {plugin.counts.vocab || "—"}
            </span>
          </div>
        </aside>

        <aside className="inst-panel lang-wod">
          <h3>{t("word_of_day")}</h3>
          {wod ? (
            <>
              <div className="lang-wod-meta muted">
                #{wod.rank} · {wod.pos}
              </div>
              <div className="lang-wod-word-row">
                <strong className="lang-wod-word">{wod.word}</strong>
                <button type="button" className="hud-btn" onClick={() => speak(wod.word)}>
                  {t("voice")}
                </button>
              </div>
              <p className="lang-wod-def">{wod.translation || wod.example || "—"}</p>
              <button type="button" className="hud-btn" onClick={() => onScanWord(wod.word)}>
                {t("scan")}
              </button>
            </>
          ) : (
            <p className="muted">…</p>
          )}
        </aside>
      </div>
    </div>
  );
}