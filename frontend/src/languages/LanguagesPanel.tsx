/** Корневая панель «ИНОСТРАННЫЕ ЯЗЫКИ» — селектор языков + под-страницы. */
import { useEffect, useRef, useState } from "react";
import { t } from "../i18n";
import { useRadio } from "../radio/radioStore";
import { setDeepRoute, setZoneScreens } from "../shell/routeStore";
import { isAbortError } from "../shell/requestEpoch";
import { LANGUAGES_PAGES } from "../shell/routes";
import LanguagesOverview from "./LanguagesOverview";
import LanguagesSetsPage from "./LanguagesSetsPage";
import LanguagesScannerPage from "./LanguagesScannerPage";
import LanguagesPracticePage from "./LanguagesPracticePage";
import LanguagesReadingPage from "./LanguagesReadingPage";
import LanguagesReviewPage from "./LanguagesReviewPage";
import LanguagesWarehousePage from "./LanguagesWarehousePage";
import LanguagesBookPage from "./LanguagesBookPage";
import LanguagesLogPage from "./LanguagesLogPage";
import LanguagesSettingsPage from "./LanguagesSettingsPage";
import LanguagesGrammarPage from "./LanguagesGrammarPage";
import type { LangCode, LangPage, LanguagePlugin, LanguageProfile, LanguageProgress } from "./types";
import { fetchLanguages, fetchLanguageProfile } from "./api";

const LANG_LABEL: Record<LangPage, string> = {
  overview: "overview",
  sets: "sets",
  scanner: "scanner",
  practice: "practice",
  reading: "reading",
  review: "review",
  warehouse: "warehouse",
  book: "book",
  log: "log",
  settings: "settings",
  grammar: "grammar",
};

const PAGES: { id: LangPage; labelKey: string }[] = LANGUAGES_PAGES.map((id) => ({
  id,
  labelKey: LANG_LABEL[id],
}));

export const LANG_SURFACE: Record<LangPage, string> = {
  overview: ".lang-overview",
  sets: ".lang-sets",
  scanner: ".lang-scanner",
  practice: ".lang-practice",
  reading: ".lang-reading",
  review: ".lang-review",
  warehouse: ".lang-warehouse",
  book: ".lang-book",
  log: ".lang-log",
  settings: ".lang-settings",
  grammar: ".lang-grammar",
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

const LAST_SCAN_KEY = "st_lang_last_scan";

function readLastScan(): string {
  try {
    return (localStorage.getItem(LAST_SCAN_KEY) || "").trim();
  } catch {
    return "";
  }
}

function writeLastScan(word: string) {
  const w = word.trim();
  if (!w) return;
  try {
    localStorage.setItem(LAST_SCAN_KEY, w);
  } catch {
    /* private mode */
  }
}

export default function LanguagesPanel() {
  const [plugins, setPlugins] = useState<LanguagePlugin[]>([]);
  const [page, setPage] = useState<LangPage>("overview");
  const [currentLang, setCurrentLang] = useState<LangCode | null>(null);
  const [langProfile, setLangProfile] = useState<LanguageProfile | null>(null);
  const [scanQ, setScanQ] = useState(() => readLastScan());
  const [scanSeed, setScanSeed] = useState(() => readLastScan());
  const [scanBack, setScanBack] = useState<LangPage>("sets");
  const [prog, setProg] = useState<LanguageProgress>(STUB_PROG);
  const [settings, setSettings] = useState<LanguageProgress["settings"] | null>(null);
  const [whCount, setWhCount] = useState(0);
  const [_seedHint, setSeedHint] = useState("");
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
  const _seedBusy = useRef(false);

  const onDuck = (on: boolean) => {
    if (duckOnType) setDuck(on);
  };

  // Загрузка списка языков при монтировании
  useEffect(() => {
    let cancelled = false;
    fetchLanguages()
      .then((data) => {
        if (!cancelled) setPlugins(data);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  // При выборе языка — загружаем профиль и прогресс
  useEffect(() => {
    if (!currentLang) {
      setLangProfile(null);
      setProg(STUB_PROG);
      setSettings(null);
      setWhCount(0);
      return;
    }
    let cancelled = false;
    const load = async () => {
      try {
        const profile = await fetchLanguageProfile(currentLang);
        if (!cancelled) setLangProfile(profile);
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
    const meta = PAGES.find((p) => p.id === page);
    setDeepRoute([{ slug: page, label: meta ? t(meta.labelKey) : page }]);
    setZoneScreens("languages", PAGES.map((p) => ({ slug: p.id, label: t(p.labelKey) })));
  }, [page]);

  const rememberScan = (word: string) => {
    const w = word.trim();
    if (!w) return;
    setScanQ(w);
    setScanSeed(w);
    writeLastScan(w);
  };

  const openScanner = (word: string, back?: LangPage) => {
    const w = word.trim();
    setScanBack(back ?? (page === "scanner" ? scanBack : page));
    if (w) rememberScan(w);
    setPage("scanner");
  };

  const go = (name: LangPage) => {
    if (name === "scanner") {
      const last = scanSeed.trim() || scanQ.trim() || readLastScan();
      openScanner(last, page === "scanner" ? scanBack : page);
      return;
    }
    setPage(name);
  };

  const openSets = (setId: string) => {
    setPage("sets");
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
    const q = scanQ.trim() || scanSeed.trim() || readLastScan();
    openScanner(q, page === "scanner" ? scanBack : page);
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

  return (
    <div className="languages" data-lang-page={page} data-testid="lang-panel">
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

      {_seedHint ? <p className="muted lang-seed-hint">{_seedHint}</p> : null}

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

      {currentLang && page === "overview" && langProfile && (
        <LanguagesOverview
          plugin={langProfile}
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

      {currentLang && page === "sets" && langProfile && (
        <LanguagesSetsPage
          lang={currentLang}
          profile={langProfile}
          progress={prog}
          settings={settings}
          onOpenScanner={(w) => openScanner(w, "sets")}
          onStartMission={(id) => startMission({ mode: "random", source: "set", setId: id })}
          onDuck={onDuck}
        />
      )}

      {currentLang && page === "scanner" && langProfile && (
        <LanguagesScannerPage
          lang={currentLang}
          initialQuery={scanSeed}
          _onDuck={onDuck}
          backPage={scanBack}
          onBack={() => go(scanBack || "sets")}
          _onNeighborWord={(w) => rememberScan(w)}
          onStartMission={(mode, word) =>
            startMission({ mode, source: "set", single: word, autoStart: true })
          }
        />
      )}

      {currentLang && page === "practice" && langProfile && (
        <LanguagesPracticePage
          key={missionKey}
          lang={currentLang}
          profile={langProfile}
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

      {currentLang && page === "reading" && langProfile && (
        <LanguagesReadingPage
          lang={currentLang}
          profile={langProfile}
          progress={prog}
          onBack={() => go("overview")}
        />
      )}

      {currentLang && page === "review" && langProfile && (
        <LanguagesReviewPage
          lang={currentLang}
          profile={langProfile}
          progress={prog}
          settings={settings}
          onDuck={onDuck}
        />
      )}

      {currentLang && page === "warehouse" && langProfile && (
        <LanguagesWarehousePage
          lang={currentLang}
          profile={langProfile}
          progress={prog}
          settings={settings}
          onDuck={onDuck}
          onOpenScanner={() => go("scanner")}
          onBack={() => go("overview")}
        />
      )}

      {currentLang && page === "book" && langProfile && (
        <LanguagesBookPage
          lang={currentLang}
          profile={langProfile}
          progress={prog}
          onBack={() => go("overview")}
        />
      )}

      {currentLang && page === "log" && langProfile && (
        <LanguagesLogPage
          lang={currentLang}
          profile={langProfile}
          progress={prog}
          onReviewMistakes={startReview}
          onOpenWord={(w) => openScanner(w, "log")}
          onBack={() => go("overview")}
        />
      )}

      {currentLang && page === "settings" && langProfile && (
        <LanguagesSettingsPage
          lang={currentLang}
          profile={langProfile}
          progress={prog}
          settings={settings}
          onChange={setSettings}
          onBack={() => go("overview")}
        />
      )}

      {currentLang && page === "grammar" && langProfile && (
        <LanguagesGrammarPage
          lang={currentLang}
          profile={langProfile}
          progress={prog}
          settings={settings}
          onBack={() => go("overview")}
        />
      )}
    </div>
  );
}