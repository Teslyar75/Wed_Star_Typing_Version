/** Картинки комикса: кадры вырезаются из страниц, слова пишет программа. */
import type { CSSProperties } from "react";
import type { Frame } from "./api";

const W = 1500, H = 2000;
const art = (name: string) => `/planet/${name}.webp`;

/** Сколько стадий прошла планета: живой она становится после всех десяти тем. */
export const globeStage = (passed: number) => Math.min(5, 1 + Math.floor((passed + 2) / 3));

/** Кусок страницы как фон блока: масштаб и сдвиг в процентах, чтобы кадр тянулся вместе с окном. */
function crop([x1, y1, x2, y2]: Frame["box"], page: number): CSSProperties {
  const w = x2 - x1, h = y2 - y1;
  return {
    aspectRatio: `${w} / ${h}`, backgroundImage: `url(${art(`page_${page}`)})`, backgroundSize: `${(W / w) * 100}% ${(H / h) * 100}%`,
    backgroundPosition: `${(x1 / (W - w)) * 100}% ${(y1 / (H - h)) * 100}%`,
  };
}

export function FrameArt({ frame }: { frame: Frame }) {
  return <div className="pl-frame" style={{ ...crop(frame.box, frame.page), "--ratio": (frame.box[2] - frame.box[0]) / (frame.box[3] - frame.box[1]) } as CSSProperties} role="img" aria-label={frame.text} />;
}

/** Страница целиком с кнопками на кадрах. */
export function PageArt({ frames, at, title, onPick }: { frames: Frame[]; at: number; title: string; onPick: (n: number) => void }) {
  const page = Math.floor(at / 5), rows = frames.slice(page * 5, page * 5 + 5);
  return (
    <div className="pl-page" style={{ backgroundImage: `url(${art(`page_${rows[0]!.page}`)})` }}>
      <div className="pl-page-head" style={{ height: `${((rows[0]!.box[1] - 40) / H) * 100}%` }}>{title} · {page + 1}</div>
      {rows.map((f, n) => (
        <button key={n} type="button" className={page * 5 + n === at ? "on" : ""} aria-label={f.text} aria-pressed={page * 5 + n === at} onClick={() => onPick(page * 5 + n)}
          style={{ left: `${(f.box[0] / W) * 100}%`, top: `${(f.box[1] / H) * 100}%`, width: `${((f.box[2] - f.box[0]) / W) * 100}%`, height: `${((f.box[3] - f.box[1]) / H) * 100}%` }} />
      ))}
    </div>
  );
}

export type Mood = "" | "good" | "bad";

/** Портрет героя; mood — как он принял ответ: на листе слева радость, справа раздумье. */
export function Face({ who, name, mood = "" }: { who: string; name: string; mood?: Mood }) {
  return (
    <div className="pl-face" role="img" aria-label={name} data-mood={mood || undefined}
      style={mood ? { backgroundImage: `url(${art(`mood_${who}`)})`, backgroundSize: "200% 100%", backgroundPosition: mood === "good" ? "0 0" : "100% 0" } : { backgroundImage: `url(${art(`cast_${who}`)})` }} />
  );
}

export const Globe = ({ passed, label }: { passed: number; label: string }) => <img className="pl-globe" src={art(`planet_${globeStage(passed)}`)} alt={label} data-stage={globeStage(passed)} />;
/** Планета на нужной стадии или пейзаж — для вступления. */
export const WideArt = ({ name, label }: { name: string; label: string }) => <img className="pl-wide" src={art(name)} alt={label} />;
export const COVER = art("cover");
