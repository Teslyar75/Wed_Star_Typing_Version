/** Поле терраформера: геометрия, маршруты и рисунок площадки. Образец — stamina/planet_scene.py и planet_capsule.py. */
import type { Cell, Job, Scene } from "./api";

export const N = 24;
const LEVELS = 6;
const LAKE: Cell = [18, 7];
export const SKY: Cell[] = [[.56, .07], [.68, .06], [.78, .09], [.51, .16], [.62, .16], [.73, .17], [.84, .16], [.94, .17]];
/** Небо сверху и у горизонта, песок вдали и вблизи, силуэты. */
const WORLDS: Record<Scene["world"], string[]> = {
  desert: ["#5E86A8", "#F0D2A0", "#DDA45E", "#C98A45", "#B9814A"], towers: ["#1D2B4A", "#9DB7B4", "#A79B7C", "#83775A", "#4A5D70"],
  ocean: ["#3C8FD0", "#CDEBF2", "#3FA0C0", "#1E6F92", "#4F8E9E"], jungle: ["#4E9A86", "#E2EFB8", "#8DAA58", "#647F3C", "#3F7046"],
};
type RGB = [number, number, number];
const rgb = (c: string) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16)) as RGB;
const mix = (a: RGB, b: RGB, k: number) => a.map((v, i) => Math.round(v + (b[i]! - v) * k)) as RGB;
const css = (c: RGB, a = 1) => `rgba(${c.join(",")},${a})`;
const SAND = rgb("#D6A65A"), CLAY = rgb("#8A4A28"), STONE = rgb("#4B4B52"), GRASS = rgb("#6E9A3C"), WATER = rgb("#1F6F9E"), DARK: RGB = [24, 15, 12];
export const key = (x: number, y: number) => y * N + x;

function random(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const LAKE_CELLS = new Set<number>();
for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
  if (Math.hypot((x - LAKE[0]) / 2.7, (y - LAKE[1]) / 2.1) + .12 * Math.sin(x * 2.3 + y) < 1) LAKE_CELLS.add(key(x, y));
}
export const isLake = (x: number, y: number) => LAKE_CELLS.has(key(x, y));
const AROUND: Cell[] = [[1, 0], [-1, 0], [0, 1], [0, -1]];
const inside = (x: number, y: number) => x >= 0 && y >= 0 && x < N && y < N;

/** Каналы, до которых вода дошла из озера. */
export function watered(dug: Set<number>): Set<number> {
  const out = new Set<number>(), todo = [...LAKE_CELLS];
  while (todo.length) {
    const c = todo.pop()!, x = c % N, y = (c - x) / N;
    for (const [dx, dy] of AROUND) {
      const k = key(x + dx, y + dy);
      if (inside(x + dx, y + dy) && dug.has(k) && !out.has(k)) { out.add(k); todo.push(k); }
    }
  }
  return out;
}

/** Кратчайший путь в обход построек; цель доступна всегда. */
export function route(from: Cell, to: Cell, blocked: Set<number>): Cell[] {
  if (from[0] === to[0] && from[1] === to[1]) return [];
  const goal = key(...to), prev = new Map<number, number>([[key(...from), -1]]), todo = [key(...from)];
  for (let i = 0; i < todo.length; i++) {
    const c = todo[i]!, x = c % N, y = (c - x) / N;
    if (c === goal) {
      const path: Cell[] = [];
      for (let p = c; p !== -1; p = prev.get(p)!) path.unshift([p % N, Math.floor(p / N)]);
      return path;
    }
    // сначала по той оси, где дальше: борозда идёт коленом, а не лесенкой
    const far = Math.abs(to[0] - x) >= Math.abs(to[1] - y) ? AROUND : [...AROUND.slice(2), ...AROUND.slice(0, 2)];
    for (const [dx, dy] of far) {
      const k = key(x + dx, y + dy);
      if (inside(x + dx, y + dy) && !prev.has(k) && (k === goal || !blocked.has(k))) { prev.set(k, c); todo.push(k); }
    }
  }
  return [from, to];
}

export type Trip = { job: Job; go: Cell[]; back: Cell[] };

/** Поездки машины по списку приказов: по ним же видно, где прошли каналы. */
export function trips(jobs: Job[], sky: string[], ground: Cell[], home: Cell): Trip[] {
  const built = new Set<number>();
  return jobs.map((job) => {
    if (!sky.includes(job.thing)) built.add(key(...ground[job.place]!));
    return { job, go: route(job.from, job.stop, built), back: job.back ? route(job.stop, home, built) : [] };
  });
}

export const digAll = (dug: Set<number>, path: Cell[]) => path.forEach(([x, y]) => { if (!isLake(x, y)) dug.add(key(x, y)); });
/** Секунды на дорогу. */
export const travel = (path: Cell[]) => Math.min(2.6, path.length / 8);

export class Frame {
  readonly hh: number;
  readonly hw: number;
  readonly lv: number;
  /** room — какая доля высоты отдана сцене: внизу лежат таблички. */
  constructor(readonly w: number, readonly h: number) {
    this.hh = Math.min((0.56 * h) / (2 * N), (0.47 * w) / N / 1.7);
    this.hw = Math.min((0.47 * w) / N, this.hh * 3.1);
    this.lv = this.hh * 1.7;
  }
  at(x: number, y: number, level = LEVELS): Cell {
    return [this.w / 2 + (x - y) * this.hw, this.h * .215 + (x + y) * this.hh + (LEVELS - level) * this.lv];
  }
  spot(place: number, sky: boolean, ground: Cell[]): Cell {
    return sky ? [SKY[place]![0] * this.w, SKY[place]![1] * this.h] : this.at(ground[place]![0] + .5, ground[place]![1] + .5);
  }
}

function poly(c: CanvasRenderingContext2D, pts: Cell[], fill: string) {
  c.fillStyle = fill;
  c.beginPath();
  pts.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y)));
  c.closePath();
  c.fill();
}
function line(c: CanvasRenderingContext2D, pts: Cell[], color: string, width: number) {
  c.strokeStyle = color;
  c.lineWidth = width;
  c.beginPath();
  pts.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y)));
  c.stroke();
}

function background(c: CanvasRenderingContext2D, f: Frame, world: Scene["world"], night: boolean) {
  const { w, h } = f, hy = h * .235, rnd = random(world.length * 97);
  let [top, low, far, near, shape] = WORLDS[world].map(rgb) as [RGB, RGB, RGB, RGB, RGB];
  if (night) [top, low, far, near, shape] = ([[top, .85], [low, .72], [far, .5], [near, .45], [shape, .62]] as [RGB, number][]).map(([x, k]) => mix(x, [10, 16, 38], k)) as [RGB, RGB, RGB, RGB, RGB];
  let g = c.createLinearGradient(0, 0, 0, hy);
  g.addColorStop(0, css(top)); g.addColorStop(.6, css(mix(top, low, .49))); g.addColorStop(1, css(low));
  c.fillStyle = g; c.fillRect(0, 0, w, hy + 1);
  g = c.createLinearGradient(0, hy, 0, h);
  g.addColorStop(0, css(far)); g.addColorStop(1, css(near));
  c.fillStyle = g; c.fillRect(0, hy, w, h - hy);
  if (night) for (let i = 0; i < 90; i++) { c.fillStyle = "rgb(220,228,245)"; c.beginPath(); c.arc(rnd() * w, rnd() * hy * .8, rnd() < .66 ? .6 : 1.2, 0, 7); c.fill(); }
  for (let layer = 0; layer < 2; layer++) {
    const color = mix(low, shape, .4 + .45 * layer);
    for (let i = 0; i < 8; i++) {
      const x = rnd() * w, s = (.04 + .06 * rnd()) * w, base = hy + 2 + layer * h * .012, tall = s * (.5 + .45 * rnd());
      if (world === "desert") {
        poly(c, [[x - s, base], [x - s * .45, base - tall * .55], [x - s * .3, base - tall], [x + s * .25, base - tall * .96], [x + s * .4, base - tall * .5], [x + s, base]], css(color));
        poly(c, [[x, base], [x + s * .05, base - tall * .97], [x + s * .25, base - tall * .96], [x + s * .4, base - tall * .5], [x + s, base]], css(mix(color, [60, 30, 20], .16)));
      } else if (world === "towers") {
        for (let k = 0; k < 4; k++) {
          const a = x + (k - 1.5) * s * .3, t = tall * (.8 + .8 * rnd());
          poly(c, [[a - s * .1, base], [a - s * .1, base - t * .75], [a, base - t], [a + s * .1, base - t * .75], [a + s * .1, base]], css(color));
        }
      } else {
        c.fillStyle = css(color); c.beginPath(); c.ellipse(x, base, s, tall * (world === "ocean" ? .35 : .8), 0, Math.PI, 0); c.fill();
      }
    }
  }
  const ripple = mix(near, [0, 0, 0], .45);
  for (let i = 0; i < 130; i++) {         // рябь песка или воды
    const k = rnd() ** 1.5, y = hy + (h - hy) * k, s = w * (.02 + .09 * k);
    c.strokeStyle = css(ripple, .13 + .1 * k); c.lineWidth = 1 + 2 * k;
    c.beginPath(); c.ellipse(rnd() * w, y, s, 2 + 13 * k, 0, Math.PI * 1.06, Math.PI * 1.94); c.stroke();
  }
}

/** Площадка на срезе планеты: озеро, каналы, трава у воды и построек. life — доля построенного. */
export function paint(c: CanvasRenderingContext2D, f: Frame, o: { world: Scene["world"]; night: boolean; mist: number; life: number; spots: Cell[]; dug: Set<number> }) {
  const { w, h, hw, hh, lv } = f, rnd = random(5);
  background(c, f, o.world, o.night);
  c.save();
  c.filter = `blur(${h * .02}px)`;
  const [a, b, e] = [f.at(0, N, 0), f.at(N, N, -1.5), f.at(N, 0, 0)];
  poly(c, [[a[0] - 14, a[1]], [b[0], b[1] + 10], [e[0] + 34, e[1] + 8], f.at(0, 0, 0)], "rgba(30,18,12,.47)");
  c.restore();
  const wet = watered(o.dug), water = (x: number, y: number) => inside(x, y) && (isLake(x, y) || wet.has(key(x, y)));
  const height = (x: number, y: number) => (!inside(x, y) ? 0 : LEVELS - (isLake(x, y) ? 2 : o.dug.has(key(x, y)) ? 1 : 0));
  const grass = new Set<number>(), cell = (k: number): Cell => [k % N, Math.floor(k / N)];
  for (const [cells, reach] of [[o.spots, 2.3 + 1.6 * o.life], [[...wet].map(cell), 1.9 + 1.2 * o.life], [[...LAKE_CELLS].map(cell), .8 + 2 * o.life]] as [Cell[], number][]) {
    for (const [cx, cy] of cells) {
      const k = Math.ceil(reach) + 1;
      for (let x = Math.max(0, cx - k); x <= Math.min(N - 1, cx + k); x++) for (let y = Math.max(0, cy - k); y <= Math.min(N - 1, cy + k); y++) {
        if (Math.hypot(x - cx, y - cy) + .5 * Math.sin(x * 2.1 + y * 1.3) + .4 * Math.sin(y * 2.9) < reach) grass.add(key(x, y));
      }
    }
  }
  const side = (p: Cell, q: Cell, level: number, tone: number, grassy: boolean) => {
    const base = mix(level > LEVELS - 1 ? SAND : level > LEVELS - 4 ? CLAY : STONE, DARK, tone);
    poly(c, [p, q, [q[0], q[1] + lv + .6], [p[0], p[1] + lv + .6]], css(base));
    for (let i = 0; i < 3; i++) {
      const k = rnd(), v = .15 + .75 * rnd(), s = hw * (.04 + .08 * rnd());
      c.fillStyle = css(mix(base, rnd() < .5 ? DARK : [255, 225, 180], .16));
      c.fillRect(p[0] + (q[0] - p[0]) * k - s, p[1] + (q[1] - p[1]) * k + lv * v - s * .5, s * 2, s);
    }
    line(c, [[p[0], p[1] + lv], [q[0], q[1] + lv]], css(mix(base, DARK, .38)), 1);
    if (grassy) {
      const fringe: Cell[] = [p, q];
      for (let k = 6; k >= 0; k--) fringe.push([p[0] + ((q[0] - p[0]) * k) / 6, p[1] + ((q[1] - p[1]) * k) / 6 + lv * (k % 2 ? .28 : .55)]);
      poly(c, fringe, css(mix(GRASS, DARK, tone)));
    }
  };
  for (let s = 0; s < 2 * N - 1; s++) for (let x = Math.max(0, s - N + 1); x < Math.min(N, s + 1); x++) {
    const y = s - x, top = height(x, y), isWet = water(x, y), dug = o.dug.has(key(x, y));
    const level = isWet ? LEVELS - .55 : top, green = !isWet && !dug && (o.life >= 1 || grass.has(key(x, y)));
    const p0 = f.at(x, y, level), p1 = f.at(x + 1, y, level), p2 = f.at(x + 1, y + 1, level), p3 = f.at(x, y + 1, level);
    for (const [nx, ny, p, q, tone] of [[x + 1, y, p2, p1, .34], [x, y + 1, p3, p2, .14]] as [number, number, Cell, Cell, number][]) {
      const low = water(nx, ny) ? LEVELS - 1 : height(nx, ny);
      if (isWet && low) continue;          // вода под берегом, стенок не видно
      for (let lev = Math.ceil(level); lev > low; lev--) {
        const dy = (level - lev) * lv;
        side([p[0], p[1] + dy], [q[0], q[1] + dy], lev, tone, green && lev === top);
      }
    }
    let face = isWet ? WATER : dug ? mix(CLAY, DARK, .12) : green ? GRASS : mix(SAND, [255, 224, 170], .12);
    face = mix(face, DARK, .035 * ((x * 7 + y * 5) % 3));
    poly(c, [p0, p1, p2, p3], css(face));
    line(c, [p0, p1, p2, p3, p0], css(face), .7);      // без щелей между клетками
    for (let i = 0; i < (isWet ? 2 : 4); i++) {
      const u = rnd(), v = rnd(), px = p0[0] + (u - v) * hw, py = p0[1] + (u + v) * hh;
      if (isWet) {
        c.strokeStyle = css(mix(face, [190, 235, 255], .4)); c.lineWidth = 1;
        c.beginPath(); c.ellipse(px, py + hh * .25, hw * .4, hh * .25, 0, Math.PI * 1.1, Math.PI * 1.9); c.stroke();
      } else if (green) line(c, [[px, py], [px + 4 * rnd() - 2, py - hh * (.3 + .4 * rnd())]], css(mix(face, [200, 235, 130], .1 + .45 * rnd())), 1);
      else {
        const r = hh * (.05 + .09 * rnd());
        c.fillStyle = css(mix(face, DARK, .1 + .18 * rnd())); c.beginPath(); c.ellipse(px, py, r * 1.6, r, 0, 0, 7); c.fill();
      }
    }
    const edge = css(mix(face, [255, 240, 200], .25));
    if (!isWet && height(x + 1, y) < top) line(c, [p1, p2], edge, 1);
    if (!isWet && height(x, y + 1) < top) line(c, [p3, p2], edge, 1);
  }
  if (o.night) { c.fillStyle = "rgba(14,20,46,.16)"; c.fillRect(0, 0, w, h); }
  if (o.mist > .02) {
    c.save();
    c.filter = `blur(${h * .05}px)`;
    c.fillStyle = `rgba(214,218,224,${Math.min(1, o.mist)})`;
    for (let i = 0; i < 16; i++) { const s = (.15 + .2 * rnd()) * w; c.beginPath(); c.ellipse(rnd() * w, h * (.25 + .6 * rnd()), s, s * .16, 0, 0, 7); c.fill(); }
    c.restore();
  }
}

// --- вещи -----------------------------------------------------------------------------------
const pictures = new Map<string, HTMLImageElement>();
/** Картинка, если уже загрузилась; ready позовут, когда придёт. */
export function picture(src: string, ready: () => void): HTMLImageElement | null {
  let im = pictures.get(src);
  if (!im) {
    im = new Image();
    im.decoding = "async";
    im.src = src;
    pictures.set(src, im);
  }
  if (im.complete) return im.naturalWidth ? im : null;
  im.addEventListener("load", ready, { once: true });
  return null;
}

/** Широкие вещи занимают больше места в ширину, чем в высоту. */
const WIDE = new Set(["water", "river", "lake", "sea", "island", "mountain", "valley", "hill", "wave", "road", "cloud", "rain", "snow", "wind", "fish", "duck"]);

/** Вещь ростом около s: (x, y) — подножие, в небе — середина. */
export function drawThing(c: CanvasRenderingContext2D, im: HTMLImageElement, name: string, x: number, y: number, s: number, sky: boolean) {
  const k = Math.min(((WIDE.has(name) ? 1.9 : 1.35) * s) / im.naturalWidth, (1.35 * s) / im.naturalHeight), w = im.naturalWidth * k, h = im.naturalHeight * k;
  c.drawImage(im, x - w / 2, sky ? y - h / 2 : y + s * .08 - h, w, h);
}
