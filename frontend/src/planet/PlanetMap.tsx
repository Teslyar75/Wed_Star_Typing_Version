/** Карта планеты: шесть секторов, сущность, энергия и слова выбранного сектора. */
import { useState } from "react";
import { type Home, pt } from "./api";
import { Globe } from "./art";
import Entity from "./Entity";

/** Знак сектора — первая запоминающаяся его вещь. */
const ICONS: Record<string, string> = { "a1-1": "tree", "a1-2": "moon", "a1-3": "fish", "a1-4": "hill", "a1-5": "apple", "a1-6": "cat" };

export default function PlanetMap({ home, pick, msg, onPick, onFly, onName }: { home: Home; pick: number; msg: string; onPick: (n: number) => void; onFly: (n: number) => void; onName: (name: string) => Promise<boolean> }) {
  const { land } = home, here = land.sectors[pick]!;
  const done = home.themes.filter((x) => x.passed);
  const [name, setName] = useState<string | null>(null);
  const known = (home.land.scene.counts.en ?? 0) + (home.land.scene.counts.read ?? 0) + (home.land.scene.counts.type ?? 0);
  const keys = (e: React.KeyboardEvent) => {
    if (e.target instanceof HTMLInputElement) return;
    const step = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -3, ArrowDown: 3 }[e.key];
    if (step) onPick(Math.max(0, Math.min(5, pick + step)));
    else if (e.key === "Enter" && !(e.target instanceof HTMLButtonElement)) onFly(pick);
    else return;
    e.preventDefault();
    e.stopPropagation();
  };
  return (
    <div className="pl-planet" onKeyDown={keys}>
      <div className="pl-map">
        <Globe passed={home.passed} label={done.at(-1)?.planet || pt("region")} />
        <p className="pl-region">{pt("region")}{done.length > 0 && <small>{done.at(-1)!.planet}</small>}</p>
        {land.sectors.map((s, i) => (
          <button key={s.id} type="button" className={`pl-node${i === pick ? " on" : ""}${s.open ? "" : " shut"}`} data-sector={s.id} aria-pressed={i === pick}
            style={{ left: `${50 + ((i % 3) - 1) * 22.4}%`, top: `${48 + (Math.floor(i / 3) - .5) * 30.4}%` }} onClick={() => (i === pick ? onFly(i) : onPick(i))}>
            <i data-stars={s.stars}>{s.open ? <img src={`${import.meta.env.BASE_URL}planet/things/${ICONS[s.id]}.webp`} alt="" /> : "🔒"}</i>
            <b>{"★".repeat(s.stars) + "☆".repeat(3 - s.stars)}</b>
            <span>{s.name}{s.points > 0 && ` · ${s.points}`}</span>
          </button>
        ))}
      </div>
      <aside>
        <Entity scene={land.scene} />
        <p className="pl-cyan">{pt("entity", known)}</p>
        <p className="pl-amber">{pt("energy", "⚡".repeat(home.energy) || "0")}</p>
        <p className="muted">{land.to_next ? pt("more_xp", land.to_next) : pt("enough")}</p>
        {name === null ? <button type="button" className="hud-btn amber" data-testid="planet-name" onClick={() => setName(land.name)}>{pt("name", land.name.toUpperCase())}</button> : (
          <form className="pl-name" onSubmit={(e) => { e.preventDefault(); void onName(name).then((ok) => ok && setName(null)); }}>
            <label>{pt("name_rule")}<input autoFocus value={name} maxLength={12} pattern="[A-Za-z]{2,12}" onChange={(e) => setName(e.target.value)} /></label>
            <button type="submit" className="hud-btn">{pt("save")}</button>
          </form>
        )}
        <p className="pl-cyan">{pt("sector_words", home.lang.toUpperCase())}</p>
        <ul>{here.words.map((w) => <li key={w.thing} className={w.known ? "known" : ""}><span>{w.known ? "✓ …" : w.word}</span><em>{w.name}</em></li>)}</ul>
        <button type="button" className="hud-btn amber" data-testid="planet-fly" aria-disabled={!here.open} onClick={() => onFly(pick)}>▶ {pt("fly")} · {here.name}</button>
        {msg && <p className="pl-note bad" role="status">{msg}</p>}
      </aside>
    </div>
  );
}
