/** Шапка классического вида одной строкой — порт stamina/cockpit.py _build_classic_chrome. */
import { useEffect, useRef, useState, type ReactNode } from "react";
import { t } from "../i18n";
import PathCrumbs from "./PathCrumbs";
import { screensForTab } from "./compartments";
import type { Tab } from "./tabs";
import "./classicHeader.css";

/** Список под кнопкой. Содержимое всегда на странице: у «Слайдов» и «Экрана» свои горячие клавиши. */
export function Drop({ label, className, tip, testId, children }: {
  label: ReactNode; className: string; tip?: string; testId?: string; children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (e: Event) => {
      if (e instanceof KeyboardEvent ? e.key === "Escape" : !box.current?.contains(e.target as Node)) setOpen(false);
    };
    window.addEventListener("mousedown", away);
    window.addEventListener("keydown", away);
    return () => {
      window.removeEventListener("mousedown", away);
      window.removeEventListener("keydown", away);
    };
  }, [open]);
  return (
    <div className="head-drop" ref={box}>
      <button type="button" className={className} title={tip} aria-label={tip} aria-haspopup="menu" aria-expanded={open} data-testid={testId} onClick={() => setOpen((v) => !v)}>
        {label}
      </button>
      <div className="head-menu" hidden={!open} onClick={() => setOpen(false)}>
        {children}
      </div>
    </div>
  );
}

function Clock() {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), 5000);
    return () => clearInterval(id);
  }, []);
  return <time className="head-clock">{now.toTimeString().slice(0, 5)}</time>;
}

type Props = {
  tab: Tab;
  onJump: (tab: Tab) => void;
  navOpen: boolean;
  onNav: () => void;
  /** Значки отсеков в шапке — у скинов с меню сверху или снизу, пока оно свёрнуто. */
  nav: ReactNode;
  radio: ReactNode;
  orion: ReactNode;
  more: ReactNode;
  pilot: ReactNode;
};

export default function ClassicHeader({ tab, onJump, navOpen, onNav, nav, radio, orion, more, pilot }: Props) {
  const screens = screensForTab(tab);
  return (
    <header className="top-bar classic-head" data-nav-zone="chrome">
      <span className="brand-title head-logo" aria-hidden>★</span>
      <button type="button" className={`hud-btn head-nav ${navOpen ? "on" : ""}`} title={t("nav_toggle")} aria-label={t("nav_toggle")} aria-pressed={navOpen} onClick={onNav}>
        ☰
      </button>
      <PathCrumbs tab={tab} onJump={onJump} brief />
      {screens.length > 1 ? (
        <Drop label={`${t("alt_overview")} ▾`} className="hud-btn amber bridge-overview" testId="bridge-overview">
          <nav className="bridge-subnav" aria-label={t("bridge_subnav")} data-nav-group="bridge-sub">
            {screens.map((s) => (
              <button key={s.tab} type="button" className={`hud-btn ${s.tab === tab ? "amber on" : ""}`} data-tab={s.tab} onClick={() => onJump(s.tab)}>
                {t(s.labelKey)}
              </button>
            ))}
          </nav>
        </Drop>
      ) : null}
      <div className="head-mid">{nav}</div>
      <div className="head-right" data-nav-group="chrome-tools">
        {radio}
        {orion}
        <Drop label="⋯" className="hud-btn amber head-more" tip={t("more_tip")} testId="head-more">
          {more}
        </Drop>
        {pilot}
        <Clock />
      </div>
    </header>
  );
}

/** Строка состояния внизу окна. */
export function StatusBar() {
  return (
    <footer className="status-bar">
      <span>
        <i aria-hidden>●</i> {t("systems_ok")}
      </span>
      <span>{t("status_hint").replace("{0}", "7")}</span>
    </footer>
  );
}
