/** Обзор ИНОСТРАННЫХ ЯЗЫКОВ — сетка карточек DE/FR/ES/IT. */
import { useEffect, useState } from "react";
import { t } from "../i18n";
import type {
  LangCode,
  LanguageCefrLevelsResponse,
  LanguageOverviewCourse,
  LanguagePlugin,
  LanguageProfile,
  LanguageProgress,
} from "./types";
import { fetchLanguageWordOfDay, fetchLanguageOverview, fetchLanguageCefrLevels } from "./api";
import { todayRing, ringColorVar, quickMissionLabel } from "./overviewToday";
import { useGridNav } from "../english/useGridNav";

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

type GridProps = Extract<Props, { plugins: LanguagePlugin[] }>;
type CourseProps = Exclude<Props, GridProps>;

function isGridMode(props: Props): props is GridProps {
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

function LanguageCard({ plugin, selected, onHover, onSelectLanguage }: { plugin: LanguagePlugin; selected?: boolean; onHover?: () => void; onSelectLanguage: (lang: LangCode) => void }) {
  const total = plugin.segments_total ?? 10;
  const filled = Math.max(0, Math.min(total, plugin.segments ?? 0));
  const tone = filled >= total ? "done" : plugin.started ? "ready" : "idle";
  return (
    <button
      type="button"
      className={`lang-sector tone-${tone}${selected ? " is-kbd-selected" : ""}`}
      onMouseEnter={onHover}
      onClick={() => onSelectLanguage(plugin.code)}
      data-lang={plugin.code}
    >
      <div className="lang-sector-top">
        <span className="lang-sector-code">{plugin.code.toUpperCase()}</span>
        <span className="lang-sector-sub">{plugin.name_native}</span>
      </div>
      <div className="lang-sector-name">{plugin.name_target}</div>
      <div className="lang-sector-level">{t("level_label")} {plugin.level || "A1"}</div>
      <div className="lang-sector-bars" aria-hidden>
        {Array.from({ length: total }, (_, i) => (
          <span key={i} className={`lang-sector-bar${i < filled ? " on" : ""}`} />
        ))}
        <b>{Math.round((filled / total) * 100)}%</b>
      </div>
    </button>
  );
}

/** Режим «выбор языка»: сетка карточек (стрелки + Enter как на десктопе). */
function LanguagesGrid(props: GridProps) {
  // порядок карточек — по коду языка, как на десктопе
  const plugins = [...props.plugins].sort((a, b) => a.code.localeCompare(b.code));
  const { index: gridIdx, setIndex: setGridIdx } = useGridNav({
    count: plugins.length,
    cols: Math.max(1, plugins.length),
    enabled: true,
    onActivate: (i) => {
      if (plugins[i]) props.onSelectLanguage(plugins[i].code);
    },
  });

  // Режим: выбор языка (сетка карточек — стрелки + Enter как на десктопе)
  return (
    <div className="lang-overview-grid" data-grid-nav>
      <section className="lang-sectors-wrap">
        <h2 className="lang-page-title">{t("ИНОСТРАННЫЕ ЯЗЫКИ")}</h2>
        <h3 className="lang-sec-title">{t("sectors_sets")}</h3>
        <div className="lang-groups">
          {plugins.map((plugin, idx) => (
            <LanguageCard
              key={plugin.code}
              plugin={plugin}
              selected={idx === gridIdx}
              onHover={() => setGridIdx(idx)}
              onSelectLanguage={props.onSelectLanguage}
            />
          ))}
        </div>
      </section>
    </div>
  );
}

export default function LanguagesOverview(props: Props) {
  if (isGridMode(props)) return <LanguagesGrid {...props} />;
  return <LanguageCourseOverview {...props} />;
}

/** Режим «обзор конкретного языка»: разметка как у английского отсека (EnglishOverview). */
function LanguageCourseOverview(props: CourseProps) {
  const [wod, setWod] = useState<{ word: string; translation: string; example: string; rank: number; pos: string } | null>(null);
  // Режим: обзор конкретного языка (после выбора) — разметка как у английского отсека (EnglishOverview)
  const { plugin, progress, settings, onStartLesson, onQuickMission, onOpenSet, onScanWord } = props;
  const { pct, sub } = todayRing(progress);
  const [course, setCourse] = useState<LanguageOverviewCourse | null>(null);
  /** CEFR-секторы A1–C2: карточки сектора как у английского отсека. */
  const [cefr, setCefr] = useState<LanguageCefrLevelsResponse["levels"]>([]);

  // Уровни CEFR: секторы A1–C2 с числом слов и отметкой «знаю».
  useEffect(() => {
    let cancelled = false;
    fetchLanguageCefrLevels(plugin.code)
      .then((res) => {
        if (!cancelled) setCefr(res.levels ?? []);
      })
      .catch(() => {
        if (!cancelled) setCefr([]);
      });
    return () => {
      cancelled = true;
    };
  }, [plugin.code]);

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

  const levelNum = Math.floor((progress.xp.total || 0) / 300) + 1;
  const xpTotal = progress.xp.total || 0;
  const nextLevelXp = levelNum * 300;
  const xpInLevel = xpTotal % 300;
  const streak = course?.streak ?? 0;
  const bestStreak = course?.best_streak ?? 0;
  const knownWords = Object.keys(progress.words || {}).length;
  const vocabTotal = plugin.counts.vocab || 1000;

  return (
    <div className="lang-overview-grid" data-lang-overview={plugin.code}>
      <div className="lang-left-col">
        {/* Сегодня — как у английского отсека: кольцо, статистика, действия. */}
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
              <li className="tele-streak">
                <span className="lab">{t("СЕРИЯ ДНЕЙ / ЛУЧШАЯ")}</span>
                <strong>{streak} / {bestStreak}</strong>
              </li>
            </ul>
            <div className="lang-today-acts">
              <button type="button" className="hud-btn amber" onClick={onStartLesson}>
                {t("▶ НАЧАТЬ ЗАНЯТИЕ")}
              </button>
              <button type="button" className="hud-btn" onClick={onQuickMission}>
                {quickMissionLabel(t("БЫСТРАЯ МИССИЯ · {0}"), course?.session_len ?? settings?.session_len)}
              </button>
              <button type="button" className="hud-btn" onClick={() => onOpenSet("cefr")}>
                {t("sectors_sets")}
              </button>
            </div>
          </div>
        </aside>

        {/* Секторы CEFR — карточки как у английского отсека (en-sector с spark). */}
        <section className="lang-sectors-wrap">
          <h3 className="lang-sec-title">{t("sectors_sets")}</h3>
          <div className="lang-sectors">
            {cefr.map((level) => {
              const tone = level.total > 0 && level.known >= level.total
                ? "done"
                : level.known > 0
                  ? "ready"
                  : "idle";
              const frac = level.total > 0 ? level.known / level.total : 0;
              const status =
                level.total <= 0 ? t("cefr_preparing") : frac >= 1 ? t("sectors_done") : level.known ? t("sectors_progress") : t("sectors_new");
              return (
                <button
                  key={level.id}
                  type="button"
                  className={`lang-sector tone-${tone}`}
                  data-cefr={level.id}
                  onClick={() => onOpenSet("cefr")}
                >
                  <div className="lang-sector-top">
                    <span className="lang-sector-code">{level.id}</span>
                    <span className="lang-sector-sub">{level.total}</span>
                  </div>
                  <div className="lang-sector-name">{level.title || level.id}</div>
                  <div className="lang-sector-meta muted">
                    {t("en_know").replace("{0}", String(level.known)).replace("{1}", String(level.total))} · {status}
                  </div>
                  <svg className="lang-sector-spark" viewBox="0 0 100 28" aria-hidden>
                    <polyline
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="1.5"
                      points="4,20 20,12 36,18 52,8 68,14 84,6 96,16"
                    />
                  </svg>
                  <div className="lang-sector-bars">
                    {Array.from({ length: 10 }, (_, i) => (
                      <span key={i} className={`lang-sector-bar${i < Math.round(frac * 10) || (level.known > 0 && i === 0) ? " on" : ""}`} />
                    ))}
                  </div>
                </button>
              );
            })}
            {!cefr.length && (
              <p className="muted lang-sector-loading">{t("cefr_preparing")}</p>
            )}
          </div>
          <p className="muted lang-sec-note">{t("sectors_note")}</p>
        </section>
      </div>

      <div className="lang-right-col">
        {/* Телеметрия — как у английского отсека: уровень, серия, изучено. */}
        <aside className="inst-panel lang-telemetry">
          <h3>{t("pilot_telemetry")}</h3>
          <div className="lang-lvl-row">
            <strong className="lang-lvl">{levelNum}</strong>
            <div className="lang-lvl-meta">
              <span className="lab">
                {t("level_meta")
                  .replace("{0}", String(xpTotal))
                  .replace("{1}", String(levelNum + 1))
                  .replace("{2}", String(Math.max(0, nextLevelXp - xpTotal)))}
              </span>
              <div className="lang-lvl-bar">
                <div style={{ width: `${Math.min(100, Math.max(0, (xpInLevel / 300) * 100))}%` }} />
              </div>
            </div>
          </div>
          <div className="lang-streak-block">
            <div className="lab">
              {t("СЕРИЯ ДНЕЙ")} · {streak} {t("en_days")}
            </div>
            <div className="lang-streak-segs">
              {Array.from({ length: 14 }, (_, i) => (
                <span key={i} className={`lang-seg ${i < streak ? "on" : ""}`} />
              ))}
            </div>
          </div>
          <div className="lang-learned-block">
            <div className="lab">{t("learned_words")}</div>
            <div className="lang-lvl-bar green">
              <div style={{ width: `${Math.min(100, (knownWords / Math.max(1, vocabTotal)) * 100)}%` }} />
            </div>
            <span className="muted">
              {knownWords} / {vocabTotal}
            </span>
          </div>
        </aside>

        {/* Слово дня — как у английского отсека. */}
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