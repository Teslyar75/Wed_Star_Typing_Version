/** Плеер «Опытного пилота» (десктоп — stamina/radio/altpanel.py): на пустом виде виден всегда,
 *  в разделе и в небольшом окне молчащий плеер свёрнут в ярлычок. За заголовок его можно
 *  перетащить в любое место экрана, двойной щелчок возвращает на место; ярлычок остаётся у края. */
import { useEffect, useLayoutEffect, useRef, useState, type PointerEvent as RPE } from "react";
import { t } from "../i18n";
import { fromFrac, loadPos, savePos, toFrac, type Pos } from "../radio/radioPos";
import { useRadio } from "../radio/radioStore";
import { xt } from "./xpI18n";

const STYLE: Record<string, [title: string, glyph: string]> = {
  spaceship: ["radio_starship", "≋"], steampunk: ["radio_steampunk", "☊"], bathyscaphe: ["radio_bathyscaphe", "◉"],
  scriptorium: ["radio_scriptorium", "♪"], zen_garden: ["radio_zen_garden", "≋"], neon_city: ["RADIO · FM", "≋"], old_england: ["WIRELESS", "☎"],
};
const NARROW = 900;
export const XP_POS_KEY = "st_radio_xp_pos";

export default function XpRadio({ skinId, small, onOpen }: { skinId: string; small: boolean; onOpen: () => void }) {
  const { station, playing, volume, favs, nowPlaying, toggle, play, stop, setVolume, nextFav, prevFav } = useRadio();
  const [folded, setFolded] = useState(false);
  const [peek, setPeek] = useState(false);
  const [narrow, setNarrow] = useState(() => window.innerWidth < NARROW);
  useEffect(() => {
    const on = () => {
      setNarrow(window.innerWidth < NARROW);
      setSize({ w: window.innerWidth, h: window.innerHeight });
    };
    window.addEventListener("resize", on);
    return () => window.removeEventListener("resize", on);
  }, []);
  useEffect(() => setPeek(false), [small]);

  const [pos, setPos] = useState<Pos | null>(() => loadPos(XP_POS_KEY));
  const [size, setSize] = useState(() => ({ w: window.innerWidth, h: window.innerHeight }));
  const [xy, setXy] = useState<{ x: number; y: number } | null>(null);
  const box = useRef<HTMLElement | null>(null);
  const drag = useRef<{ sx: number; sy: number; x0: number; y0: number; moved: boolean } | null>(null);
  // Высота плеера меняется вместе с названием трека: место считаем по настоящему размеру.
  useLayoutEffect(() => {
    const el = box.current;
    if (!el || !pos) {
      setXy(null);
      return;
    }
    const next = fromFrac(pos, el.offsetWidth, el.offsetHeight, size.w, size.h);
    setXy((old) => (old?.x === next.x && old.y === next.y ? old : next));
  }, [pos, size, folded, peek, small, station, nowPlaying]);
  const onDown = (e: RPE<HTMLElement>) => {
    const r = box.current?.getBoundingClientRect();
    if (!r || (e.target as HTMLElement).closest("button")) return;
    drag.current = { sx: e.clientX, sy: e.clientY, x0: r.left, y0: r.top, moved: false };
    e.currentTarget.setPointerCapture?.(e.pointerId);
    e.preventDefault();
  };
  const onMove = (e: RPE<HTMLElement>) => {
    const d = drag.current;
    const el = box.current;
    if (!d || !el) return;
    const dx = e.clientX - d.sx;
    const dy = e.clientY - d.sy;
    if (!d.moved && Math.abs(dx) + Math.abs(dy) < 4) return;
    d.moved = true;
    setPos(toFrac(d.x0 + dx, d.y0 + dy, el.offsetWidth, el.offsetHeight, window.innerWidth, window.innerHeight));
  };
  const onUp = () => {
    if (drag.current?.moved) savePos(pos, XP_POS_KEY);
    drag.current = null;
  };
  const home = () => {
    savePos(null, XP_POS_KEY);
    setPos(null);
  };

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
    <aside ref={box} className={`xp-radio ${small ? "in-work" : ""}`} aria-label={title}
      style={pos && xy ? { left: xy.x, top: xy.y, right: "auto", translate: "none" } : undefined}>
      <header title={t("radio_drag")} onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp} onDoubleClick={home}>
        <span>⠿ {glyph} {title}</span>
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
