/** Корневая панель «ИНОСТРАННЫЕ ЯЗЫКИ» — селектор языков + под-страницы. */
import { useEffect, useState, lazy, Suspense } from "react";
import { t } from "../i18n";
import { useRadio } from "../radio/radioStore";
import { setDeepRoute, setZoneScreens } from "../shell/routeStore";
import { isAbortError } from "../shell/requestEpoch";
import { LANGUAGES_PAGES } from "../shell/routes";
import LanguagesOverview from "./LanguagesOverview";
import LanguagesSetsPage from "./LanguagesSetsPage";
import LanguagesPracticePage from "./LanguagesPracticePage";
import LanguagesReadingPage from "./LanguagesReadingPage";
import LanguagesReviewPage from "./LanguagesReviewPage";
import LanguagesWarehousePage from "./LanguagesWarehousePage";
import LanguagesBookPage from "./LanguagesBookPage";
import LanguagesListsPage from "./LanguagesListsPage";
import LanguagesLogPage from "./LanguagesLogPage";
import LanguagesSettingsPage from "./LanguagesSettingsPage";
import LanguagesGrammarPage from "./LanguagesGrammarPage";
import LessonsPage, { PLUGIN_SECTIONS, type LessonTarget } from "../english/LessonsPage";
const EnglishPanel = lazy(() => import("../english/EnglishPanel"));
import type { LangCode, LangPage, LanguagePlugin, LanguageProfile, LanguageProgress } from "./types";
import { fetchLanguages, fetchLanguageProfile, fetchLanguageProgress, withEnglishCard } from "./api";
import { useMobileModule } from "../mobileModule/mobileModuleStore";
import { LanguagesModeChooser } from "../mobileModule/MobileModuleWidget";

/** Ключи словаря: у английского отсека они с префиксом `en_` — берём те же,
 *  чтобы подписи вкладок читались по-русски, а не сырыми ключами. */
const LANG_LABEL: Record<LangPage, string> = {
  overview: "en_overview",
  lessons: "en_lessons_tab",
  sets: "en_sets_hub",
  practice: "en_missions",
  reading: "en_reading",
  review: "en_systems_check",
  warehouse: "en_warehouse",
  book: "en_from_book_tab",
  lists: "en_lists",
  log: "en_log",
  settings: "en_settings",
  grammar: "en_grammar_tab",
};

const PAGES: { id: LangPage; labelKey: string }[] = LANGUAGES_PAGES.map((id) => ({
  id,
  labelKey: LANG_LABEL[id],
}));

export const LANG_SURFACE: Record<LangPage, string> = {
  overview: ".lang-overview",
  lessons: ".lang-lessons",
  sets: ".lang-sets",
  practice: ".lang-practice",
  reading: ".lang-reading",
  review: ".lang-review",
  warehouse: ".lang-warehouse",
  book: ".lang-book",
  lists: ".lang-lists",
  log: ".lang-log",
  settings: ".lang-settings",
  grammar: ".lang-grammar",
};

const STUB_PROFILE: LanguageProfile = {
  code: "de",
  name: "",
  native_name: "",
  flag: "",
  sections: [],
  counts: { vocab: 0, examples: 0, levels: 0, lessons: 0, drills: 0, tables: 0 },
  glosses: { ru: 0, en: 0 },
};

const STUB_PROG: LanguageProgress = {
  xp: { total: 0, by_day: {} },
  cards: {},
  words: {},
  settings: {
    daily_goal: 30,
    new_per_day: 20,
    reviews_per_day: 50,
    session_len: 10,
    rate: 1,
    speech_strictness: "normal",
    gloss_lang: "ui",
    autoplay: true,
    asr: true,
    self_assess: true,
    reverse: false,
    show_tr: true,
    xp_to_rank: true,
  },
  data: { xp: { total: 0, by_day: {} }, best_streak: 0 },
};

function scanStorageKey(lang: string): string {
  return `st_lang_last_scan:${lang}`;
}

type Props = {
  initialLang?: LangCode | null;
};

function readLastScan(lang: string): string {
  try {
    return (localStorage.getItem(scanStorageKey(lang)) || "").trim();
  } catch {
    return "";
  }
}

function writeLastScan(lang: string, word: string) {
  const w = word.trim();
  if (!w) return;
  try {
    localStorage.setItem(scanStorageKey(lang), w);
  } catch {
    /* private mode */
  }
}

export default function LanguagesPanel({ initialLang = null }: Props) {
  const [plugins, setPlugins] = useState<LanguagePlugin[]>(() => withEnglishCard([], t("english")));
  const [page, setPage] = useState<LangPage>("overview");
  const [setsTab, setSetsTab] = useState<"freq" | "cefr">("freq");
  const [currentLang, setCurrentLang] = useState<LangCode | null>(initialLang);
  useEffect(() => {
    if (initialLang) {
      setCurrentLang(initialLang);
      setPage("overview");
    }
  }, [initialLang]);

  const [langProfile, setLangProfile] = useState<LanguageProfile | null>(null);
  const [scanQ, setScanQ] = useState("");
  const [scanSeed, setScanSeed] = useState("");
  const [scanBack, setScanBack] = useState<LangPage>("sets");
  /** слово пришло извне (поиск в шапке, Лог, Склад…) — держим его выбранным, а не первое из набора */
  const [scanPin, setScanPin] = useState(false);
  const [prog, setProg] = useState<LanguageProgress>(STUB_PROG);
  const [settings, setSettings] = useState<LanguageProgress["settings"] | null>(null);
  const [whCount, setWhCount] = useState(0);
  const [missionLaunch, setMissionLaunch] = useState<{
    mode?: "random" | "speaking" | "reading" | "questions";
    source?: string;
    setId?: string;
    listId?: number;
    single?: string;
    ids?: number[];
    autoStart?: boolean;
  }>({});
  const [missionKey, setMissionKey] = useState(0);
  const setDuck = useRadio((s) => s.setDuck);
  const duckOnType = useRadio((s) => s.duckOnType);

  const onDuck = (on: boolean) => {
    if (duckOnType) setDuck(on);
  };

  const profile = langProfile || STUB_PROFILE;

  // Загрузка списка языков при монтировании
  useEffect(() => {
    let cancelled = false;
    fetchLanguages()
      .then((data) => {
        if (!cancelled) setPlugins(withEnglishCard(data, t("english")));
      })
      .catch(() => {
        if (!cancelled) setPlugins(withEnglishCard([], t("english")));
      });
    return () => {
      cancelled = true;
    };
  }, []);

  // При выборе языка — свой профиль, свой прогресс, своё последнее слово сканера.
  useEffect(() => {
    setLangProfile(null);
    setProg(STUB_PROG);
    setSettings(null);
    setWhCount(0);
    setScanBack("sets");
    setScanPin(false);
    if (!currentLang) return;
    const saved = readLastScan(currentLang);
    setScanQ(saved);
    setScanSeed(saved);
    let cancelled = false;
    const load = async () => {
      try {
        const [profile, progress] = await Promise.all([
          fetchLanguageProfile(currentLang),
          fetchLanguageProgress(currentLang).catch(() => null),
        ]);
        if (!cancelled) {
          setLangProfile(profile);
          if (progress) {
            setProg(progress);
            setSettings(progress.settings);
          }
        }
      } catch (e) {
        if (!isAbortError(e)) console.error(e);
      }
    };
    load();
    return () => {
      cancelled = true;
    };
  }, [currentLang]);

  // Регистрация навигации
  useEffect(() => {
    if (currentLang === "en") return;
    const meta = PAGES.find((p) => p.id === page);
    setDeepRoute([{ slug: page, label: meta ? t(meta.labelKey) : page }]);
    setZoneScreens("languages", PAGES.map((p) => ({ slug: p.id, label: t(p.labelKey) })));
  }, [page, currentLang]);

  const rememberScan = (word: string) => {
    const w = word.trim();
    if (!w || !currentLang) return;
    setScanQ(w);
    setScanSeed(w);
    writeLastScan(currentLang, w);
  };

  /** Сканер больше не отдельная вкладка: слово открывается на едином экране «Наборы» (список слева, сканер справа). */
  const openScanner = (word: string, back?: LangPage) => {
    const w = word.trim() || (currentLang ? readLastScan(currentLang) : "");
    setScanBack(back ?? (page === "sets" ? scanBack : page));
    if (w) rememberScan(w);
    setScanPin(!!w);
    setPage("sets");
  };

  const go = (name: LangPage) => {
    if (name === "sets") {
      setSetsTab("freq");
      setScanBack("sets");
      setScanPin(false);
    }
    setPage(name);
  };

  /** Переход из вкладки «Уроки» в раздел «Стандартного варианта» (как в мобильном модуле). */
  const openLesson = (target: LessonTarget) => {
    if (target === "search") {
      openScanner(currentLang ? readLastScan(currentLang) : "", "lessons");
      return;
    }
    if (target === "warehouse") {
      go("warehouse");
      return;
    }
    if (target === "books") {
      go("book");
      return;
    }
    if (target === "grammar") {
      go("grammar");
      return;
    }
    if (target === "cefr") {
      setSetsTab("cefr");
      setScanBack("sets");
      setScanPin(false);
      setPage("sets");
      return;
    }
    if (target === "frequency") {
      setSetsTab("freq");
      setScanBack("sets");
      setScanPin(false);
      setPage("sets");
      return;
    }
    // verbs/phrasal/word_formation у плагинов нет — на всякий случай открываем наборы.
    setSetsTab("freq");
    setPage("sets");
  };

  const openSets = () => {
    go("sets");
  };

  const startMission = (opts: {
    mode?: "random" | "speaking" | "reading" | "questions";
    source?: string;
    setId?: string;
    listId?: number;
    single?: string;
    ids?: number[];
    autoStart?: boolean;
  }) => {
    if (opts.setId) setMissionLaunch({ ...missionLaunch, setId: opts.setId });
    setMissionLaunch({
      mode: opts.mode || "random",
      source: opts.source || "set",
      setId: opts.setId || missionLaunch.setId,
      listId: opts.listId,
      single: opts.single,
      ids: opts.ids,
      autoStart: opts.autoStart !== false,
    });
    setMissionKey((k) => k + 1);
    setPage("practice");
  };

  const startReview = () => {
    setPage("review");
  };

  const runScan = () => {
    const q = scanQ.trim() || scanSeed.trim() || (currentLang ? readLastScan(currentLang) : "");
    openScanner(q, page === "sets" ? scanBack : page);
  };

  const selectLanguage = (lang: LangCode) => {
    setCurrentLang(lang);
    setPage("overview");
  };

  const backToGrid = () => {
    setCurrentLang(null);
    setPage("overview");
  };

  const navLabel = (id: LangPage, base: string) => {
    if (id === "review" && prog && prog.cards) {
      const due = Object.values(prog.cards).filter((c) => c.due <= Date.now()).length;
      if (due > 0) return `${base} (${due})`;
    }
    if (id === "warehouse" && whCount > 0) return `${base} (${whCount})`;
    return base;
  };

  if (currentLang === "en") {
    return (
      <div className="languages" data-testid="lang-panel" data-lang-page="en">
        <LanguagesModeChooser />
        <button type="button" className="hud-btn" data-lang-nav="grid" onClick={backToGrid}>
          ← {t("languages")}
        </button>
        <button
          type="button"
          className="hud-btn"
          data-lang-mode="mobile"
          title="Открыть MyLingoStar Mobile плавающим окном"
          onClick={() => useMobileModule.getState().openModule()}
        >
          📱 Мобильный модуль
        </button>
        <Suspense fallback={<p className="muted">…</p>}>
          <EnglishPanel />
        </Suspense>
      </div>
    );
  }

  return (
    <div className="languages" data-lang-page={page} data-testid="lang-panel">
      <LanguagesModeChooser />
      <div className="lang-nav-row">
        <div className="bridge-actions lang-nav">
          {currentLang ? (
            <>
              <button
                type="button"
                className="hud-btn"
                onClick={backToGrid}
                data-lang-nav="grid"
              >
                ← {t("languages")}
              </button>
              {PAGES.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  data-lang-nav={p.id}
                  className={`hud-btn ${page === p.id ? "amber" : ""}`}
                  onClick={() => go(p.id)}
                >
                  {navLabel(p.id, t(p.labelKey))}
                </button>
              ))}
            </>
          ) : (
            <span className="muted">{t("choose_language")}</span>
          )}
        <div className="lang-mode-switch" role="group" aria-label="Режим раздела Языки">
          <button type="button" className="hud-btn amber" data-lang-mode="standard" title="Обычный интерфейс раздела «Языки»">
            🖥 Стандартный вариант
          </button>
          <button
            type="button"
            className="hud-btn"
            data-lang-mode="mobile"
            title="Открыть MyLingoStar Mobile плавающим окном"
            onClick={() => useMobileModule.getState().openModule()}
          >
            📱 Мобильный модуль
          </button>
        </div>
        </div>
        {currentLang && (
          <form
            className="lang-scan-form"
            onSubmit={(e) => {
              e.preventDefault();
              runScan();
            }}
          >
            <input
              className="lang-scan-input"
              value={scanQ}
              onChange={(e) => setScanQ(e.target.value)}
              placeholder={t("scan_placeholder")}
              aria-label={t("scan")}
            />
          </form>
        )}
      </div>

      {!currentLang && (
        <LanguagesOverview
          plugins={plugins}
          onSelectLanguage={selectLanguage}
          onScanWord={(w) => {
            // Если язык не выбран, открываем сканер с последним словом
            openScanner(w, "overview");
          }}
        />
      )}

      {currentLang && page === "lessons" && (
        <LessonsPage
          className="lang-lessons"
          sections={langProfile?.sections ?? PLUGIN_SECTIONS}
          onOpen={openLesson}
        />
      )}

      {currentLang && page === "overview" && (langProfile || STUB_PROG) && (
        <LanguagesOverview
          plugin={profile}
          progress={prog}
          settings={settings}
          whCount={whCount}
          onStartLesson={startReview}
          onQuickMission={() => startMission({ mode: "random", source: "set" })}
          onOpenSet={openSets}
          onScanWord={(w) => openScanner(w, "overview")}
          onBack={backToGrid}
        />
      )}

      {currentLang && page === "sets" && (langProfile || STUB_PROG) && (
        <LanguagesSetsPage
          key={currentLang} lang={currentLang}
          profile={profile}
          initialTab={setsTab}
          initialWord={scanSeed}
          pinWord={scanPin}
          onBack={scanBack !== "sets" ? () => go(scanBack) : undefined}
          onWordMission={(mode, word) => startMission({ mode, source: "set", single: word })}
          onStartMission={(id) => startMission({ mode: "random", source: "set", setId: id })}
          onLearnCards={(id) => startMission({ mode: "random", source: "set", setId: id })}
          onDuck={onDuck}
        />
      )}

      {currentLang && page === "practice" && (langProfile || STUB_PROG) && (
        <LanguagesPracticePage
          key={`${currentLang}-${missionKey}`}
          lang={currentLang}
          profile={profile}
          progress={prog}
          settings={settings}
          onDuck={onDuck}
          defaultLen={settings?.session_len ?? 10}
          defaultSet={missionLaunch.setId}
          defaultMode={missionLaunch.mode}
          defaultSource={missionLaunch.source}
          listId={missionLaunch.listId}
          single={missionLaunch.single}
          autoStart={missionLaunch.autoStart}
          onOpenWord={(w) => openScanner(w, "practice")}
          onExitHub={() => {
            setMissionLaunch({});
          }}
        />
      )}

      {currentLang && page === "reading" && (langProfile || STUB_PROG) && (
        <LanguagesReadingPage
          key={currentLang} lang={currentLang}
          profile={profile}
          progress={prog}
          settings={settings}
          onBack={() => go("overview")}
        />
      )}

      {currentLang && page === "review" && (langProfile || STUB_PROG) && (
        <LanguagesReviewPage
          key={currentLang} lang={currentLang}
          profile={profile}
          progress={prog}
          settings={settings}
          onDuck={onDuck}
          onBack={() => go("overview")}
        />
      )}

      {currentLang && page === "warehouse" && (langProfile || STUB_PROG) && (
        <LanguagesWarehousePage
          key={currentLang} lang={currentLang}
          profile={profile}
          progress={prog}
          settings={settings}
          onDuck={onDuck}
          onOpenScanner={(w) => openScanner(w, "warehouse")}
          onBack={() => go("overview")}
        />
      )}

      {currentLang && page === "lists" && (langProfile || STUB_PROG) && (
        <LanguagesListsPage
          key={currentLang}
          code={currentLang}
          onOpenScanner={(w) => openScanner(w, "lists")}
        />
      )}

      {currentLang && page === "book" && (langProfile || STUB_PROG) && (
        <LanguagesBookPage
          key={currentLang} lang={currentLang}
          profile={profile}
          progress={prog}
          onBack={() => go("overview")}
        />
      )}

      {currentLang && page === "log" && (langProfile || STUB_PROG) && (
        <LanguagesLogPage
          key={currentLang} lang={currentLang}
          profile={profile}
          progress={prog}
          onReviewMistakes={startReview}
          onOpenWord={(w) => openScanner(w, "log")}
          onBack={() => go("overview")}
        />
      )}

      {currentLang && page === "settings" && (langProfile || STUB_PROG) && (
        <LanguagesSettingsPage
          key={currentLang} lang={currentLang}
          profile={profile}
          progress={prog}
          settings={settings}
          onChange={setSettings}
          onBack={() => go("overview")}
        />
      )}

      {currentLang && page === "grammar" && (langProfile || STUB_PROG) && (
        <LanguagesGrammarPage
          key={currentLang} lang={currentLang}
          profile={profile}
          progress={prog}
          settings={settings}
          onBack={() => go("overview")}
        />
      )}
    </div>
  );
}