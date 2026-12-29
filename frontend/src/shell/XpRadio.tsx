/** Плеер «Опытного пилота» (десктоп — stamina/radio/altpanel.py): на пустом виде виден всегда,
 *  в разделе и в небольшом окне молчащий плеер свёрнут в ярлычок. */
import { useEffect, useState } from "react";
import { t } from "../i18n";
import { useRadio } from "../radio/radioStore";
import { xt } from "./xpI18n";

const STYLE: Record<string, [title: string, glyph: string]> = {
  spaceship: ["radio_starship", "≋"], steampunk: ["radio_steampunk", "☊"], bathyscaphe: ["radio_bathyscaphe", "◉"],
  scriptorium: ["radio_scriptorium", "♪"], zen_garden: ["radio_zen_garden", "≋"], neon_city: ["RADIO · FM", "≋"], old_england: ["WIRELESS", "☎"],
};
const NARROW = 900;

export default function XpRadio({ skinId, small, onOpen }: { skinId: string; small: boolean; onOpen: () => void }) {
  const { station, playing, volume, favs, nowPlaying, toggle, play, stop, setVolume, nextFav, prevFav } = useRadio();
  const [folded, setFolded] = useState(false);
  const [peek, setPeek] = useState(false);
  const [narrow, setNarrow] = useState(() => window.innerWidth < NARROW);
  useEffect(() => {
    const on = () => setNarrow(window.innerWidth < NARROW);
    window.addEventListener("resize", on);
    return () => window.removeEventListener("resize", on);
  }, []);
  useEffect(() => setPeek(false), [small]);

  const [key, glyph] = STYLE[skinId] ?? ["radio", "≋"];
  const title = xt(key);
  const next = station ?? favs[0] ?? null;
  if ((folded || small || (narrow && !station)) && !peek) {
    return (
      <button type="button" className={`hud-btn xp-radio-tab ${small ? "in-work" : ""} ${playing ? "on" : ""}`} aria-label={title} title={title}
        onClick={() => {
          setFolded(false);
          setPeek(true);
        }}>
        {glyph} ‹
      </button>
    );
  }
  const start = () => {
    if (station) toggle();
    else if (next) play(next);
    else onOpen();                      // играть пока нечего: ведём выбирать станцию
  };
  return (
    <aside className={`xp-radio ${small ? "in-work" : ""}`} aria-label={title}>
      <header>
        <span>{glyph} {title}</span>
        <button type="button" className="hud-btn" aria-label="›" onClick={() => {
          setPeek(false);
          setFolded(!small);
        }}>›</button>
      </header>
      <button type="button" className={`xp-radio-name ${playing ? "on" : ""}`} onClick={onOpen}>📻 {next?.name ?? xt("radio")}</button>
      {nowPlaying ? <p>{nowPlaying}</p> : null}
      <div className="xp-radio-keys">
        <button type="button" className="hud-btn" disabled={!favs.length} aria-label="◂◂" onClick={prevFav}>◂◂</button>
        <button type="button" className="hud-btn amber" title={playing ? t("pause") : t("start")} onClick={start}>{playing ? "❚❚" : "▶"}</button>
        <button type="button" className="hud-btn" disabled={!favs.length} aria-label="▸▸" onClick={nextFav}>▸▸</button>
        <button type="button" className="hud-btn danger" title={t("stop")} onClick={stop}>✕</button>
      </div>
      <input type="range" min={0} max={100} value={Math.round(volume * 100)} aria-label={t("radio_vol")}
        onChange={(e) => setVolume(Number(e.target.value) / 100)} />
    </aside>
  );
}
