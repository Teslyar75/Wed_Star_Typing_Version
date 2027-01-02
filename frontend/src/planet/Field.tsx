/** Живое поле сектора: машина едет, копает канал, вещь растёт из земли. */
import { useEffect, useRef } from "react";
import type { Land, SectorView } from "./api";
import { digAll, drawThing, Frame, paint, picture, travel, trips, type Trip } from "./terrain";

const BUILD = .9;               // секунд на постройку
const FLASH = .8;

export default function Field({ land, view, onDone }: { land: Land; view: SectorView; onDone: () => void }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const live = useRef({ land, view, onDone });
  live.current = { land, view, onDone };

  useEffect(() => {
    const cv = canvas.current!, c = cv.getContext("2d");
    if (!c) return;
    const still = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
    const ground = document.createElement("canvas"), g = ground.getContext("2d")!;
    const dug = new Set<number>();
    const mark = { shown: 0, painted: "", start: 0, lit: -9, left: true, raf: 0, last: 0 };
    let all: Trip[] = [], jobs = -1;
    const night = live.current.view.id === "a1-2";

    /** Постройка готова: канал до неё прорыт, вокруг зеленеет. */
    const finish = (n: number, rest = true) => {
      while (mark.shown < n) {
        digAll(dug, all[mark.shown]!.go);
        if (rest || mark.shown < n - 1) digAll(dug, all[mark.shown]!.back);
        mark.shown++;
      }
    };
    const tick = (ms: number) => {
      mark.raf = requestAnimationFrame(tick);
      if (ms - mark.last < 30) return;
      mark.last = ms;
      const now = ms / 1000, { land: l, view: v } = live.current;
      if (v.jobs.length !== jobs) {       // прежний приказ доделан, пока пилот говорил новый
        const first = jobs < 0;
        if (mark.start && !first) { finish(jobs); digAll(dug, all[jobs - 1]!.back); }
        all = trips(v.jobs, l.sky, l.ground, l.home);
        jobs = v.jobs.length;
        if (first || still) finish(jobs);
        mark.start = first || still || !jobs ? 0 : now;
        if (still && !first) queueMicrotask(() => live.current.onDone());
      }
      const dpr = Math.min(2, window.devicePixelRatio || 1), w = cv.clientWidth, h = cv.clientHeight;
      if (!w || !h) return;
      if (cv.width !== Math.round(w * dpr) || cv.height !== Math.round(h * dpr)) { cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr); }
      const f = new Frame(w, h), life = mark.shown / 8, sky = (t: string) => l.sky.includes(t);
      const stamp = `${cv.width}:${cv.height}:${mark.shown}:${dug.size}`;
      if (stamp !== mark.painted) {
        ground.width = cv.width; ground.height = cv.height;
        g.setTransform(dpr, 0, 0, dpr, 0, 0);
        paint(g, f, { world: l.scene.world, night, mist: l.scene.mist * (1 - life), life, dug, spots: v.jobs.slice(0, mark.shown).filter((j) => !sky(j.thing)).map((j) => l.ground[j.place]!) });
        mark.painted = stamp;
      }
      c.setTransform(1, 0, 0, 1, 0, 0);
      c.drawImage(ground, 0, 0);
      c.setTransform(dpr, 0, 0, dpr, 0, 0);

      // где машина и что она делает
      const trip = mark.start ? all[jobs - 1]! : null, end = all[jobs - 1];
      let pos = end ? (end.job.back ? l.home : end.job.stop) : l.home, moving = false, growing = 0;
      if (trip) {
        let t = now - mark.start;
        const go = travel(trip.go), back = travel(trip.back);
        const along = (path: typeof trip.go, k: number) => {
          const step = Math.min(k * (path.length - 1), path.length - 1.001), i = Math.floor(step), p = path[i]!, q = path[i + 1]!;
          pos = [p[0] + (q[0] - p[0]) * (step - i), p[1] + (q[1] - p[1]) * (step - i)];
          const turn = q[0] - q[1] - (p[0] - p[1]);
          if (turn) mark.left = turn < 0;
          moving = true;
          for (const [x, y] of path.slice(0, i + 1)) {   // борозда за машиной, пока площадка ещё прежняя
            if (dug.has(y * 24 + x)) continue;
            const a = f.at(x, y), b = f.at(x + 1, y), d = f.at(x + 1, y + 1), e = f.at(x, y + 1);
            c.fillStyle = "#7A4226"; c.beginPath(); c.moveTo(...a); c.lineTo(...b); c.lineTo(...d); c.lineTo(...e); c.fill();
          }
        };
        if (t < go) along(trip.go, t / go);
        else if ((t -= go) < BUILD) {
          pos = trip.job.stop; growing = Math.max(.08, t / BUILD);
          mark.left = f.spot(trip.job.place, sky(trip.job.thing), l.ground)[0] <= f.at(...pos)[0];
        } else {
          if (mark.shown < jobs) { finish(jobs, false); mark.lit = now; }
          if ((t -= BUILD) < back) along(trip.back, t / back);
          else {
            digAll(dug, trip.back);
            mark.start = 0;
            live.current.onDone();
          }
        }
      }
      const [rx, ry] = f.at(pos[0] + .5, pos[1] + .5), tall = h * .155;
      const ready = () => { mark.last = 0; };
      const robot = () => {
        const ring = f.hw * 2;
        for (const [k, color] of [[1.06, "#8A6A2A"], [1, "#FFD45E"]] as const) { c.strokeStyle = color; c.lineWidth = 2; c.beginPath(); c.ellipse(rx, ry, ring * k, ring * k * .34, 0, 0, 7); c.stroke(); }
        const im = picture(`${import.meta.env.BASE_URL}terraformer/${l.scene.robot}.webp`, ready), bob = moving ? Math.abs(Math.sin(now * 16)) * h * .006 : 0;
        if (!im) return;
        const rw = (tall * im.naturalWidth) / im.naturalHeight;
        c.save(); c.translate(rx, ry + h * .05 - bob); if (!mark.left) c.scale(-1, 1); c.drawImage(im, -rw / 2, -tall, rw, tall); c.restore();
      };
      const things = v.jobs.slice(0, mark.shown).map((j) => ({ j, at: f.spot(j.place, sky(j.thing), l.ground), k: 1 }));
      if (growing) things.push({ j: trip!.job, at: f.spot(trip!.job.place, sky(trip!.job.thing), l.ground), k: growing });
      things.sort((a, b) => a.at[1] - b.at[1]);
      let drawn = false;
      for (const { j, at, k } of things) {
        if (!drawn && at[1] > ry) { robot(); drawn = true; }
        const im = picture(`${import.meta.env.BASE_URL}planet/things/${j.thing}.webp`, ready);
        if (im) drawThing(c, im, j.thing, at[0], at[1], h * (sky(j.thing) ? .055 : .078) * k, sky(j.thing));
      }
      if (!drawn) robot();
      if (growing) {                      // луч от машины к постройке
        const at = f.spot(trip!.job.place, sky(trip!.job.thing), l.ground);
        c.strokeStyle = "#BFF4FA"; c.lineWidth = 2; c.setLineDash([3, 4]);
        c.beginPath(); c.moveTo(rx + (mark.left ? -1 : 1) * h * .03, ry - tall * .45); c.lineTo(at[0], at[1] - h * .02); c.stroke(); c.setLineDash([]);
      }
      const ring = (x: number, y: number, r: number, color: string) => { c.strokeStyle = color; c.lineWidth = 2; c.beginPath(); c.ellipse(x, y, r, r * .5, 0, 0, 7); c.stroke(); };
      if (v.target && !trip) {            // здесь появится вещь, если приказ верный
        const [x, y] = f.spot(v.target.place, v.target.sky, l.ground);
        ring(x, y, h * (.032 + .008 * Math.sin(now * 3)), "#FFF3CF");
        c.fillStyle = "#FFF3CF"; c.beginPath(); c.arc(x, y, 4, 0, 7); c.fill();
      }
      const age = now - mark.lit;
      if (age < FLASH && end) {
        const [x, y] = f.spot(end.job.place, sky(end.job.thing), l.ground);
        ring(x, y, (h * .25 * age) / FLASH, `rgba(77,255,136,${1 - age / FLASH})`);
      }
    };
    mark.raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(mark.raf);
  }, []);
  return <canvas ref={canvas} className="pl-canvas" data-jobs={view.jobs.length} aria-hidden />;
}
