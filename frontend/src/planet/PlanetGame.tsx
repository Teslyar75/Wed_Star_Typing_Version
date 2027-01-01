/** «Оживи планету»: комикс «Пилот звездолёта», за кадрами которого — экзамен A1. Образец — stamina/lounge/planet.py. */
import { useCallback, useEffect, useRef, useState } from "react";
import { speakText } from "../english/speak";
import { getLang, onLangChange, t } from "../i18n";
import useFullscreenControl from "../lounge/useFullscreenControl";
import { type Home, type Paper, planetApi, pt, type Theme } from "./api";
import { Face, FrameArt, Globe, PageArt } from "./art";
import Talk, { errorText } from "./Talk";
import "./planet.css";

type Tab = "planet" | "ship";
const SOUND = "st_planet_sound";
/** Порядок знакомства: капитан и Орион, за ними поселенцы. */
const ORDER = ["captain", "orion", "margaret", "walter", "tommy", "ann", "billy", "susan", "jack", "betty"];

export default function PlanetGame({ onLobby }: { onLobby: () => void }) {
  const [home, setHome] = useState<Home | null>(null);
  const [tab, setTab] = useState<Tab>("ship");
  const [at, setAt] = useState(-1);
  const [theme, setTheme] = useState<string | null>(null);
  const [paper, setPaper] = useState<Paper | null>(null);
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
  useEffect(() => { void load().then((h) => h && setAt(h.frame)); }, [load]);
  useEffect(() => onLangChange(() => void load()), [load]);
  useEffect(() => { if (!paper) root.current?.focus(); }, [paper, theme, tab, home === null]);     // eslint-disable-line react-hooks/exhaustive-deps

  const count = home?.frames.length ?? 0;
  const turn = (n: number) => {
    const next = Math.max(-1, Math.min(count - 1, n));
    setMsg("");
    if (next === at) return;
    setAt(next);
    void planetApi.place({ frame: next }).catch(() => undefined);
  };
  const ready = (id: string) => home?.themes.find((x) => x.id === id);
  const openFrame = () => {
    const f = home?.frames[at];
    if (!f) turn(0);
    else if (ready(f.theme)) setTheme(f.theme);
    else turn(at + 1);
  };
  const start = async (row: Theme, part: string) => {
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
  const nextLang = () => {
    const all = home!.langs, lang = all[(all.indexOf(home!.lang) + 1) % all.length]!;
    void planetApi.place({ lang }).catch(() => undefined).then(() => load(lang));
  };

  const keys = (e: React.KeyboardEvent) => {
    if (e.target instanceof HTMLButtonElement && (e.key === "Enter" || e.key === " ")) return;
    if (paper || e.ctrlKey || e.altKey || e.metaKey) return;
    if (tab === "ship" && !theme && e.key === "ArrowRight") turn(at + 1);
    else if (tab === "ship" && !theme && e.key === "ArrowLeft") turn(at - 1);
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
          {home && !paper && <button type="button" className="hud-btn" data-testid="planet-lang" onClick={nextLang}>{pt("lang", home.lang.toUpperCase())}</button>}
          <button type="button" className="hud-btn" aria-pressed={sound} onClick={() => { localStorage.setItem(SOUND, sound ? "off" : "on"); setSound(!sound); }}>{pt(sound ? "voice_on" : "voice_off")}</button>
        </div>
      </header>
      <nav className="pl-tabs">
        {(["planet", "ship"] as const).map((id) => <button key={id} type="button" className={`hud-btn${tab === id ? " amber" : ""}`} aria-pressed={tab === id} data-tab={id} onClick={() => setTab(id)}>{pt(`tab_${id}`)}</button>)}
        {home?.paper && !paper && tab === "ship" && (
          <button type="button" className="hud-btn" data-testid="planet-resume" onClick={() => { setTheme(home.paper!.theme); setPaper(home.paper); }}>● {pt("go_on", home.names[home.paper.theme]!)}</button>
        )}
      </nav>
      {help && <p className="pl-help">{pt("help", home?.pass ?? 60)}</p>}
      <div className="pl-field" ref={root} tabIndex={-1} onKeyDown={keys}>
        {!home ? <p className="pl-note">{msg || "…"}</p>
          : tab === "planet" ? <Planet home={home} />
            : paper ? <Talk key={`${paper.theme}:${paper.part}:${paper.lang}`} home={home} first={paper} sound={sound} onDone={() => void load(paper.lang)} onLeave={() => { setPaper(null); void load(); }} />
              : row ? <ThemeView home={home} row={row} at={at} msg={msg} onBack={() => setTheme(null)} onStart={(p) => void start(row, p)} />
                : at < 0 ? <Cast home={home} onNext={() => turn(0)} /> : <Comic home={home} at={at} msg={msg} onTurn={turn} onOpen={openFrame} />}
      </div>
    </div>
  );
}

function Cast({ home, onNext }: { home: Home; onNext: () => void }) {
  return (
    <div className="pl-cast">
      <h3>{pt("pilot")}</h3>
      <p className="pl-caption">{home.prologue}</p>
      <ul>{ORDER.map((who) => [who, home.cast[who]!] as const).map(([who, c]) => <li key={who}><Face who={who} name={c.name} /><strong>{c.name}</strong><span>{c.about}</span></li>)}</ul>
      <button type="button" className="hud-btn amber" onClick={onNext}>▶ {pt("next")}</button>
    </div>
  );
}

function Comic({ home, at, msg, onTurn, onOpen }: { home: Home; at: number; msg: string; onTurn: (n: number) => void; onOpen: () => void }) {
  const f = home.frames[at]!, row = home.themes.find((x) => x.id === f.theme);
  const won = row ? home.parts.filter((p) => (row.best[p.id] ?? 0) >= home.pass).length : 0;
  return (
    <div className="pl-comic">
      <div className="pl-big">
        <p className="pl-caption">{f.text}</p>
        <button type="button" className="pl-pic" aria-label={f.text} onClick={onOpen}><FrameArt frame={f} /></button>
        <div className="pl-turn">
          <button type="button" className="hud-btn" aria-label="←" onClick={() => onTurn(at - 1)}>◀</button>
          <button type="button" className={`hud-btn${row ? " amber" : ""}`} data-testid="planet-talk" onClick={onOpen}>
            {row ? `${won === home.parts.length ? "✓" : "▶"} ${pt("talk", row.name)} · ${won} / ${home.parts.length}` : pt("soon", home.names[f.theme] ?? f.theme)}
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
          {home.parts.map((p) => {
            const best = row.best[p.id] ?? 0, good = best >= home.pass, open = p.id !== "test" || row.test_open;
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
      <p className="muted" role="status">{msg || (row.due ? pt("due", new Date(row.due).toLocaleDateString(getLang())) : row.closed ? pt("closed") : "")}</p>
    </div>
  );
}

/** Планета: люди сюда не спускаются, пока терраформер работает. Она оживает с каждыми тремя сданными темами. */
function Planet({ home }: { home: Home }) {
  const done = home.themes.filter((x) => x.passed);
  return (
    <div className="pl-planet">
      <Globe passed={home.passed} label={done.at(-1)?.planet || pt("region")} />
      <div>
        <h3>{pt("region")}</h3>
        <p>{pt("progress", home.passed, home.total)}</p>
        <p>{pt("energy", "⚡".repeat(home.energy) || "0")}</p>
        <ul>{done.map((x) => <li key={x.id}>✓ {x.planet}</li>)}</ul>
      </div>
    </div>
  );
}
