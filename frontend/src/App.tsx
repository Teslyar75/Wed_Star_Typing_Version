import { useMt } from "./zen/mtStore";
import { lazy, Suspense, useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import GuideDialog from "./guide/GuideDialog";
import GuideEvents, { bridgeName } from "./guide/GuideEvents";
import { useGuide } from "./guide/guideStore";
import { zoneName, zoneTrigger } from "./guide/zoneTriggers";
import BridgeScreen from "./bridge/BridgeScreen";
import SkinBackground, { bgEngineOf } from "./fx/SkinBackground";
import IdleSlideshow from "./idle/IdleSlideshow";
import HelpDrawer from "./shell/HelpDrawer";
import CommandPalette from "./shell/CommandPalette";
import { bootSkin, useSkin, ALL_SKINS, chooseSkin } from "./theme/skinStore";
import { useKit, zoneGlyph } from "./theme/kit";
import ClassicHeader, { StatusBar } from "./shell/ClassicHeader";
import { skinRank } from "./theme/voice";
import { detectSpaceProfile } from "./fx/canvasBudget";
import { t, setLang, getLang, onLangChange } from "./i18n";
import { setSoundsMuted, soundsMuted } from "./fx/sounds";
import type { Tab } from "./shell/tabs";
import {
  cycleNavZone,
  focusNav,
  handleArrowNav,
  handleEscNav,
  handleTabNav,
  isTextEditTarget,
} from "./shell/keyboardNav";
import { ZONE_ORDER, homeTabForZone, zoneFromDigit, zoneOf, type ZoneId, zoneKey } from "./shell/zones";
import PathCrumbs from "./shell/PathCrumbs";
import CompartmentHeader from "./shell/CompartmentHeader";
import { useUiVariant } from "./shell/uiVariant";
import ExperiencedChrome from "./shell/ExperiencedChrome";
import XpRadio from "./shell/XpRadio";
import type { NavNode } from "./shell/navTree";
import { clearPlace, openPlace } from "./shell/place";
import { xt } from "./shell/xpI18n";
import { isZenithHotkey, useZenith } from "./shell/zenith";
import { ot } from "./orion/orionI18n";
import { WALLPAPER_DIM, wallpaperUrl } from "./shell/altWallpaper";
import FullscreenButton from "./shell/FullscreenButton";
import SlideshowButton from "./idle/SlideshowButton";
import OrionCallButton from "./guide/OrionCallButton";
import MarksCapture from "./orion/MarksCapture";
import { useElementFullscreen } from "./shell/useElementFullscreen";
import { clearDeepRoute } from "./shell/routeStore";
import { COMM_UNREAD_EVENT, type CommCounts } from "./comm/commApi";
import MiniChat, { MiniChatButton } from "./comm/MiniChat";
import RadioMinibar from "./radio/RadioMinibar";
import RadioAudioHost from "./radio/RadioAudioHost";
import MobileModuleWidget from "./mobileModule/MobileModuleWidget";
import PhoneDialog from "./mobileModule/PhoneDialog";
import AchievementToast from "./achievements/AchievementToast";
import TaskNews from "./teacher/TaskNews";
import { OPEN_LOG } from "./teacher/api";
import type { LogPage } from "./flightlog/FlightLogPanel";
import { PROGRESS_EVENT } from "./mobileModule/moduleBridge";
import { useCabin } from "./settings/cabinStore";
import { watchNavStrips } from "./shell/navStrip";
import { installStageFit } from "./shell/stageFit";
import TabErrorBoundary from "./shell/TabErrorBoundary";
import UpdateBanner from "./update/UpdateBanner";

const CockpitEntry = lazy(() => import("./auth/CockpitEntry"));
const AgentWizard = lazy(() => import("./orion/AgentWizard"));
import { useAgentWizard } from "./orion/agentWizardStore";
import { applyImportClient } from "./auth/applyImportClient";
const ASK_CREW_KEY = "st_ask_crew_on_start";

type SpaceProfile = "frost" | "light" | "full";

const LanguagesPanel = lazy(() => import("./languages/LanguagesPanel"));
const SpeedReadPanel = lazy(() => import("./speedread/SpeedReadPanel"));
const MissionsPanel = lazy(() => import("./missions/MissionsPanel"));
const SettingsHub = lazy(() => import("./settings/SettingsHub"));
const CargoPanel = lazy(() => import("./cargo/CargoPanel"));
const FlightLogPanel = lazy(() => import("./flightlog/FlightLogPanel"));
const BridgeSettingsPage = lazy(() => import("./bridge/BridgeSettingsPage"));
const LoungePanel = lazy(() => import("./lounge/LoungePanel"));
const RadioPanel = lazy(() => import("./radio/RadioPanel"));
const ShopPanel = lazy(() => import("./shop/ShopPanel"));
const DocsPanel = lazy(() => import("./docs/DocsPanel"));
const CommPanel = lazy(() => import("./comm/CommPanel"));
const OrionPanel = lazy(() => import("./orion/OrionPanel"));
const LabPanel = lazy(() => import("./lab/LabPanel"));
const TerraformerPanel = lazy(() => import("./terraformer/TerraformerPanel"));

function TabFallback() {
  return <p className="muted">…</p>;
}

function LazyTab({ when, children, label }: { when: boolean; children: ReactNode; label?: string }) {
  if (!when) return null;
  return (
    <TabErrorBoundary label={label}>
      <Suspense fallback={<TabFallback />}>{children}</Suspense>
    </TabErrorBoundary>
  );
}

type PilotChip = { callsign: string; rank?: string; xp?: number; xp_next?: number };

export default function App() {
  const stageRef = useRef<HTMLElement>(null);
  const { fullscreen, toggleFullscreen } = useElementFullscreen(stageRef);
  const [tab, setTabState] = useState<Tab>(() =>
    new URLSearchParams(window.location.search).get("zone") === "languages" ? "languages" : "bridge",
  );
  const [langFocus, setLangFocus] = useState<string | null>(() =>
    new URLSearchParams(window.location.search).get("en") ? "en" : null,
  );
  const [lang, setLangState] = useState(getLang());
  const [helpOpen, setHelpOpen] = useState(false);
  const [cmdOpen, setCmdOpen] = useState(false);
  const [spaceProfile, setSpaceProfile] = useState<SpaceProfile>(() =>
    detectSpaceProfile(localStorage.getItem("st_space_profile")) || "frost",
  );
  const [muted, setMuted] = useState(() => soundsMuted());
  const [pilot, setPilot] = useState<PilotChip | null>(null);
  const [{ unread: commUnread, dm: dmUnread }, setCommUnread] = useState<CommCounts>({ unread: 0, dm: 0 });
  const [crewOpen, setCrewOpen] = useState(false);
  const wizardOpen = useAgentWizard((s) => s.open);
  const [showAch, setShowAch] = useState(0);
  const [logPage, setLogPage] = useState<{ page: LogPage; n: number }>();
  const [, bump] = useState(0);
  const skin = useSkin((s) => s.skin);
  const uiVariant = useUiVariant((s) => s.variant);
  const alt = uiVariant === "alt";
  const experienced = uiVariant === "experienced";
  const zenith = useZenith((s) => s.zenith);
  const xpWorkOpen = useZenith((s) => s.xpWorkOpen);
  const escHint = useZenith((s) => s.escHint);
  const closeXpWork = useZenith((s) => s.closeXpWork);
  const skinGen = useSkin((s) => s.gen);
  const starsOn = useCabin((s) => s.stars);
  /** Окно, которое было открыто до текущего — Backspace возвращает сюда. */
  const prevTabRef = useRef<Tab | null>(null);
  const tabRef = useRef<Tab>(tab);
  const helpRef = useRef(helpOpen);
  const cmdRef = useRef(cmdOpen);
  const crewRef = useRef(crewOpen);
  const topBarScrollRef = useRef<HTMLDivElement | null>(null);
  tabRef.current = tab;
  helpRef.current = helpOpen;
  cmdRef.current = cmdOpen;
  crewRef.current = crewOpen;

  const setTab = useCallback((next: Tab) => {
    /* Справка только по F1/? на уже выбранной вкладке — при смене раздела закрываем. */
    setHelpOpen(false);
    setCmdOpen(false);
    if (next === "english") {
      setLangFocus("en");
      next = "languages";
    }
    setTabState((cur) => {
      if (cur !== next) {
        prevTabRef.current = cur;
        /* смена зоны — сбросить глубокий хвост крошек */
        if (zoneOf(cur) !== zoneOf(next)) clearDeepRoute();
        if (
          next === "bridge" ||
          next === "missions" ||
          next === "cargo" ||
          next === "log" ||
          next === "bridgeSettings"
        ) {
          if (next === "bridge") clearDeepRoute();
        }
      }
      return next;
    });
    if (useUiVariant.getState().variant === "experienced") {
      useZenith.getState().openXpWork();
    }
  }, []);

  useEffect(() => {
    const open = (e: Event) => {
      setLogPage((old) => ({ page: (e as CustomEvent<LogPage>).detail, n: (old?.n ?? 0) + 1 }));
      setTab("log");
    };
    window.addEventListener(OPEN_LOG, open);
    return () => window.removeEventListener(OPEN_LOG, open);
  }, [setTab]);

  /** Пункт ленты «Опытного пилота»: раздел и сразу нужное место внутри него. */
  const openNode = useCallback((node: NavNode) => {
    if (node.act === "skin") {
      const at = ALL_SKINS.findIndex((s) => s.id === useSkin.getState().skin.id);
      chooseSkin(ALL_SKINS[(at + 1) % ALL_SKINS.length]!.id);
      return;
    }
    if (node.act === "shell") {
      useUiVariant.getState().toggleShell();
      return;
    }
    if (node.path && node.tab !== "log") openPlace(node.tab!, node.path);
    else clearPlace();
    if (node.path && node.tab === "log") setLogPage((old) => ({ page: node.path![0] as LogPage, n: (old?.n ?? 0) + 1 }));
    setTab(node.tab!);
  }, [setTab]);

  const setZone = useCallback(
    (zone: ZoneId) => {
      setTab(homeTabForZone(zone));
    },
    [setTab],
  );

  const goPrevWindow = useCallback(() => {
    const prev = prevTabRef.current;
    if (!prev || prev === tabRef.current) return;
    setTab(prev);
  }, [setTab]);

  /* Monkeytype read-only: автосинхронизация при старте (троттлинг 5 мин, 429 — пауза сервера) */
  useEffect(() => {
    void useMt.getState().sync();
  }, []);

  useEffect(() => {
    return installStageFit(() => stageRef.current);
  }, []);

  /* Меню отсеков длиннее экрана: открытый отсек на виду, у краёв видно, что есть ещё. */
  useEffect(() => watchNavStrips());

  /* Колёсико над полосой справа от brand → сдвиг всей полосы (вкладки + XP + радио + кнопки). */
  useEffect(() => {
    const el = topBarScrollRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      const dx = e.deltaX !== 0 ? e.deltaX : e.deltaY;
      if (!dx) return;
      if (el.scrollWidth <= el.clientWidth + 1) return;
      e.preventDefault();
      e.stopPropagation();
      el.scrollLeft += dx;
    };
    el.addEventListener("wheel", onWheel, { passive: false, capture: true });
    return () => el.removeEventListener("wheel", onWheel, { capture: true });
  }, []);

  useEffect(() => {
    window.dispatchEvent(new Event("st-cabin-change"));
  }, [tab]);

  // гид: первый запуск — после входа в кабину (ждёт паузы в наборе)
  const pilotName = pilot?.callsign;
  useEffect(() => {
    window.dispatchEvent(new CustomEvent("st-pilot", { detail: { callsign: pilotName || "guest" } }));
  }, [pilotName]);

  useEffect(() => {
    if (!pilotName) {
      setCommUnread({ unread: 0, dm: 0 });
      return;
    }
    let stop = false;
    const tick = () => {
      void fetch("/api/comm/unread", { credentials: "include" })
        .then((r) => (r.ok ? r.json() : {}))
        .then((d: Partial<CommCounts>) => {
          if (!stop) setCommUnread({ unread: Number(d.unread) || 0, dm: Number(d.dm) || 0 });
        })
        .catch(() => {
          /* гость / сеть — бейдж молчит */
        });
    };
    const onEvt = (e: Event) => {
      if (!stop) setCommUnread((e as CustomEvent<CommCounts>).detail);
    };
    tick();
    const id = window.setInterval(tick, 15000);
    window.addEventListener(COMM_UNREAD_EVENT, onEvt);
    return () => {
      stop = true;
      window.clearInterval(id);
      window.removeEventListener(COMM_UNREAD_EVENT, onEvt);
    };
  }, [pilotName]);
  const bindPilot = useUiVariant((s) => s.bindPilot);
  useEffect(() => bindPilot(pilotName ?? null), [pilotName, bindPilot]);
  const pilotRankRef = useRef<string | undefined>(undefined);
  pilotRankRef.current = pilot?.rank;
  useEffect(() => {
    if (!pilotName || crewOpen || wizardOpen) return; // гид ждёт, пока закроют вход и мастер
    const g = useGuide.getState();
    if (g.pilot !== pilotName) g.setPilot(pilotName);
    g.fire("first_launch", { skin: useSkin.getState().skin.id, onYes: () => setTab("bridge") });
    g.onEntry(pilotRankRef.current, { bridge: bridgeName() }, useSkin.getState().skin.id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pilotName, crewOpen, wizardOpen]);
  // гид G2: первый вход в зону / подстраницу мостика (после first_launch, по общим лимитам)
  useEffect(() => {
    if (!pilotName || crewOpen || wizardOpen) return; // гид ждёт, пока закроют вход и мастер
    const tr = zoneTrigger(tab);
    if (!tr) return;
    const g = useGuide.getState();
    if (g.pilot !== pilotName) return;
    // ждём, пока first_launch не будет показан (он «съедает» мостик и запускает лимит)
    if (!g.st.seen.includes("first_launch") && g.st.id !== "none") return;
    g.fire(tr, { skin: useSkin.getState().skin.id, vars: { zone: zoneName(tab) } });
  }, [tab, pilotName, crewOpen, wizardOpen]);
  const refreshPilot = useCallback(async (applySkin = true): Promise<boolean> => {
    try {
      const me = await fetch("/api/pilots/me", { credentials: "include" });
      if (me.ok) {
        const j = await me.json();
        if (j?.id || j?.callsign) {
          if (applySkin && j.skin) useSkin.getState().setSkin(j.skin);
          setPilot({
            callsign: j.callsign || j.name || t("pilot"),
            rank: j.rank,
            xp: j.xp,
            xp_next: j.xp_next ?? j.xp_to_next,
          });
          return true;
        }
        setPilot(null); // вышли (в том числе из «Мобильного модуля») или вход истёк
      }
    } catch {
      /* guest */
    }
    return false;
  }, []);

  useEffect(() => {
    const onXp = () => {
      void refreshPilot(false);
    };
    window.addEventListener("st-xp", onXp);
    return () => window.removeEventListener("st-xp", onXp);
  }, [refreshPilot]);

  useEffect(() => {
    if (new URLSearchParams(window.location.search).get("crew") === "0") {
      localStorage.setItem(ASK_CREW_KEY, "0");
    }
    bootSkin();
    useCabin.getState().hydrate();
    /* «Живой космос» по умолчанию выключен, как на десктопе. Раньше сайт включал его сам, не спрашивая. */
    if (localStorage.getItem("st_space_v") !== "2") {
      localStorage.setItem("st_space_v", "2");
      setProfile("frost");
    }
    void (async () => {
      const hasPilot = await refreshPilot();
      if (!hasPilot && localStorage.getItem(ASK_CREW_KEY) !== "0") {
        setCrewOpen(true);
      }
    })();
    return onLangChange(() => {
      setLangState(getLang());
      bump((x) => x + 1);
    });
  }, [refreshPilot]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      /* Только явный F1 или Shift+/ (?). Не открывать при смене вкладок. */
      if (e.key === "F1" && !e.ctrlKey && !e.metaKey && !e.altKey) {
        if (isTextEditTarget(e.target)) return;
        e.preventDefault();
        e.stopPropagation();
        setHelpOpen((v) => !v);
        return;
      }
      if (e.key === "?" && !e.ctrlKey && !e.metaKey && !e.altKey) {
        if (isTextEditTarget(e.target)) return;
        /* Не путать с другими клавишами раскладки — только литерал «?» */
        e.preventDefault();
        setHelpOpen((v) => !v);
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setCmdOpen((v) => !v);
      }
      /* Ctrl+1…9 / Ctrl+0(lab) — зоны (FIXED_HOTKEYS) */
      if ((e.ctrlKey || e.metaKey) && !e.altKey && /^[0-9]$/.test(e.key)) {
        const next = zoneFromDigit(e.key);
        if (!next) return;
        if (isTextEditTarget(e.target)) return;
        e.preventDefault();
        setZone(next);
        window.requestAnimationFrame(() => {
          const tabEl = document.querySelector<HTMLElement>(`.nav-tab[data-zone="${next}"]`);
          if (tabEl) focusNav(tabEl);
        });
        return;
      }
      /* F6 — цикл шапка ↔ контент */
      if (e.key === "F6" && !e.ctrlKey && !e.metaKey && !e.altKey) {
        if (isTextEditTarget(e.target)) return;
        e.preventDefault();
        cycleNavZone();
        return;
      }
      /* Tab / Shift+Tab — как десктоп keynav (меню зон ↔ кнопки) */
      if (handleTabNav(e)) return;
      if (handleArrowNav(e)) return;
      if (e.key === "Escape") {
        const onHud = handleEscNav(e);
        setHelpOpen(false);
        setCmdOpen(false);
        if (crewRef.current) setCrewOpen(false);
        if (onHud) return;
      }
      if (e.key === "Backspace" && !e.ctrlKey && !e.metaKey && !e.altKey) {
        if (helpRef.current || cmdRef.current || crewRef.current) return;
        if (isTextEditTarget(e.target)) return;
        if (!prevTabRef.current || prevTabRef.current === tabRef.current) return;
        e.preventDefault();
        goPrevWindow();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [goPrevWindow, setTab]);

  /* При входе в «Опытный пилот» стартуем с чистого вида космоса; при выходе сбрасываем зенит. */
  useEffect(() => {
    if (uiVariant === "experienced") {
      useZenith.getState().closeXpWork();
    } else {
      useZenith.getState().exitZenith();
    }
  }, [uiVariant]);

  /* Общий зенит (Ctrl+O) и двойной Esc (выход из зенита / сворачивание окна Опытного пилота). */
  useEffect(() => {
    const onZenKey = (e: KeyboardEvent) => {
      if (helpRef.current || cmdRef.current || crewRef.current) return;
      if (isZenithHotkey(e)) {
        const tgt = e.target as HTMLElement | null;
        if (tgt && ["INPUT", "TEXTAREA", "SELECT"].includes(tgt.tagName) && !tgt.classList.contains("ghost-input")) {
          return;
        }
        e.preventDefault();
        e.stopPropagation();
        const st = useZenith.getState();
        if (useUiVariant.getState().variant === "experienced" && !st.xpWorkOpen) {
          st.openXpWork();
          st.enterZenith();
        } else {
          st.toggleZenith();
        }
        return;
      }
      if (e.key === "Escape") {
        const res = useZenith.getState().tapEscape(useUiVariant.getState().variant === "experienced");
        if (res === "closed_zenith" || res === "closed_work") {
          e.preventDefault();
          e.stopPropagation();
        }
      }
    };
    window.addEventListener("keydown", onZenKey);
    return () => window.removeEventListener("keydown", onZenKey);
  }, []);


  const toggleSound = () => {
    setMuted(!muted);
    setSoundsMuted(!muted);
  };
  /* F8: меню отсеков значками или с подписями — как nav_collapsed десктопа */
  const [navOpen, setNavOpen] = useState(() => localStorage.getItem("st_nav_open") === "1");
  const toggleNav = useCallback(() => {
    setNavOpen((v) => {
      localStorage.setItem("st_nav_open", v ? "0" : "1");
      return !v;
    });
  }, []);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.altKey || e.metaKey) return;
      if (e.key === "F10") {
        e.preventDefault();             // надеть или снять оболочку «Опытный пилот», как на десктопе
        useUiVariant.getState().toggleShell();
        return;
      }
      if (e.key !== "F8") return;
      e.preventDefault();
      toggleNav();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [toggleNav]);

  const switchLang = (code: string) => {
    setLang(code);
    setLangState(code);
    bump((x) => x + 1);
  };

  const setProfile = (p: SpaceProfile) => {
    setSpaceProfile(p);
    localStorage.setItem("st_space_profile", p);
  };

  const zoneLabel = (id: ZoneId): string => {
    if (id === "orion") return ot("zone");
    return t(id);
  };
  const zoneTabs: { id: ZoneId; label: string }[] = ZONE_ORDER.map((id) => ({
    id,
    label: zoneLabel(id),
  }));


  const activeZone = zoneOf(tab);
  const kitNav = useKit("nav");
  const classic = !alt && !experienced;
  const navSide = classic ? kitNav : "top";
  const icons = classic && !navOpen;
  const wallUrl = alt ? wallpaperUrl(skin.id, activeZone) : null;

  /* где меню отсеков, решает мир скина: сверху, столбцом слева или снизу (cockpit.py _build_classic_chrome) */
  const zonesNav = (
    <nav
      className={`top-nav nav-${navSide} ${icons ? "nav-icons" : ""}`}
      aria-label="zones"
      role="tablist"
      data-nav-group="tabs"
    >
      {zoneTabs.map((x) => (
        <button
          key={x.id}
          type="button"
          aria-label={x.label}
          role="tab"
          data-zone={x.id}
          data-tab={x.id}
          data-nav-menu="1"
          aria-selected={activeZone === x.id}
          className={`nav-tab ${activeZone === x.id ? "on" : ""} ${x.id === "comm" && commUnread > 0 && activeZone !== "comm" ? "unread" : ""}`}
          data-comm-unread={x.id === "comm" ? String(commUnread) : undefined}
          onClick={() => setZone(x.id)}
        >
          {classic ? <i aria-hidden>{zoneGlyph(skin.id, x.id)}</i> : null}
          <span>{x.label}{icons && zoneKey(x.id) ? ` · Ctrl+${zoneKey(x.id)}` : ""}</span>
        </button>
      ))}
    </nav>
  );

  return (
    <div className={`cockpit cockpit-desktop ${experienced ? "is-experienced" : ""} ${zenith ? "is-zenith" : ""}`} data-skin={skin.id} data-nav={classic ? navSide : undefined} data-nav-open={classic && navOpen ? "1" : undefined}>
      <MarksCapture tab={tab} />
      {starsOn && spaceProfile !== "frost" && (
        <div
          className={`space-bg space-bg-${spaceProfile} skin-bg skin-bg-${bgEngineOf(skin)}`}
          aria-hidden
          key={`bg-${skin.id}-${skinGen}`}
        >
          <SkinBackground
            key={`skin-bg-${skin.id}-${skinGen}-${spaceProfile}`}
            skin={skin}
            profile={spaceProfile}
          />
        </div>
      )}

      {wallUrl ? (
        <div
          className="alt-wallpaper"
          data-testid="alt-wallpaper"
          data-zone={activeZone}
          aria-hidden
          style={{ backgroundImage: `linear-gradient(rgba(0,0,0,${WALLPAPER_DIM}), rgba(0,0,0,${WALLPAPER_DIM})), url(${wallUrl})` }}
        />
      ) : null}

      <UpdateBanner
        onOpenSettings={() => {
          setTab("settings");
        }}
      />

      {experienced ? (
        <ExperiencedChrome
          skinId={skin.id}
          activeTab={tab}
          workOpen={xpWorkOpen}
          onOpen={openNode}
          onOpenZone={(zone) => {
            clearPlace();
            setZone(zone);
          }}
          onCloseWork={closeXpWork}
        />
      ) : null}
      {experienced && !zenith ? <XpRadio skinId={skin.id} small={xpWorkOpen} onOpen={() => setTab("radio")} /> : null}
      {experienced && !xpWorkOpen ? (
        <button type="button" className="hud-btn xp-screen-btn" onClick={() => {
          if (document.fullscreenElement) void document.exitFullscreen();
          else void document.documentElement.requestFullscreen?.().catch(() => undefined);
        }}>
          {xt("screen")}
        </button>
      ) : null}

      {classic ? (
        <ClassicHeader
          tab={tab}
          onJump={setTab}
          navOpen={navOpen}
          onNav={toggleNav}
          nav={icons && navSide !== "left" ? zonesNav : null}
          radio={<RadioMinibar onOpen={() => setTab("radio")} />}
          orion={<OrionCallButton />}
          more={
            <>
              <button type="button" className="hud-btn" onClick={() => setHelpOpen((v) => !v)}>
                ? {t("help")} · F1
              </button>
              <SlideshowButton />
              {fullscreen ? null : <FullscreenButton fullscreen={fullscreen} onToggle={toggleFullscreen} />}
              <button type="button" className={`hud-btn ${muted ? "" : "on"}`} onClick={toggleSound}>
                ♪ {muted ? t("sound_off") : t("sound_on")}
              </button>
            </>
          }
          pilot={
            <>
              {pilot ? (
                <button type="button" className="pilot-chip" onClick={() => setCrewOpen(true)}>
                  <strong>{pilot.callsign}</strong>
                  {pilot.rank ? <span>★ {skinRank(pilot.rank, getLang())}</span> : null}
                  {pilot.xp != null ? <span className="xp">{pilot.xp}{pilot.xp_next != null ? ` / ${pilot.xp_next}` : ""} XP</span> : null}
                </button>
              ) : (
                <button type="button" className="hud-btn" onClick={() => setCrewOpen(true)}>
                  {t("crew")}
                </button>
              )}
              {pilotName ? <MiniChatButton unread={dmUnread} /> : null}
            </>
          }
        />
      ) : null}
      {alt ? (
      <header className="top-bar" data-nav-zone="chrome">
        <div className="brand">
          <div className="brand-title">★ STAR TYPING</div>
          <div className="brand-sub">{t("console_sub")}</div>
        </div>
        <div
          ref={topBarScrollRef}
          className="top-bar-scroll"
          title={t("nav_wheel_hint")}
        >
          <div className="top-bar-scroll-inner">
            {zonesNav}
            <div className="top-right" data-nav-group="chrome-tools">
              {pilotName ? <MiniChatButton unread={dmUnread} /> : null}
              {pilot ? (
                <button type="button" className="pilot-chip" onClick={() => setCrewOpen(true)}>
                  <strong>{pilot.callsign}</strong>
                  {pilot.rank ? <span className="muted"> · {skinRank(pilot.rank, getLang())}</span> : null}
                  {pilot.xp != null ? (
                    <span className="xp">
                      {" "}
                      ★ {pilot.xp}
                      {pilot.xp_next != null ? ` / ${pilot.xp_next}` : ""} XP
                    </span>
                  ) : null}
                </button>
              ) : (
                <button type="button" className="hud-btn" onClick={() => setCrewOpen(true)}>
                  {t("crew")}
                </button>
              )}
              <RadioMinibar onOpen={() => setTab("radio")} />
              <button
                type="button"
                className="hud-btn hud-btn-icon amber"
                onClick={() => setHelpOpen((v) => !v)}
                title="F1"
                aria-label="F1"
              >
                ?
              </button>
              <button
                type="button"
                className={`hud-btn hud-btn-icon ${muted ? "" : "on"}`}
                onClick={toggleSound}
                title={muted ? t("sound_off") : t("sound_on")}
                aria-label={muted ? t("sound_off") : t("sound_on")}
              >
                {muted ? "♪̸" : "♪"}
              </button>
            </div>
          </div>
        </div>
      </header>
      ) : null}
      {alt && !fullscreen ? (
        <div className={`chrome-under-bar ${alt ? "alt" : ""}`}>
          {alt ? <CompartmentHeader tab={tab} onJump={setTab} /> : <PathCrumbs tab={tab} onJump={setTab} />}
          <div className="chrome-under-actions" data-nav-group="chrome-actions">
            <OrionCallButton />
            <SlideshowButton />
            <FullscreenButton fullscreen={fullscreen} onToggle={toggleFullscreen} />
          </div>
        </div>
      ) : null}
      {classic && (navOpen || navSide === "left") ? zonesNav : null}
      <RadioAudioHost />
      <MobileModuleWidget
        callsign={pilotName ?? null}
        onPilotChanged={() => {
          void refreshPilot().then(() => window.dispatchEvent(new Event(PROGRESS_EVENT)));
        }}
      />
      <MobileModuleWidget module="radio" callsign={pilotName ?? null} />
      <MobileModuleWidget module="player" callsign={pilotName ?? null} />
      <MobileModuleWidget module="reader" callsign={pilotName ?? null} />
      <MobileModuleWidget module="courses" callsign={pilotName ?? null} />
      <PhoneDialog />


      <main
        ref={stageRef}
        className={`stage ${fullscreen ? "is-fs" : ""} ${experienced ? (xpWorkOpen ? "xp-work-open" : "xp-work-closed") : ""}`}
        data-nav-zone="stage"
        data-nav-group="stage"
        tabIndex={-1}
      >
        {fullscreen ? (
          <div className="chrome-under-bar stage-fs-bar">
            {alt ? <CompartmentHeader tab={tab} onJump={setTab} /> : <PathCrumbs tab={tab} onJump={setTab} />}
            <div className="chrome-under-actions" data-nav-group="chrome-actions">
              <OrionCallButton />
              <SlideshowButton />
              <FullscreenButton fullscreen={fullscreen} onToggle={toggleFullscreen} />
            </div>
          </div>
        ) : null}
        {tab === "bridge" && <BridgeScreen />}
        <LazyTab when={tab === "missions"}>
          <MissionsPanel onOpenBridge={() => setTab("bridge")} onOpenCargo={() => setTab("cargo")} />
        </LazyTab>
        <LazyTab when={tab === "cargo"}>
          <CargoPanel onOpenBridge={() => setTab("bridge")} />
        </LazyTab>
        <LazyTab when={tab === "log"}>
          <FlightLogPanel onOpenBridge={() => setTab("bridge")} onOpenHonor={() => setTab("settings")} achievements={showAch} open={logPage} />
        </LazyTab>
        <LazyTab when={tab === "bridgeSettings"}>
          <BridgeSettingsPage />
        </LazyTab>
        <LazyTab when={tab === "languages"}>
          {/* новый язык интерфейса — карточки перечитываются с переводом на нём */}
          <LanguagesPanel key={lang} initialLang={langFocus === "en" ? "en" : langFocus as "de" | "en" | "fr" | "es" | "it" | null} />
        </LazyTab>
        <LazyTab when={tab === "speedread"}>
          <SpeedReadPanel onOpenBridge={() => setTab("bridge")} />
        </LazyTab>
        <LazyTab when={tab === "lounge"}>
          <LoungePanel />
        </LazyTab>
        <LazyTab when={tab === "radio"}>
          <RadioPanel />
        </LazyTab>
        <LazyTab when={tab === "comm"}>
          <CommPanel />
        </LazyTab>
        <LazyTab when={tab === "docs"}>
          <DocsPanel />
        </LazyTab>
        <LazyTab when={tab === "orion"}>
          <OrionPanel />
        </LazyTab>
        <LazyTab when={tab === "lab"}>
          <LabPanel />
        </LazyTab>
        <LazyTab when={tab === "terraformer"}>
          <TerraformerPanel />
        </LazyTab>
        <LazyTab when={tab === "shop"}>
          <ShopPanel />
        </LazyTab>
        <LazyTab when={tab === "settings"}>
          <SettingsHub
            spaceProfile={spaceProfile}
            onSpaceProfile={setProfile}
            lang={lang}
            onLang={switchLang}
            onGuideReplay={() => {
              setTab("bridge");
              useGuide.getState().fire("first_launch", { skin: useSkin.getState().skin.id, onYes: () => setTab("bridge") });
            }}
          />
        </LazyTab>
      </main>

      {classic ? <StatusBar /> : null}

      <HelpDrawer
        tab={tab}
        open={helpOpen}
        onClose={() => setHelpOpen(false)}
        onFullHelp={() => setTab("settings")}
      />
      {escHint ? <div className="zenith-esc-toast" role="status">{escHint}</div> : null}
      <AchievementToast
        pilot={pilotName}
        tab={tab}
        onOpen={() => {
          setShowAch((n) => n + 1);
          setTab("log");
        }}
      />
      <TaskNews pilot={pilotName} />
      {pilotName ? <MiniChat key={pilotName} pilot={pilotName} /> : null}
      {pilotName && experienced ? <MiniChatButton unread={dmUnread} floating /> : null}
      <IdleSlideshow />
            <GuideDialog />
      <GuideEvents />
      <CommandPalette open={cmdOpen} onClose={() => setCmdOpen(false)} onJump={(x) => setTab(x as Tab)} />

      {crewOpen ? (
        <div className="crew-overlay-host" role="dialog" aria-modal="true" aria-label={t("crew")}>
          <Suspense fallback={<p className="muted">…</p>}>
            <CockpitEntry
              mode="gate"
              onEntered={(p) => {
                setPilot({ callsign: p.callsign, rank: p.rank, xp: p.xp, xp_next: p.xp_next });
                if (p.skin) useSkin.getState().setSkin(p.skin);
                setCrewOpen(false);
              }}
              onImportedClient={applyImportClient}
              onExit={() => setCrewOpen(false)}
            />
          </Suspense>
        </div>
      ) : null}
      {wizardOpen ? (
        <Suspense fallback={null}>
          <AgentWizard pilot={pilotName ?? ""} onLogin={() => setCrewOpen(true)} />
        </Suspense>
      ) : null}
    </div>
  );
}
