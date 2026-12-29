/**
 * АНГЛИЙСКИЙ — 11 подвкладок + хаб-связи (см. docs/web/ENGLISH_LINK_MAP.md).
 */
import { PROGRESS_EVENT } from "../mobileModule/moduleBridge";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { t } from "../i18n";
import { useRadio } from "../radio/radioStore";
import { useReadingPos } from "../reading/positionStore";
import { openPlace, usePlace } from "../shell/place";
import { registerGoHandler, setDeepRoute, setZoneScreens } from "../shell/routeStore";
import { isAbortError } from "../shell/requestEpoch";
import type { DrillLaunch } from "../languages/DrillsPage";
import PageGroups, { SettingsGear } from "../languages/PageGroups";
import PathPage from "../languages/PathPage";
import DrillsPage from "../languages/DrillsPage";
import EnglishOverview from "./EnglishOverview";
import FromBookPage from "./FromBookPage";
import GrammarPage from "./GrammarPage";
import ListsPage from "./ListsPage";
import LogPage from "./LogPage";
import MissionsPage from "./MissionsPage";
import PhrasalVerbsPage from "./PhrasalVerbsPage";
import ReviewPage from "./ReviewPage";
import SettingsPage from "./SettingsPage";
import SetsHubPage from "./SetsHubPage";
import WordFormationPage from "./WordFormationPage";
import WarehousePage from "./WarehousePage";
import LessonsPage, { EN_SECTIONS, type LessonTarget } from "./LessonsPage";
import type { EnPage, EnProgress, EnSettings } from "./types";

const EN_LABEL: Record<EnPage, string> = {
  overview: "en_overview",
  lessons: "en_lessons_tab",
  path: "lang_group_path",
  drills: "lang_group_drills",
  sets: "en_sets_hub",
  practice: "en_missions",
  review: "en_systems_check",
  warehouse: "en_warehouse",
  book: "en_from_book_tab",
  grammar: "en_grammar_tab",
  lists: "en_lists",
  log: "en_log",
  settings: "en_settings",
  "phrasal-verbs": "en_phrasal_tab",
  "word-formation": "en_word_formation",
};

/** Порядок верхних вкладок — как на десктопе (stamina/english/screen.py: subpages_for("en")). */
const PAGES: { id: EnPage; labelKey: string }[] = [
  { id: "overview", labelKey: EN_LABEL.overview },
  { id: "lessons", labelKey: EN_LABEL.lessons },
  { id: "path", labelKey: EN_LABEL.path },
  { id: "drills", labelKey: EN_LABEL.drills },
  { id: "sets", labelKey: EN_LABEL.sets },
  { id: "practice", labelKey: EN_LABEL.practice },
  { id: "review", labelKey: EN_LABEL.review },
  { id: "warehouse", labelKey: EN_LABEL.warehouse },
  { id: "book", labelKey: EN_LABEL.book },
  { id: "phrasal-verbs", labelKey: EN_LABEL["phrasal-verbs"] },
  { id: "word-formation", labelKey: EN_LABEL["word-formation"] },
  { id: "grammar", labelKey: EN_LABEL.grammar },
  { id: "lists", labelKey: EN_LABEL.lists },
  { id: "log", labelKey: EN_LABEL.log },
  { id: "settings", labelKey: EN_LABEL.settings },
];

/** Корневые селекторы активной EN-поверхности — скрытая подстраница не должна оставаться в DOM. */
export const EN_SURFACE: Record<EnPage, string> = {
  overview: ".en-overview-grid",
  lessons: ".en-lessons",
  path: ".path-page",
  drills: ".drills-page",
  sets: ".en-starmaps",
  practice: ".en-missions, .en-mission-flight, .en-mission-debrief",
  review: ".en-review",
  warehouse: ".en-warehouse",
  book: ".en-from-book",
  grammar: ".en-grammar",
  lists: ".en-lists",
  log: ".en-log",
  settings: ".en-settings",
  "phrasal-verbs": ".en-phrasal-verbs",
  "word-formation": ".en-wf",
};

export type MissionLaunch = {
  mode?: "random" | "speaking" | "reading" | "questions";
  source?: string;
  setId?: string;
  listId?: number;
  single?: string;
  ids?: number[];
  autoStart?: boolean;
};

/** Как на десктопе: UI сразу, словарь досеивается в фоне мелкими порциями. */
const STUB_PROG: EnProgress = {
  xp: 0,
  rank: "—",
  favorite: 0,
  learned: 0,
  inbox: 0,
  due: 0,
  streak_days: 0,
  best_streak: 0,
  daily_goal: 30,
  xp_today: 0,
  new_available: 20,
  level: 1,
  level_lo: 0,
  level_hi: 100,
  vocab_total: 0,
};

const LAST_SCAN_KEY = "st_en_last_scan";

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

export default function EnglishPanel({ lead }: { lead?: ReactNode } = {}) {
  const textId = useReadingPos((s) => s.textId);
  const sentenceId = useReadingPos((s) => s.sentenceId);
  const [page, setPage] = useState<EnPage>(() => {
    const en = new URLSearchParams(window.location.search).get("en");
    if (en === "sets" || en === "scanner") return "sets";
    if (en === "word_formation") return "word-formation";
    if (en && PAGES.some((p) => p.id === en)) return en as EnPage;
    return "overview";
  });
  const [scanQ, setScanQ] = useState(() => readLastScan());
  /** последнее слово в зоне сканера — вкладка «Сканер» всегда открывает его */
  const [scanSeed, setScanSeed] = useState(() => readLastScan());
  const [scanBack, setScanBack] = useState<EnPage>("sets");
  /** слово пришло извне (сканер из другой вкладки/поиск) — держим его выбранным, а не первое из набора */
  const [scanPin, setScanPin] = useState(false);
  const [missionLaunch, setMissionLaunch] = useState<MissionLaunch>({});
  const [missionKey, setMissionKey] = useState(0);
  const [prog, setProg] = useState<EnProgress>(STUB_PROG);
  const [seedHint, setSeedHint] = useState("");
  const [whCount, setWhCount] = useState(0);
  const [bookReady, setBookReady] = useState(0);
  const [bookTitle, setBookTitle] = useState("");
  const [bookSegments, setBookSegments] = useState(0);
  const [settings, setSettings] = useState<EnSettings | null>(null);
  const [missionSet, setMissionSet] = useState("top-1000");
  const [hubTab, setHubTab] = useState<"std" | "cefr" | "verbs" | "book">("std");
  const setDuck = useRadio((s) => s.setDuck);
  const duckOnType = useRadio((s) => s.duckOnType);
  const seedBusy = useRef(false);

  const onDuck = (on: boolean) => {
    if (duckOnType) setDuck(on);
  };

  // Прогрев Vosk заранее — иначе речь теряется на загрузке модели
  useEffect(() => {
    void import("./asr").then((m) => m.preloadVosk());
  }, []);

  // Фон: досев словаря мелкими пачками (не блокируем вкладку).
  useEffect(() => {
    let cancelled = false;
    let waitTimer: number | undefined;
    const ac = new AbortController();
    const pump = async () => {
      if (seedBusy.current) return;
      seedBusy.current = true;
      try {
        // быстрый старт: одна маленькая порция, чтобы lookup/обзор жили
        const first = await fetch("/api/english/seed?limit=3000&batch=250", {
          method: "POST",
          credentials: "include",
          signal: ac.signal,
        });
        if (cancelled) return;
        if (first.ok) {
          const j = (await first.json()) as { done?: boolean; total?: number };
          if (cancelled) return;
          if (!j.done) {
            setSeedHint(t("en_seed_bg").replace("{0}", String(j.total ?? 0)));
          } else {
            setSeedHint("");
          }
        }
        // дальше — редко и по чуть-чуть, пока вкладка открыта
        while (!cancelled) {
          await new Promise<void>((res) => {
            waitTimer = window.setTimeout(res, 2500);
          });
          if (cancelled) break;
          const r = await fetch("/api/english/seed?limit=20580&batch=200", {
            method: "POST",
            credentials: "include",
            signal: ac.signal,
          });
          if (!r.ok || cancelled) break;
          const j = (await r.json()) as { done?: boolean; total?: number };
          if (cancelled) break;
          if (j.done) {
            setSeedHint("");
            break;
          }
          setSeedHint(t("en_seed_bg").replace("{0}", String(j.total ?? 0)));
        }
      } catch (e) {
        if (isAbortError(e)) return;
      } finally {
        seedBusy.current = false;
      }
    };
    void pump();
    return () => {
      cancelled = true;
      ac.abort();
      if (waitTimer != null) window.clearTimeout(waitTimer);
    };
  }, []);

  const reloadMeta = async (signal?: AbortSignal, keepMission = false) => {
    const alive = () => !signal?.aborted;
    // прогресс — первым и отдельно: UI не ждёт склад/книги
    try {
      const p = await fetch("/api/english/progress", { credentials: "include", signal });
      if (alive() && p.ok) setProg(await p.json());
    } catch (e) {
      if (isAbortError(e) || !alive()) return;
      /* stub уже на экране */
    }
    if (!alive()) return;
    try {
      const s = await fetch("/api/english/settings", { credentials: "include", signal });
      if (alive() && s.ok) {
        const j = (await s.json()) as EnSettings;
        setSettings(j);
        if (j.current_set && !keepMission) setMissionSet(j.current_set);
      }
    } catch (e) {
      if (isAbortError(e) || !alive()) return;
    }
    if (!alive()) return;
    try {
      const wh = await fetch("/api/english/warehouse/cards?state=shelf", { credentials: "include", signal });
      if (alive() && wh.ok) {
        const data = (await wh.json()) as unknown[] | { cards?: unknown[]; counts?: { shelf?: number; today?: number } };
        if (Array.isArray(data)) {
          setWhCount(data.length);
        } else {
          setWhCount(data.counts?.today || data.counts?.shelf || data.cards?.length || 0);
        }
      }
    } catch (e) {
      if (isAbortError(e) || !alive()) return;
    }
    if (!alive()) return;
    try {
      const bk = await fetch("/api/english/book/hub", { credentials: "include", signal });
      if (alive() && bk.ok) {
        const rows = (await bk.json()) as { cards?: number; ready?: number; due?: number }[];
        if (Array.isArray(rows) && alive()) {
          setBookReady(rows.reduce((n, r) => n + (r.due || r.ready || r.cards || 0), 0));
        }
      }
    } catch (e) {
      if (isAbortError(e) || !alive()) return;
    }
  };

  useEffect(() => {
    const ac = new AbortController();
    void reloadMeta(ac.signal);
    return () => ac.abort();
  }, [page]);

  // Прогресс изменился в «Мобильном модуле»: обновить счётчики, не трогая начатую миссию.
  useEffect(() => {
    let ac = new AbortController();
    const on = () => {
      ac.abort();
      ac = new AbortController();
      void reloadMeta(ac.signal, true);
    };
    window.addEventListener(PROGRESS_EVENT, on);
    return () => {
      window.removeEventListener(PROGRESS_EVENT, on);
      ac.abort();
    };
  }, []);

  useEffect(() => {
    if (textId == null) {
      setBookTitle("");
      setBookSegments(0);
      return;
    }
    void (async () => {
      try {
        const shelf = await (await fetch("/api/library", { credentials: "include" })).json();
        const hit = Array.isArray(shelf) ? shelf.find((x: { text_id: number }) => x.text_id === textId) : null;
        if (hit) {
          setBookTitle(hit.title || `#${textId}`);
          setBookSegments(Number(hit.segments) || 0);
          return;
        }
      } catch {
        /* ignore */
      }
      setBookTitle(`#${textId}`);
      setBookSegments(0);
    })();
  }, [textId]);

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

  /** Сканер больше не отдельная вкладка: слово открывается на едином экране «Наборы» (список слева, сканер справа). */
  const openScanner = (word: string, back?: EnPage) => {
    const w = word.trim();
    setScanBack(back ?? (page === "sets" ? scanBack : page));
    if (w) rememberScan(w);
    setScanPin(!!w);
    setHubTab("std");
    setPage("sets");
    void reloadMeta();
  };

  const lastScanWord = () => scanSeed.trim() || scanQ.trim() || readLastScan();

  /** тренажёр, открытый из урока «Пути» */
  const [drill, setDrill] = useState<DrillLaunch | null>(null);
  const openDrill = (x: DrillLaunch) => {
    setDrill(x);
    setPage("drills");
  };

  const go = (name: EnPage) => {
    setDrill(null);
    if (name === "sets") {
      setHubTab("std");
      setScanBack("sets");
      setScanPin(false);
    }
    setPage(name);
    void reloadMeta();
  };

  usePlace("english", ([name, ...rest]) => {
    go(name as EnPage);
    if (rest.length) openPlace(name!, rest);
  });

  useEffect(() => {
    registerGoHandler((slugs) => {
      const id = slugs[0];
      // старая ссылка «scanner» → единый экран «Наборы» с последним словом
      if (id === "scanner") {
        openScanner(lastScanWord(), page === "sets" ? scanBack : page);
        return;
      }
      if (id === "word_formation") {
        go("word-formation");
        return;
      }
      if (id && PAGES.some((p) => p.id === id)) go(id as EnPage);
    });
    return () => registerGoHandler(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- регистрация на mount/смену go
  }, [page, scanSeed, scanQ, scanBack]);

  const openSets = (setId: string) => {
    // «Словообразование» на десктопе — отдельная верхняя вкладка, а не под-вкладка «Наборов».
    if (setId === "word_formation") {
      setPage("word-formation");
      return;
    }
    // Плитки обзора CEFR / Глаголы / Из книги открывают свою вкладку хаба, а не частотную карту.
    if (setId === "cefr" || setId === "verbs" || setId === "book") {
      setHubTab(setId as "cefr" | "verbs" | "book");
    } else {
      setHubTab("std");
      setMissionSet(setId);
    }
    setPage("sets");
  };

  /** Переход из вкладки «Уроки» в раздел «Стандартного варианта» (как в мобильном модуле). */
  const openLesson = (target: LessonTarget) => {
    if (target === "search") {
      openScanner(lastScanWord(), "lessons");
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
    if (target === "verbs") {
      setHubTab("verbs");
      setScanBack("sets");
      setScanPin(false);
      setPage("sets");
      return;
    }
    if (target === "phrasal") {
      go("phrasal-verbs");
      return;
    }
    if (target === "word_formation") {
      go("word-formation");
      return;
    }
    setHubTab(target === "cefr" ? "cefr" : "std");
    setScanBack("sets");
    setScanPin(false);
    setPage("sets");
  };

  const startMission = (opts: MissionLaunch) => {
    if (opts.setId) setMissionSet(opts.setId);
    setMissionLaunch({
      mode: opts.mode || "random",
      source: opts.source || "set",
      setId: opts.setId || missionSet,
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
    openScanner(q, page === "sets" ? scanBack : page);
  };

  const navLabel = (id: EnPage, base: string) => {
    if (id === "review" && prog && prog.due > 0) return `${base} (${prog.due})`;
    if (id === "warehouse" && whCount > 0) return `${base} (${whCount})`;
    if (id === "book" && bookReady > 0) return `${base} (${bookReady})`;
    return base;
  };

  return (
    <div className="english" data-en-page={page} data-testid="en-panel">
      <div className="en-nav-row">
        <PageGroups
          attr="en"
          ids={PAGES.map((p) => p.id)}
          page={page}
          due={prog.due}
          label={(id) => navLabel(id as EnPage, t(EN_LABEL[id as EnPage]))}
          onGo={(id) => go(id as EnPage)}
          lead={lead}
        />
        <form
          className="en-scan-form"
          onSubmit={(e) => {
            e.preventDefault();
            runScan();
          }}
        >
          <input
            className="en-scan-input"
            value={scanQ}
            onChange={(e) => setScanQ(e.target.value)}
            placeholder={t("en_scan_ph")}
            aria-label={t("en_scan")}
          />
        </form>
        <SettingsGear attr="en" page={page} onGo={(id) => go(id as EnPage)} />
      </div>

      {seedHint ? <p className="muted en-seed-hint">{seedHint}</p> : null}

      {page === "overview" && (
        <EnglishOverview
          prog={prog}
          book={
            textId != null
              ? {
                  title: bookTitle || `#${textId}`,
                  meta: t("en_book_meta")
                    .replace("{0}", String(Math.max(0, sentenceId)))
                    .replace("{1}", String(bookSegments || "—")),
                  sample: t("en_book_sample_ready"),
                  hasBook: true,
                }
              : {
                  title: t("en_book_none"),
                  meta: t("en_book_none_hint"),
                  sample: "",
                  hasBook: false,
                }
          }
          onStartLesson={startReview}
          onQuickMission={() => startMission({ mode: "random", source: "set", setId: missionSet })}
          onFromBook={() => go("book")}
          onFormBook={() => go("book")}
          onPracticeBook={() => startMission({ mode: "speaking", source: "book", autoStart: true })}
          onOpenBookSection={() => go("book")}
          onOpenSet={openSets}
          onScanWord={(w) => openScanner(w, "overview")}
        />
      )}

      {page === "lessons" && <LessonsPage sections={EN_SECTIONS} onOpen={openLesson} />}

      {page === "path" && <PathPage code="en" onDrill={openDrill} onDuck={onDuck} />}

      {page === "drills" && <DrillsPage code="en" launch={drill} onDuck={onDuck} />}

      {page === "sets" && (
        <SetsHubPage
          key={hubTab}
          rootClass="en-starmaps"
          initialTab={hubTab}
          currentSet={missionSet}
          onSetChange={setMissionSet}
          onDuck={onDuck}
          ttsRate={settings?.tts_rate ?? 1}
          onPracticeBook={() => startMission({ mode: "speaking", source: "book", autoStart: true })}
          initialWord={scanSeed}
          pinWord={scanPin}
          onBack={scanBack !== "sets" ? () => go(scanBack) : undefined}
          onWordMission={(mode, word) =>
            startMission({ mode, source: "set", setId: missionSet, single: word, autoStart: true })
          }
        />
      )}

      {page === "practice" && (
        <MissionsPage
          key={missionKey}
          onDuck={onDuck}
          ttsRate={settings?.tts_rate ?? 1}
          defaultLen={settings?.mission_len ?? 10}
          defaultSet={missionLaunch.setId || missionSet}
          defaultMode={missionLaunch.mode}
          defaultSource={missionLaunch.source}
          listId={missionLaunch.listId}
          single={missionLaunch.single}
          autoStart={missionLaunch.autoStart}
          asr={settings?.asr !== false}
          onOpenWord={(w) => openScanner(w, "practice")}
          onExitHub={() => {
            setMissionLaunch({});
          }}
        />
      )}

      {page === "review" && (
        <ReviewPage onDuck={onDuck} ttsRate={settings?.tts_rate ?? 1} reverse={settings?.reverse_cards} />
      )}

      {page === "warehouse" && (
        <WarehousePage
          onDuck={onDuck}
          ttsRate={settings?.tts_rate ?? 1}
          defaultGoal={settings?.warehouse_passes ?? 2}
          onOpenScanner={() => openScanner(lastScanWord(), "warehouse")}
        />
      )}

      {page === "book" && (
        <FromBookPage onPractice={() => startMission({ mode: "speaking", source: "book", autoStart: true })} />
      )}

      {page === "grammar" && <GrammarPage />}

      {page === "lists" && (
        <ListsPage
          onOpenScanner={(w) => openScanner(w, "lists")}
          onMissionFromList={(listId) => startMission({ mode: "random", source: "list", listId, autoStart: true })}
          onReviewFromList={() => startReview()}
        />
      )}

      {page === "log" && (
        <LogPage
          onReviewMistakes={startReview}
          onMissionMistakes={() => startMission({ mode: "random", source: "mistakes", autoStart: true })}
          onOpenWord={(w) => openScanner(w, "log")}
        />
      )}

      {page === "settings" && <SettingsPage onChange={setSettings} />}

      {page === "phrasal-verbs" && <PhrasalVerbsPage />}

      {page === "word-formation" && <WordFormationPage onDuck={onDuck} ttsRate={settings?.tts_rate ?? 1} />}
    </div>
  );
}
