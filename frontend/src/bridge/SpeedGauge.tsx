/** Порт stamina/hud.SpeedGauge и skinkit.speed — скорость прибором мира: циферблат, глубиномер или запись. */
import { useEffect, useRef, useState } from "react";
import { t, tf } from "../i18n";
import { useKit } from "../theme/kit";

type Props = {
  value: number;
  avg?: number;
  wpm?: number;
  vmax?: number;
  goal?: number;
  title?: string;
  unit?: string;
};

const START = 215;
const SWEEP = 250;
const W = 200;
const H = 168;

function polar(cx: number, cy: number, r: number, deg: number) {
  const a = (deg * Math.PI) / 180;
  return { x: cx + r * Math.cos(a), y: cy - r * Math.sin(a) };
}

const part = (v: number, vmax: number) => Math.max(0, Math.min(1, v / vmax));
const angleFor = (v: number, vmax: number) => START - SWEEP * part(v, vmax);

function arcPath(cx: number, cy: number, r: number, a0: number, a1: number) {
  const p0 = polar(cx, cy, r, a0);
  const p1 = polar(cx, cy, r, a1);
  const large = Math.abs(a0 - a1) > 180 ? 1 : 0;
  return `M ${p0.x} ${p0.y} A ${r} ${r} 0 ${large} ${a1 < a0 ? 1 : 0} ${p1.x} ${p1.y}`;
}

type Look = { shown: number; vmax: number; goal: number; col: string; unit: string };

function Dial({ shown, vmax, goal, col, unit }: Look) {
  const cx = W / 2;
  const cy = H / 2 + 10;
  const r = Math.min(W / 2 - 10, H / 2 - 6);
  const tr = r * 0.8;
  const tip = polar(cx, cy, r * 0.74, angleFor(shown, vmax));
  const ticks = [];
  for (let v = 0; v <= vmax; v += 20) {
    const a = angleFor(v, vmax);
    const major = v % 100 === 0;
    const p1 = polar(cx, cy, r * (major ? 0.86 : 0.89), a);
    const p2 = polar(cx, cy, r * 0.95, a);
    ticks.push(<line key={v} x1={p1.x} y1={p1.y} x2={p2.x} y2={p2.y} className={`sg-mark ${major ? "major" : ""}`} />);
    if (major) {
      const lab = polar(cx, cy, r * 0.64, a);
      ticks.push(
        <text key={`l${v}`} x={lab.x} y={lab.y} textAnchor="middle" dominantBaseline="middle" className="sg-tick">
          {v}
        </text>,
      );
    }
  }
  const g = angleFor(goal, vmax);
  const [g1, g2] = [polar(cx, cy, r * 0.7, g), polar(cx, cy, r * 0.97, g)];
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="sg-svg sg-dial" aria-hidden>
      <circle cx={cx} cy={cy} r={r} className="sg-face" />
      <circle cx={cx} cy={cy} r={r * 0.93} className="sg-inner" />
      <path d={arcPath(cx, cy, tr, START, START - SWEEP)} className="sg-track" />
      {ticks}
      {part(shown, vmax) > 0.002 ? (
        <path d={arcPath(cx, cy, tr, START, angleFor(shown, vmax))} fill="none" stroke={col} strokeWidth={5} />
      ) : null}
      {goal ? <line x1={g1.x} y1={g1.y} x2={g2.x} y2={g2.y} className="sg-goal" /> : null}
      <line x1={cx} y1={cy} x2={tip.x} y2={tip.y} className="sg-hand-glow" />
      <line x1={cx} y1={cy} x2={tip.x} y2={tip.y} className="sg-hand" />
      <circle cx={cx} cy={cy} r={7} className="sg-hub" />
      <text x={cx} y={cy + r * 0.4} textAnchor="middle" className="sg-value">{Math.round(shown)}</text>
      <text x={cx} y={cy + r * 0.66} textAnchor="middle" className="sg-unit">{unit}</text>
    </svg>
  );
}

/** Глубиномер: чем быстрее, тем глубже. */
function Depth({ shown, vmax, goal, col, unit }: Look) {
  const x = 64;
  const top = 12;
  const len = H - 24;
  const y = top + len * part(shown, vmax);
  const marks = Array.from({ length: vmax / 50 + 1 }, (_, i) => i * 50);
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="sg-svg" aria-hidden>
      <line x1={x} y1={top} x2={x} y2={top + len} stroke="var(--st-line-hi)" strokeWidth={2} />
      {marks.map((v) => {
        const at = top + (len * v) / vmax;
        const big = v % 100 === 0;
        return (
          <g key={v}>
            <line x1={x - (big ? 9 : 5)} y1={at} x2={x} y2={at} stroke="var(--st-muted)" />
            {big ? <text x={x - 13} y={at} textAnchor="end" dominantBaseline="middle" className="sg-tick">{v}</text> : null}
          </g>
        );
      })}
      {goal ? <line x1={x} x2={x + 16} y1={top + len * part(goal, vmax)} y2={top + len * part(goal, vmax)} className="sg-goal" /> : null}
      <line x1={x} y1={top} x2={x} y2={y} stroke={col} strokeWidth={4} />
      <rect x={x - 7} y={y - 4} width={20} height={8} rx={4} fill="var(--st-accent)" />
      <text x={138} y={H / 2 + 4} textAnchor="middle" className="sg-value big">{Math.round(shown)}</text>
      <text x={138} y={H / 2 + 22} textAnchor="middle" className="sg-unit">{unit}</text>
    </svg>
  );
}

/** Запись на полях: крупное число и тонкая черта под ним. */
export function Figure({ text, frac, goal = 0, col, unit = "" }: { text: string; frac: number; goal?: number; col: string; unit?: string }) {
  return (
    <div className="fig-gauge" aria-hidden>
      <strong>{text}</strong>
      <span className="fig-line">
        <i style={{ width: `${frac * 100}%`, background: col }} />
        {goal ? <b style={{ left: `${goal * 100}%` }} /> : null}
      </span>
      {unit ? <span className="fig-unit">{unit}</span> : null}
    </div>
  );
}

export default function SpeedGauge({ value, avg, wpm, vmax = 400, goal = 0, title = t("speed_label"), unit = t("cpm_unit") }: Props) {
  const kind = useKit("gauge");
  const target = Math.max(0, value);
  const [shown, setShown] = useState(target);
  const shownRef = useRef(shown);
  shownRef.current = shown;

  /* Плавная стрелка как desktop SpeedGauge.animate */
  useEffect(() => {
    let raf = 0;
    const step = () => {
      const cur = shownRef.current;
      const diff = target - cur;
      if (Math.abs(diff) < 0.4) {
        if (cur !== target) setShown(target);
        return;
      }
      setShown(cur + diff * 0.22);
      raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [target]);

  const top = Math.max(shown, avg ?? 0, target) >= 380 ? 600 : vmax;
  const look = { shown, vmax: top, goal, unit, col: goal && shown >= goal ? "var(--st-ok)" : "var(--st-cyan)" };
  return (
    <div className="speed-gauge">
      <div className="sg-head">
        <span className="sg-title">{title}</span>
        {avg != null || wpm != null ? <span className="sg-sub">{tf("avg_wpm", Math.round(avg ?? shown), wpm ?? 0)}</span> : null}
      </div>
      {kind === "depth" ? (
        <Depth {...look} />
      ) : kind === "figure" ? (
        <Figure text={String(Math.round(shown))} frac={part(shown, top)} goal={part(goal, top)} col={look.col} unit={unit} />
      ) : (
        <Dial {...look} />
      )}
    </div>
  );
}
