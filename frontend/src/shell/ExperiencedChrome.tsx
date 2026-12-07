/**
 * Хром режима «Опытный пилот» (порт stamina/ui/experienced.py):
 * - Полноэкранное слайдшоу космических обоев (crossfade каждые 25 сек)
 * - Верхняя лента чёрточек (зоны + «Домой» свернуть окно)
 * - Правая лента чёрточек (экраны/подразделы просматриваемой зоны)
 * - Клавиатура на пустом экране: ← → зоны, ↑ ↓ экраны, Enter открыть
 */
import { useEffect, useMemo, useState } from "react";
import { t } from "../i18n";
import { screensForTab } from "./compartments";
import type { Tab } from "./tabs";
import { homeTabForZone, ZONE_ORDER, zoneOf, type ZoneId } from "./zones";
import "./experienced.css";

const SLIDE_INTERVAL_MS = 25000;

function slidesForSkin(skinId: string): string[] {
  const prof = skinId === "steampunk" ? "steampunk" : "starship";
  /* Без lounge.jpg в starship — только космос и капитанские виды (как _core_wallpapers) */
  const files =
    prof === "starship"
      ? ["bridge.jpg", "orion.jpg", "speedread.jpg", "english.jpg", "radio.jpg", "settings.jpg"]
      : ["bridge.jpg", "orion.jpg", "speedread.jpg", "english.jpg", "radio.jpg", "settings.jpg"];
  return files.map((f) => `/alt_wallpapers/${prof}/${f}`);
}

type Props = {
  skinId: string;
  activeTab: Tab;
  workOpen: boolean;
  onOpenTab: (tab: Tab) => void;
  onCloseWork: () => void;
  onOpenHelp: () => void;
  onOpenCrew: () => void;
  onToggleZenith: () => void;
};

type SideItem =
  | { id: string; label: string; kind: "tab"; tab: Tab }
  | { id: string; label: string; kind: "action"; run: () => void };

export default function ExperiencedChrome({
  skinId,
  activeTab,
  workOpen,
  onOpenTab,
  onCloseWork,
  onOpenHelp,
  onOpenCrew,
  onToggleZenith,
}: Props) {
  const slides = useMemo(() => slidesForSkin(skinId), [skinId]);
  const [slideIdx, setSlideIdx] = useState(0);
  const [hoverZone, setHoverZone] = useState<ZoneId | "home" | null>(null);
  const [previewZone, setPreviewZone] = useState<ZoneId>(() => zoneOf(activeTab));
  const [hoverSide, setHoverSide] = useState<string | null>(null);
  const [kbdSideIdx, setKbdSideIdx] = useState(0);

  useEffect(() => {
    setSlideIdx(0);
  }, [skinId]);

  useEffect(() => {
    const id = setInterval(() => {
      setSlideIdx((i) => (i + 1) % slides.length);
    }, SLIDE_INTERVAL_MS);
    return () => clearInterval(id);
  }, [slides.length]);

  useEffect(() => {
    if (workOpen) setPreviewZone(zoneOf(activeTab));
  }, [activeTab, workOpen]);

  const sideItems = useMemo<SideItem[]>(() => {
    const homeTab = homeTabForZone(previewZone);
    const screens = screensForTab(homeTab);
    const items: SideItem[] = screens.map((s) => ({
      id: `tab:${s.tab}`,
      label: t(s.labelKey),
      kind: "tab",
      tab: s.tab,
    }));
    items.push(
      { id: "act:zenith", label: `${t("fullscreen")} (Ctrl+O)`, kind: "action", run: onToggleZenith },
      { id: "act:crew", label: t("crew"), kind: "action", run: onOpenCrew },
      { id: "act:help", label: `${t("help")} (F1)`, kind: "action", run: onOpenHelp },
    );
    return items;
  }, [onOpenCrew, onOpenHelp, onToggleZenith, previewZone]);

  useEffect(() => {
    setKbdSideIdx(0);
  }, [previewZone]);

  /* На пустом экране Опытного пилота: ←→ по верхним чёрточкам, ↑↓ по правым, Enter открыть */
  useEffect(() => {
    if (workOpen) return;
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName)) return;
      if (document.querySelector(".help-modal, .cmd-palette-overlay, .crew-overlay-host")) return;

      if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
        e.preventDefault();
        const cur = ZONE_ORDER.indexOf(previewZone);
        const next = (cur + (e.key === "ArrowRight" ? 1 : ZONE_ORDER.length - 1)) % ZONE_ORDER.length;
        const z = ZONE_ORDER[next]!;
        setPreviewZone(z);
        setHoverZone(z);
        setHoverSide(null);
      } else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        e.preventDefault();
        const next = (kbdSideIdx + (e.key === "ArrowDown" ? 1 : sideItems.length - 1)) % sideItems.length;
        setKbdSideIdx(next);
        setHoverSide(sideItems[next]?.id ?? null);
      } else if (e.key === "Enter") {
        e.preventDefault();
        const item = sideItems[kbdSideIdx];
        if (item?.kind === "tab") onOpenTab(item.tab);
        else if (item?.kind === "action") item.run();
        else onOpenTab(homeTabForZone(previewZone));
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [kbdSideIdx, onOpenTab, previewZone, sideItems, workOpen]);

  const activeZone = zoneOf(activeTab);

  return (
    <>
      <div className="xp-bg" aria-hidden data-testid="xp-slideshow">
        {slides.map((url, idx) => (
          <div
            key={url}
            className={`xp-bg-slide ${idx === slideIdx ? "on" : ""}`}
            style={{ backgroundImage: `url(${url})` }}
          />
        ))}
        <div className="xp-bg-scrim" />
      </div>

      <nav className="xp-top-ribbon" aria-label="Experienced pilot zones" data-testid="xp-top-ribbon">
        <button
          type="button"
          className={`xp-dash-btn home ${!workOpen ? "active" : ""}`}
          aria-label="Домой (космос)"
          onMouseEnter={() => setHoverZone("home")}
          onMouseLeave={() => setHoverZone(null)}
          onFocus={() => setHoverZone("home")}
          onBlur={() => setHoverZone(null)}
          onClick={onCloseWork}
        >
          <span className="xp-dash-bar" />
          {hoverZone === "home" ? <span className="xp-dash-tip">✦ Космос</span> : null}
        </button>

        {ZONE_ORDER.map((z) => {
          const isAct = workOpen && activeZone === z;
          const isPrev = !workOpen && previewZone === z;
          return (
            <button
              key={z}
              type="button"
              data-xp-zone={z}
              className={`xp-dash-btn ${isAct ? "active" : ""} ${isPrev ? "preview" : ""}`}
              aria-label={t(z)}
              onMouseEnter={() => {
                setHoverZone(z);
                setPreviewZone(z);
              }}
              onMouseLeave={() => setHoverZone(null)}
              onFocus={() => {
                setHoverZone(z);
                setPreviewZone(z);
              }}
              onBlur={() => setHoverZone(null)}
              onClick={() => onOpenTab(homeTabForZone(z))}
            >
              <span className="xp-dash-bar" />
              {hoverZone === z ? <span className="xp-dash-tip">{t(z)}</span> : null}
            </button>
          );
        })}
      </nav>

      <nav className="xp-side-ribbon" aria-label="Zone screens" data-testid="xp-side-ribbon">
        {sideItems.map((item, idx) => {
          const isAct = workOpen && item.kind === "tab" && item.tab === activeTab;
          const isPrev = !workOpen && idx === kbdSideIdx;
          return (
            <button
              key={item.id}
              type="button"
              data-xp-side={item.id}
              className={`xp-side-btn ${isAct ? "active" : ""} ${isPrev ? "preview" : ""}`}
              aria-label={item.label}
              onMouseEnter={() => setHoverSide(item.id)}
              onMouseLeave={() => setHoverSide(null)}
              onFocus={() => setHoverSide(item.id)}
              onBlur={() => setHoverSide(null)}
              onClick={() => {
                if (item.kind === "tab") onOpenTab(item.tab);
                else item.run();
              }}
            >
              <span className="xp-side-bar" />
              {hoverSide === item.id ? <span className="xp-side-tip">{item.label}</span> : null}
            </button>
          );
        })}
      </nav>

      {!workOpen ? (
        <div className="xp-home-hint" aria-hidden>
          ← → {t(previewZone)} · ↑ ↓ {sideItems[kbdSideIdx]?.label ?? ""} · Enter — открыть · Ctrl+O — зенит · Esc ×2 — свернуть
        </div>
      ) : null}
    </>
  );
}
