/** Сущность пилота: светящееся ядро и живые нити. Нитей больше от знаний, ярче она от занятий. Образец — stamina/entity_view.py. */
import { useEffect, useRef } from "react";
import type { Scene } from "./api";

const STEPS = 6;
const TINTS = [["en", "#19E0F5"], ["read", "#FFB000"], ["type", "#4DFF88"]] as const;

export default function Entity({ scene }: { scene: Scene }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const { vitality: vit, growth, chapters = 0 } = scene.entity;
  const counts = JSON.stringify(scene.counts);
  useEffect(() => {
    const cv = canvas.current!, c = cv.getContext("2d");
    if (!c) return;
    let seed = 7;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    const weights = TINTS.map(([k]) => Math.sqrt(Math.max(0, (JSON.parse(counts) as Record<string, number>)[k] ?? 0))), sum = weights.reduce((a, b) => a + b, 0);
    const n = Math.max(14, Math.min(110, Math.round(14 + 12 * Math.max(0, growth))));
    const tint = () => {
      let r = rnd() * sum;
      return sum ? TINTS[weights.findIndex((w) => (r -= w) <= 0)]?.[1] ?? "#FFB347" : "#FFB347";
    };
    const threads = Array.from({ length: n }, (_, i) => ({ a: (2 * Math.PI * (i + rnd() * .8)) / n, len: .7 + 2.6 * rnd() ** 2.2, ph: 6.3 * rnd(), w: .5 + .8 * rnd(), curl: .9 * rnd() - .45, tip: .75 + .75 * rnd(), tint: tint(), gold: false }));
    for (let i = 0; i < chapters; i++) threads.push({ a: .5 + 2.4 * i, len: 3.5, ph: 1.3 * i, w: .7, curl: .3 * (-1) ** i, tip: 2.6, tint: "#FFB347", gold: true });
    let raf = 0, last = 0;
    const draw = (ms: number) => {
      raf = requestAnimationFrame(draw);
      if (ms - last < 40) return;
      last = ms;
      const dpr = Math.min(2, window.devicePixelRatio || 1), w = cv.clientWidth, h = cv.clientHeight;
      if (!w || !h) return;
      cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr);
      c.setTransform(dpr, 0, 0, dpr, 0, 0);
      const x = w / 2, y = h / 2, r = Math.min(w, h) * .11, t = (ms / 1000) * (.5 + 1.1 * vit), light = Math.min(1, .5 + .5 * vit + .06 * Math.sin(t * 1.3)), reach = r * (.7 + .45 * vit);
      for (const th of threads) {
        const a = th.a + .08 * Math.sin(t * .4 + th.ph), ux = Math.cos(a), uy = Math.sin(a), size = th.len * reach, far = Math.min(1, th.len / 3.3);
        c.globalAlpha = light * (th.gold ? .9 : .72 - .3 * far);
        c.strokeStyle = th.gold ? "#FFB347" : "#FFF3CF"; c.lineWidth = th.gold ? 2 : 1;
        c.beginPath();
        let px = 0, py = 0;
        for (let k = 0; k < STEPS; k++) {
          const s = k / (STEPS - 1), side = size * (th.curl * s * s + .17 * s * Math.sin(t * th.w * 1.6 + th.ph + 2.8 * s));
          px = x + ux * r * 1.05 + ux * size * s - uy * side; py = y + uy * r * .55 + uy * size * s + ux * side;
          if (k) c.lineTo(px, py); else c.moveTo(px, py);
        }
        c.stroke();
        c.globalAlpha = Math.min(1, light * (.75 + .25 * Math.sin(t * 2.1 + th.ph)) * 1.25);
        c.fillStyle = th.tint; c.beginPath(); c.arc(px, py, Math.max(1, r * .07 * th.tip), 0, 7); c.fill();
      }
      c.globalAlpha = light;
      c.save(); c.translate(x, y); c.rotate(-.14); c.scale(1.5, .85);
      const g = c.createRadialGradient(0, 0, 0, 0, 0, r * 1.5);
      g.addColorStop(0, "#fff"); g.addColorStop(.45, "#fff3cf"); g.addColorStop(.65, "rgba(255,179,71,.4)"); g.addColorStop(1, "rgba(255,179,71,0)");
      c.fillStyle = g; c.beginPath(); c.arc(0, 0, r * 1.5, 0, 7); c.fill();
      c.restore();
      c.globalAlpha = 1;
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, [vit, growth, chapters, counts]);
  return <canvas ref={canvas} className="pl-entity" aria-hidden />;
}
