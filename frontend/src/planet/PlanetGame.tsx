/** «Оживи планету»: комикс «Пилот звездолёта», за кадрами которого — экзамен A1. Образец — stamina/lounge/planet.py. */
import { lazy, Suspense, useCallback, useEffect, useRef, useState } from "react";
import { speakText } from "../english/speak";
import { useGuide } from "../guide/guideStore";
import { getLang, onLangChange, t } from "../i18n";
import useFullscreenControl from "../lounge/useFullscreenControl";
import { usePlace } from "../shell/place";
import { type Home, type Paper, PLANET_TABS, PlanetError, type PlanetTab, planetApi, pt, type SectorView, type Theme } from "./api";
import { Face, FrameArt, PageArt, WideArt } from "./art";
import PlanetMap from "./PlanetMap";
import Sector from "./Sector";
import Talk, { errorText } from "./Talk";
import "../terraformer/terraformer.css";
import "./planet.css";

/** Прежние разделы, теперь вкладки игры: грузятся, когда их открыли. */
const Hangar = lazy(() => import("../terraformer/TerraformerBay").then((m) => ({ default: m.TerraformerBay })));
const Lab = lazy(() => import("../lab/LabPanel"));
type Tab = PlanetTab;
const SOUND = "st_planet_sound", INTRO = "st_planet_intro";
/** Порядок знакомства: капитан и Орион, за ними поселенцы. */
const ORDER = ["captain", "orion", "margaret", "walter", "tommy", "ann", "billy", "susan", "jack", "betty"];

export default function PlanetGame({ onLobby }: { onLobby: () => void }) {
  const [home, setHome] = useState<Home | null>(null);
  const [tab, setTab] = useState<Tab>("ship");
  const [at, setAt] = useState(-1);
  const [intro, setIntro] = useState(() => (localStorage.getItem(INTRO) ? -1 : 0));      // -1 — вступление уже видели
  const [theme, setTheme] = useState<string | null>(null);
  const [paper, setPaper] = useState<Paper | null>(null);
  const [sector, setSector] = useState<SectorView | null>(null);
  const [pick, setPick] = useState(0);
  const [msg, setMsg] = useState("");
  const [help, setHelp] = useState(false);
  const [sound, setSound] = useState(() => localStorage.getItem(SOUND) !== "off");
  const full = useFullscreenControl();
  const root = useRef<HTMLDivElement>(null);

  const load = useCallback(async (lang = "") => {
    try {
      const h = await planetApi.home(lang);
      setHome(h);
      setMsg("");
      return h;
    } catch (e) {
      setMsg(errorText(e));
      return null;
    }
  }, []);
  useEffect(() => {
    void load().then((h) => {
      if (!h) return;
      setAt(h.frame);
      const last = h.land.sectors.filter((s) => s.open).length - 1;
      setPick(h.land.sector ? h.land.sectors.findIndex((s) => s.id === h.land.sector!.id) : Math.max(0, last));
    });
  }, [load]);
  useEffect(() => onLangChange(() => void load()), [load]);
  useEffect(() => { if (!paper && !sector) root.current?.focus(); }, [paper, sector, theme, tab, home === null]);     // eslint-disable-line react-hooks/exhaustive-deps

  const count = home?.frames.length ?? 0;
  const turn = (n: number) => {
    const next = Math.max(-1, Math.min(count - 1, n));
    setMsg("");
    if (next === at) return;
    setAt(next);
    void planetApi.place({ frame: next }).catch(() => undefined);
  };
  /** Вступление: вперёд — к экипажу, дальше своим чередом; кто уже летит, вернётся к своему кадру. */
  const tell = (n: number) => {
    if (n < (home?.intro.length ?? 0)) { setIntro(Math.max(0, n)); return; }
    localStorage.setItem(INTRO, "1");
    setIntro(-1);
  };
  const telling = intro >= 0 && !!home?.intro.length;
  // подсказка сайта легла бы на поле ответа или на рассказ, а Esc там принадлежит игре
  const guide = useGuide((s) => s.close);
  const busy = !!paper || !!sector || telling && tab === "ship";
  useEffect(() => { if (busy) guide(); }, [busy, guide]);
  const back = () => (at < 0 && home?.intro.length ? setIntro(home.intro.length - 1) : turn(at - 1));
  const ready = (id: string) => home?.themes.find((x) => x.id === id);
  const openFrame = () => {
    const f = home?.frames[at];
    if (!f) turn(0);
    else if (ready(f.theme)) setTheme(f.theme);
    else turn(at + 1);
  };
  const start = async (row: Theme, part: string) => {
    if (!row.open) {
      setMsg(pt("exam_locked"));
      return;
    }
    if (part === "test" && !row.test_open) {
      setMsg(pt("locked", home!.pass));
      return;
    }
    try {
      setPaper((await planetApi.start(row.id, part, home!.lang)).paper);
      setMsg("");
    } catch (e) {
      setMsg(errorText(e));
    }
  };
  /** Вылет: начатый продолжаем, новый стоит энергию с первым выполненным приказом. */
  const fly = async (n: number) => {
    const row = home!.land.sectors[n]!, begun = home!.land.sector;
    setPick(n);
    if (!row.open) { setMsg(pt("closed_sector")); return; }
    if (begun?.id === row.id && begun.lang === home!.lang) { setMsg(""); setSector(begun); return; }
    try {
      setSector((await planetApi.fly(row.id, home!.lang)).sector);
      setMsg("");
    } catch (e) {
      setMsg(e instanceof PlanetError && e.status === 402 ? (home!.land.to_next ? pt("no_energy", home!.land.to_next) : pt("enough")) : errorText(e));
    }
  };
  const landed = (next: string) => {
    setSector(null);
    if (next) setPick(home!.land.sectors.findIndex((s) => s.id === next));
    void load();
  };
  const rename = async (name: string) => {
    try {
      await planetApi.place({ name });
      await load();
      return true;
    } catch {
      setMsg(pt("name_rule"));
      return false;
    }
  };
  const openTab = (id: Tab) => {
    if (id !== tab) void load(home?.lang);      // начатое в каждой вкладке ждёт на сервере
    if (id !== tab) { setPaper(null); setSector(null); }
    setMsg("");
    setTab(id);
  };
  usePlace("lesson:planet", ([id]) => { if ((PLANET_TABS as readonly string[]).includes(id!)) openTab(id as Tab); });
  const nextLang = () => {
    const all = home!.langs, lang = all[(all.indexOf(home!.lang) + 1) % all.length]!;
    void planetApi.place({ lang }).catch(() => undefined).then(() => load(lang));
  };

  const keys = (e: React.KeyboardEvent) => {
    if (e.target instanceof HTMLButtonElement && (e.key === "Enter" || e.key === " ")) return;
    if (paper || e.ctrlKey || e.altKey || e.metaKey) return;
    if (tab === "ship" && !theme && telling && (e.key === "ArrowRight" || e.key === "Enter")) tell(intro + 1);
    else if (tab === "ship" && !theme && telling && e.key === "ArrowLeft") tell(intro - 1);
    else if (tab === "ship" && !theme && telling && e.key === "Escape") tell(home!.intro.length);
    else if (tab === "ship" && !theme && e.key === "ArrowRight") turn(at + 1);
    else if (tab === "ship" && !theme && e.key === "ArrowLeft") back();
    else if (tab === "ship" && !theme && e.key === "Enter") openFrame();
    else if (theme && (e.key === "Backspace" || e.key === "Escape")) setTheme(null);
    else return;
    e.preventDefault();
    e.stopPropagation();
  };

  const row = theme ? ready(theme) : undefined;
  return (
    <div className="pl-game" ref={full.ref} data-nav-lock>
      <header className="pl-top">
        <h2>{pt("title")}</h2>
        <div className="pl-tools">
          <button type="button" className="hud-btn" onClick={onLobby} data-testid="game-lobby">{t("lounge_back_lobby")}</button>
          <button type="button" className="hud-btn" aria-expanded={help} aria-label={t("lounge_help_title")} onClick={() => setHelp((v) => !v)}>?</button>
          <button type="button" className="hud-btn" aria-label={full.active ? t("lounge_exit_fullscreen") : t("lounge_fullscreen")} aria-pressed={full.active} onClick={() => void full.toggle()}>⛶</button>
          {home && !paper && !sector && <button type="button" className="hud-btn" data-testid="planet-lang" onClick={nextLang}>{pt("lang", home.lang.toUpperCase())}</button>}
          <button type="button" className="hud-btn" aria-pressed={sound} onClick={() => { localStorage.setItem(SOUND, sound ? "off" : "on"); setSound(!sound); }}>{pt(sound ? "voice_on" : "voice_off")}</button>
        </div>
      </header>
      <nav className="pl-tabs">
        {PLANET_TABS.map((id) => <button key={id} type="button" className={`hud-btn${tab === id ? " amber" : ""}`} aria-pressed={tab === id} data-tab={id} onClick={() => openTab(id)}>{pt(`tab_${id}`)}</button>)}
        {home?.land.sector && !sector && tab === "planet" && (
          <button type="button" className="hud-btn" data-testid="planet-resume-sector" onClick={() => setSector(home.land.sector)}>● {pt("go_on", home.land.sectors.find((s) => s.id === home.land.sector!.id)!.name)}</button>
        )}
        {home && tab === "ship" && !telling && !paper && !theme && (
          <button type="button" className="hud-btn" data-testid="planet-intro" onClick={() => setIntro(0)}>↺ {pt("intro")}</button>
        )}
        {home?.paper && !paper && tab === "ship" && (
          <button type="button" className="hud-btn" data-testid="planet-resume" onClick={() => { setTheme(home.paper!.theme); setPaper(home.paper); }}>● {pt("go_on", home.names[home.paper.theme]!)}</button>
        )}
      </nav>
      {help && <p className="pl-help">{tab === "hangar" || tab === "lab" ? pt(`help_${tab}`) : pt("help", home?.pass ?? 60)}</p>}
      <div className="pl-field" ref={root} tabIndex={-1} onKeyDown={keys}>
        {tab === "hangar" ? <Suspense fallback={<p className="pl-note">…</p>}><div className="tf-shell"><Hangar onLaunch={() => openTab("planet")} /></div></Suspense>
          : tab === "lab" ? <Suspense fallback={<p className="pl-note">…</p>}><div className="pl-lab"><Lab /></div></Suspense>
          : !home ? <p className="pl-note">{msg || "…"}</p>
          : tab === "planet" ? (sector ? <Sector key={`${sector.id}:${sector.lang}`} home={home} first={sector} sound={sound} onLeave={landed} />
            : <PlanetMap home={home} pick={pick} msg={msg} onPick={(n) => { setPick(n); setMsg(""); }} onFly={(n) => void fly(n)} onName={rename} />)
            : paper ? <Talk key={`${paper.theme}:${paper.part}:${paper.lang}`} home={home} first={paper} sound={sound} onDone={() => void load(paper.lang)} onLeave={() => { setPaper(null); void load(); }} />
              : row ? <ThemeView home={home} row={row} at={at} msg={msg} onBack={() => setTheme(null)} onStart={(p) => void start(row, p)} />
                : telling ? <Intro home={home} n={intro} onTurn={tell} /> : at < 0 ? <Cast home={home} onBack={back} onNext={() => turn(0)} /> : <Comic home={home} at={at} msg={msg} onTurn={turn} onOpen={openFrame} />}
      </div>
    </div>
  );
}

/** Начало истории: кто летит, куда и зачем пилоту разговоры. */
function Intro({ home, n, onTurn }: { home: Home; n: number; onTurn: (n: number) => void }) {
  const x = home.intro[n]!;
  return (
    <div className="pl-big pl-intro">
      <h3>{pt("pilot")}</h3>
      <p className="pl-caption" aria-live="polite">{x.text}</p>
      <div className="pl-pic">{x.art === "frame" ? <FrameArt frame={{ ...home.frames[x.n]!, text: x.text }} /> : <WideArt name={`${x.art}_${x.n}`} label={x.text} />}</div>
      <div className="pl-turn">
        <button type="button" className="hud-btn" aria-label="←" disabled={n === 0} onClick={() => onTurn(n - 1)}>◀</button>
        <button type="button" className="hud-btn amber" data-testid="planet-intro-next" onClick={() => onTurn(n + 1)}>▶ {pt("next")}</button>
        {n < home.intro.length - 1 && <button type="button" className="hud-btn" onClick={() => onTurn(home.intro.length)}>{pt("skip")}</button>}
      </div>
      <p className="muted">{pt("intro")} · {n + 1} / {home.intro.length}</p>
    </div>
  );
}

function Cast({ home, onBack, onNext }: { home: Home; onBack: () => void; onNext: () => void }) {
  return (
    <div className="pl-cast">
      <h3>{pt("pilot")}</h3>
      <p className="pl-caption">{home.intro.length ? pt("crew") : home.prologue}</p>
      <ul>{ORDER.map((who) => [who, home.cast[who]!] as const).map(([who, c]) => <li key={who}><Face who={who} name={c.name} /><strong>{c.name}</strong><span>{c.about}</span></li>)}</ul>
      <div className="pl-turn">
        {home.intro.length > 0 && <button type="button" className="hud-btn" aria-label="←" onClick={onBack}>◀</button>}
        <button type="button" className="hud-btn amber" onClick={onNext}>▶ {pt("next")}</button>
      </div>
    </div>
  );
}

function Comic({ home, at, msg, onTurn, onOpen }: { home: Home; at: number; msg: string; onTurn: (n: number) => void; onOpen: () => void }) {
  const f = home.frames[at]!, row = home.themes.find((x) => x.id === f.theme);
  const won = row ? row.parts.filter((p) => (row.best[p] ?? 0) >= home.pass).length : 0;
  return (
    <div className="pl-comic">
      <div className="pl-big">
        <p className="pl-caption">{f.text}</p>
        <button type="button" className="pl-pic" aria-label={f.text} onClick={onOpen}><FrameArt frame={f} /></button>
        <div className="pl-turn">
          <button type="button" className="hud-btn" aria-label="←" onClick={() => onTurn(at - 1)}>◀</button>
          <button type="button" className={`hud-btn${row ? " amber" : ""}`} data-testid="planet-talk" onClick={onOpen}>
            {row ? `${won === row.parts.length ? "✓" : row.open ? "▶" : "🔒"} ${pt("talk", row.name)} · ${won} / ${row.parts.length}` : pt("soon", home.names[f.theme] ?? f.theme)}
          </button>
          <button type="button" className="hud-btn" aria-label="→" disabled={at === home.frames.length - 1} onClick={() => onTurn(at + 1)}>▶</button>
        </div>
        <p className="muted">{msg || `${pt("turn")} · ${at + 1} / ${home.frames.length}`}</p>
      </div>
      <PageArt frames={home.frames} at={at} title={pt("pilot")} onPick={onTurn} />
    </div>
  );
}

function ThemeView({ home, row, at, msg, onBack, onStart }: { home: Home; row: Theme; at: number; msg: string; onBack: () => void; onStart: (part: string) => void }) {
  const frame = home.frames[at]?.theme === row.id ? home.frames[at]! : home.frames.find((f) => f.theme === row.id)!;
  return (
    <div className="pl-theme">
      <header>
        <button type="button" className="hud-btn" onClick={onBack}>◀ {pt("to_comic")}</button>
        <div><h3>{row.title}</h3><p className="muted">{row.heading} · A1 · {home.lang.toUpperCase()} · {pt(home.ai ? "ai_on" : "ai_off")}</p></div>
      </header>
      <p className="pl-caption">{row.text}</p>
      <button type="button" className="pl-signal" onClick={() => speakText(row.signal, home.lang)}>🔊 {home.cast.margaret!.name}: «{row.signal}»</button>
      <div className="pl-split">
        <div><FrameArt frame={frame} />{row.planet && <p className="pl-note ok">{row.planet}</p>}</div>
        <ol>
          {row.parts.map((id) => home.parts.find((p) => p.id === id)!).map((p) => {
            const best = row.best[p.id] ?? 0, good = best >= home.pass, open = row.open && (p.id !== "test" || row.test_open);
            return (
              <li key={p.id}>
                <button type="button" className={good ? "good" : ""} data-part={p.id} aria-disabled={!open} onClick={() => onStart(p.id)}>
                  <i>{good ? "✓" : open ? "▶" : "🔒"}</i><b>{p.name}</b><span>{home.cast[row.speakers[p.id]!]!.name}</span><em>{best ? `${best} %` : "—"}</em>
                </button>
              </li>
            );
          })}
        </ol>
      </div>
      <p className="muted" role="status">{msg || (row.due ? pt("due", new Date(row.due).toLocaleDateString(getLang())) : row.id === "final" ? pt(row.passed ? "level" : row.open ? "exam_rule" : "exam_locked", home.pass) : row.closed ? pt("closed") : "")}</p>
    </div>
  );
}
