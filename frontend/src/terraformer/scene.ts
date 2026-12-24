/** Рисование карты на canvas 2D. Для слабого компьютера: ни одного 3D-полигона,
 *  земля — готовый слой (перерисовывается, только когда изменилась), роботы —
 *  готовые картинки, рисуются лишь видимые клетки и лишь когда что-то поменялось. */
import { platformCells, type Building, type TrainerModel, type Unit } from "./model";
import { key, unitScale, unkey, type Cell, type Resource, type StructureKey } from "./strategy";

export const HW = 32;
export const HH = (64 * 0.62) / 2;
const ELEV_PX = 12;
const DIG_PX = 10.2;
const MARGIN = 160; // запас слоя земли: сдвиг камеры в его пределах — просто копия картинки
export const ZOOM_MIN = 0.5;
export const ZOOM_MAX = 3;
export const ZOOM_STEP = 1.25;
export const RES_COLOR: Record<Resource, string> = { water: "#2E9BFF", stone: "#9AA3AD", organic: "#6FAE45", iron: "#C0653A", quartz: "#E8E8F0" };
const RES_ICON: Record<Resource, string> = { water: "💧", stone: "🪨", organic: "🌿", iron: "⛏", quartz: "💎" };
const DUG = ["#7A4A2B", "#5E3A22", "#B8860B", "#8FA6BF"];
const BUILD_COLOR: Record<StructureKey, string> = {
  shelter: "#C9D6E2", greenhouse: "#5FCB7A", energy_panel: "#3F7FD6", refinery: "#D08A4E", habitat: "#E6E1D3", radar: "#8FD3E8", spire: "#B79CF0", core: "#FFB000",
};

export type Camera = { cx: number; cy: number; zoom: number };
export type Drag = { x0: number; y0: number; x1: number; y1: number } | null;

const imgs = new Map<string, HTMLImageElement>();
/** Картинка робота грузится, когда машина впервые появилась на карте. */
export function robotImage(level: string, ready: () => void): HTMLImageElement | null {
  const id = level.toLowerCase().replace(".", "_");
  let im = imgs.get(id);
  if (!im) {
    im = new Image();
    im.decoding = "async";
    im.src = `${import.meta.env.BASE_URL}terraformer/${id}_map.webp`;
    imgs.set(id, im);
  }
  if (im.complete && im.naturalWidth) return im;
  if (!im.complete) im.addEventListener("load", ready, { once: true });
  return null;
}

function mix(hex: string, to: string, k: number): string {
  const p = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
  const a = p(hex), b = p(to);
  return `rgb(${a.map((v, i) => Math.round(v + (b[i]! - v) * k)).join(",")})`;
}

export class Scene {
  cam: Camera = { cx: 0, cy: 0, zoom: 1 };
  hover: Cell | null = null;
  drag: Drag = null;
  flat = false;
  /** Миллисекунды последней отрисовки земли — для проверки производительности. */
  groundMs = 0;
  frames = 0;
  grounds = 0;
  private ctx: CanvasRenderingContext2D;
  private land: HTMLCanvasElement;
  private lctx: CanvasRenderingContext2D;
  private landKey = "";
  private landAt = { ox: 0, oy: 0 };
  private landSeen = new Set<number>();
  private landKnown = 0;
  private fogDone: Set<number> | null = null;
  private tiles = new Map<string, HTMLCanvasElement>();
  private tileZoom = 0;
  private dpr = 1;
  private slow = 0;
  w = 0;
  h = 0;

  constructor(private canvas: HTMLCanvasElement, public model: TrainerModel, private wake: () => void) {
    this.ctx = canvas.getContext("2d", { alpha: false })!;
    this.land = document.createElement("canvas");
    this.lctx = this.land.getContext("2d")!;
    this.home();
  }

  home() { const u = this.model.active; this.cam.cx = u.x + 0.5; this.cam.cy = u.y + 0.5; }

  resize(w: number, h: number) {
    this.tiles.clear();
    if (this.slow < 3) this.dpr = Math.min(1.5, window.devicePixelRatio || 1);
    this.w = w;
    this.h = h;
    this.canvas.width = Math.round(w * this.dpr);
    this.canvas.height = Math.round(h * this.dpr);
    this.land.width = Math.round((w + MARGIN * 2) * this.dpr);
    this.land.height = Math.round((h + MARGIN * 2) * this.dpr);
    this.landKey = "";
  }

  // ── координаты ────────────────────────────────────────────────────────────
  private get hw() { return HW * this.cam.zoom; }
  private get hh() { return (this.flat ? HW : HH) * this.cam.zoom; }
  private origin() {
    const { cx, cy } = this.cam;
    return this.flat
      ? { ox: this.w / 2 - cx * this.hw * 1.4, oy: this.h / 2 - cy * this.hw * 1.4 }
      : { ox: this.w / 2 - (cx - cy) * this.hw, oy: this.h / 2 - (cx + cy) * this.hh };
  }
  lift(x: number, y: number) { return this.flat ? 0 : this.model.elevAt(x, y) * ELEV_PX - this.model.dugAt(x, y) * DIG_PX; }
  /** Экранная точка: дробные клетки и высота в пикселях масштаба 1. */
  point(x: number, y: number, up = 0): Cell {
    const { ox, oy } = this.origin();
    if (this.flat) { const s = this.hw * 1.4; return [x * s + ox, y * s + oy - up * this.cam.zoom * 0.25]; }
    return [(x - y) * this.hw + ox, (x + y) * this.hh + oy - up * this.cam.zoom];
  }
  world(sx: number, sy: number, up = 0): Cell {
    const { ox, oy } = this.origin();
    if (this.flat) { const s = this.hw * 1.4; return [(sx - ox) / s, (sy - oy) / s]; }
    const a = (sx - ox) / this.hw, b = (sy - oy + up * this.cam.zoom) / this.hh;
    return [(a + b) / 2, (b - a) / 2];
  }
  /** Клетка под курсором с учётом холмов и ям: ближняя к зрителю побеждает. */
  pick(sx: number, sy: number): Cell | null {
    const m = this.model;
    if (this.flat) { const [x, y] = this.world(sx, sy).map(Math.floor) as Cell; return m.inside(x, y) ? [x, y] : null; }
    const [ax, ay] = this.world(sx, sy, 18), [bx, by] = this.world(sx, sy, -DIG_PX * 3);
    let best: Cell | null = null;
    for (let y = Math.floor(Math.min(ay, by)) - 1; y <= Math.max(ay, by) + 1; y++) {
      for (let x = Math.floor(Math.min(ax, bx)) - 1; x <= Math.max(ax, bx) + 1; x++) {
        if (!m.inside(x, y) || (best && x + y <= best[0] + best[1])) continue;
        const [cx, cy] = this.point(x + 0.5, y + 0.5, this.lift(x, y));
        if (Math.abs(sx - cx) / this.hw + Math.abs(sy - cy) / this.hh <= 1) best = [x, y];
      }
    }
    return best;
  }
  pan(dx: number, dy: number) {
    const [x0, y0] = this.world(0, 0), [x1, y1] = this.world(dx, dy);
    this.moveTo(this.cam.cx - (x1 - x0), this.cam.cy - (y1 - y0));
  }
  moveTo(cx: number, cy: number) {
    this.cam.cx = Math.max(0, Math.min(this.model.w, cx));
    this.cam.cy = Math.max(0, Math.min(this.model.h, cy));
  }
  zoomAt(factor: number, sx = this.w / 2, sy = this.h / 2) {
    const c = this.pick(sx, sy), up = c ? this.lift(...c) : 0;
    const [wx, wy] = this.world(sx, sy, up);
    this.cam.zoom = Math.max(ZOOM_MIN, Math.min(ZOOM_MAX, this.cam.zoom * factor));
    const [nx, ny] = this.world(sx, sy, up);
    this.moveTo(this.cam.cx + wx - nx, this.cam.cy + wy - ny);
  }
  private bounds(ax: number, ay: number, bx: number, by: number): [number, number, number, number] {
    const c = [[ax, ay], [bx, ay], [ax, by], [bx, by]].flatMap(([x, y]) => [this.world(x!, y!, 18), this.world(x!, y!, -31)]);
    const xs = c.map((p) => p[0]), ys = c.map((p) => p[1]);
    return [Math.max(0, Math.floor(Math.min(...xs)) - 1), Math.max(0, Math.floor(Math.min(...ys)) - 1),
      Math.min(this.model.w - 1, Math.ceil(Math.max(...xs)) + 1), Math.min(this.model.h - 1, Math.ceil(Math.max(...ys)) + 1)];
  }

  // ── земля ─────────────────────────────────────────────────────────────────
  /** Ромб с крапинками песка: рисуется один раз на цвет и масштаб, дальше копируется. */
  private tile(color: string, variant: number): HTMLCanvasElement {
    const id = color + variant;
    let t = this.tiles.get(id);
    if (t) return t;
    t = document.createElement("canvas");
    const s = this.dpr, w = this.flat ? this.hw * 1.4 : this.hw * 2, h = this.flat ? w : this.hh * 2;
    t.width = Math.ceil((w + 2) * s);
    t.height = Math.ceil((h + 2) * s);
    const g = t.getContext("2d")!;
    g.scale(s, s);
    g.beginPath();
    if (this.flat) g.rect(0, 0, w + 0.5, h + 0.5);
    else { g.moveTo(w / 2 + 1, 0); g.lineTo(w + 2, h / 2 + 1); g.lineTo(w / 2 + 1, h + 2); g.lineTo(0, h / 2 + 1); g.closePath(); }
    g.fillStyle = color;
    g.fill();
    g.clip();
    let r = variant * 7919 + 13;
    const rnd = () => (r = (r * 16807) % 2147483647) / 2147483647;
    for (let i = 0; i < 9; i++) {
      g.fillStyle = i % 2 ? "rgba(255,226,170,.10)" : "rgba(40,18,6,.13)";
      const d = (0.6 + rnd() * 1.5) * this.cam.zoom;
      g.fillRect(rnd() * w, rnd() * h, d * 2.2, d);
    }
    this.tiles.set(id, t);
    return t;
  }

  /** Перерисовать землю; clip — только прямоугольник, где открылся или закрылся туман. */
  private drawLand(clip?: [number, number, number, number]) {
    const t0 = performance.now(), m = this.model, g = this.lctx, { hw, hh } = this;
    if (this.tileZoom !== this.cam.zoom + (this.flat ? 100 : 0)) { this.tiles.clear(); this.tileZoom = this.cam.zoom + (this.flat ? 100 : 0); }
    if (!clip) this.landAt = this.origin();
    const { ox, oy } = this.origin(), { ox: lx, oy: ly } = this.landAt;
    // слой нарисован при прежнем сдвиге камеры — рисуем в его координатах
    g.setTransform(this.dpr, 0, 0, this.dpr, (MARGIN + lx - ox) * this.dpr, (MARGIN + ly - oy) * this.dpr);
    const [vx0, vy0, vx1, vy1] = clip ?? [-MARGIN, -MARGIN, this.w + MARGIN, this.h + MARGIN];
    g.save();
    if (clip) { g.beginPath(); g.rect(vx0, vy0, vx1 - vx0, vy1 - vy0); g.clip(); }
    g.clearRect(vx0, vy0, vx1 - vx0, vy1 - vy0);
    const [x0, y0, x1, y1] = this.bounds(vx0, vy0, vx1, vy1), seen = m.visible(), z = this.cam.zoom;
    for (let s = x0 + y0; s <= x1 + y1; s++) {
      for (let x = Math.max(x0, s - y1); x <= Math.min(x1, s - y0); x++) {
        const y = s - x, k = key(x, y);
        if (!m.explored.has(k)) continue;
        const up = this.lift(x, y), [px, py] = this.point(x + 0.5, y + 0.5, up);
        if (px < vx0 - hw * 2 || py < vy0 - hh * 4 || px > vx1 + hw * 2 || py > vy1 + hh * 4) continue;
        const dug = m.dugAt(x, y), found = m.revealed.get(k), lit = seen.has(k);
        let c = dug ? DUG[dug]! : mix("#A8713F", "#E3B173", Math.min(1, m.elevAt(x, y) / 1.1));
        if (found?.res === "water") c = "#2E9BFF";
        else if (m.onSite(x, y)) c = "#77808C";
        if (!lit) c = mix(c.startsWith("rgb") ? toHex(c) : c, "#0B1420", 0.52);
        const im = this.tile(c, (x * 7 + y * 13) & 3);
        if (this.flat) { g.drawImage(im, px - hw * 0.7, py - hw * 0.7, hw * 1.4 + 1, hw * 1.4 + 1); continue; }
        // стенка вниз до соседа, который ближе к зрителю
        const wall = (nx: number, ny: number, side: 1 | -1) => {
          const d = m.inside(nx, ny) ? (up - this.lift(nx, ny)) * z : hh;
          if (d < 0.6) return;
          g.fillStyle = mix(c.startsWith("rgb") ? toHex(c) : c, "#1A0D06", side > 0 ? 0.55 : 0.38);
          g.beginPath();
          g.moveTo(px, py + hh); g.lineTo(px + side * hw, py); g.lineTo(px + side * hw, py + d); g.lineTo(px, py + hh + d);
          g.fill();
        };
        wall(x + 1, y, 1);
        wall(x, y + 1, -1);
        g.drawImage(im, px - hw - 1, py - hh - 1, hw * 2 + 2, hh * 2 + 2);
      }
    }
    g.restore();
    if (clip) return;
    m.touched = [];
    this.landSeen = new Set(seen);
    this.landKnown = m.explored.size;
    this.groundMs = performance.now() - t0;
    this.grounds++;
    // машина не успевает — снижаем чёткость, а не плавность
    this.slow = this.groundMs > 40 ? this.slow + 1 : Math.max(0, this.slow - 1);
    if (this.slow >= 3 && this.dpr > 1) { this.dpr = 1; this.resize(this.w, this.h); }
  }

  /** Машина сдвинулась: обновить лишь те клетки, где изменился обзор. */
  private fog() {
    const now = this.model.visible(), old = this.landSeen;
    if (now === this.fogDone && !this.model.touched.length) return;
    this.fogDone = now;
    // соседние клетки — одним прямоугольником 6×6, иначе разбросанный отряд перерисовал бы весь экран
    const spots = new Map<number, [number, number, number, number]>();
    const grow = (k: number) => {
      const [x, y] = unkey(k), [px, py] = this.point(x + 0.5, y + 0.5, this.lift(x, y)), id = key(Math.floor(x / 6), Math.floor(y / 6));
      const r = spots.get(id);
      if (!r) spots.set(id, [px, py, px, py]);
      else { r[0] = Math.min(r[0], px); r[1] = Math.min(r[1], py); r[2] = Math.max(r[2], px); r[3] = Math.max(r[3], py); }
    };
    for (const k of now) if (!old.has(k)) grow(k);
    for (const k of old) if (!now.has(k)) grow(k);
    this.model.touched.forEach(grow);
    this.model.touched = [];
    if (!spots.size) { if (this.landKnown !== this.model.explored.size) this.drawLand(); return; }
    const px = Math.ceil(this.hw) + 2, up = Math.ceil(this.hh + 32 * this.cam.zoom), down = up + Math.ceil(50 * this.cam.zoom);
    const { ox, oy } = this.origin(), dx = ox - this.landAt.ox, dy = oy - this.landAt.oy;
    for (const [ax, ay, bx, by] of spots.values()) {
      const c = [Math.max(ax - px, dx - MARGIN), Math.max(ay - up, dy - MARGIN), Math.min(bx + px, dx + this.w + MARGIN), Math.min(by + down, dy + this.h + MARGIN)].map(Math.round) as [number, number, number, number];
      if (c[0] < c[2] && c[1] < c[3]) this.drawLand(c);
    }
    this.landSeen = new Set(now);
    this.landKnown = this.model.explored.size;
  }

  // ── кадр ──────────────────────────────────────────────────────────────────
  private diamond(x: number, y: number, up: number, inset = 0) {
    const g = this.ctx, a = inset, b = 1 - inset;
    g.beginPath();
    ([[a, a], [b, a], [b, b], [a, b]] as Cell[]).forEach(([i, j], n) => { const p = this.point(x + i, y + j, up); if (n) g.lineTo(...p); else g.moveTo(...p); });
    g.closePath();
  }
  private box(x: number, y: number, base: number, tall: number, color: string, inset = 0.06) {
    const g = this.ctx, a = inset, b = 1 - inset, top = base + tall;
    if (!this.flat) {
      const side = (p: Cell, q: Cell, dark: number) => {
        g.fillStyle = mix(color, "#050A12", dark);
        g.beginPath();
        g.moveTo(...this.point(x + p[0], y + p[1], top)); g.lineTo(...this.point(x + q[0], y + q[1], top));
        g.lineTo(...this.point(x + q[0], y + q[1], base)); g.lineTo(...this.point(x + p[0], y + p[1], base));
        g.fill();
      };
      side([a, b], [b, b], 0.35);
      side([b, b], [b, a], 0.55);
    }
    this.diamond(x, y, top, inset);
    g.fillStyle = color;
    g.fill();
  }
  /** Значок-эмодзи рисуется текстом один раз, дальше копируется картинкой. */
  private icon(ch: string, size: number, x: number, y: number) {
    let t = this.tiles.get(ch);
    const w = Math.ceil(size * 1.6);
    if (!t) {
      t = document.createElement("canvas");
      t.width = t.height = Math.ceil(w * this.dpr);
      const q = t.getContext("2d")!;
      q.scale(this.dpr, this.dpr);
      q.font = `${size}px sans-serif`;
      q.textAlign = "center";
      q.textBaseline = "middle";
      q.fillText(ch, w / 2, w / 2);
      this.tiles.set(ch, t);
    }
    this.ctx.drawImage(t, x - w / 2, y - w / 2, w, w);
  }
  private building(b: Building) {
    const [x, y] = b.center, base = this.lift(x, y), c = BUILD_COLOR[b.type], g = this.ctx;
    for (let i = 0; i < b.height; i++) this.box(x, y, base + i * 15, 14, i % 2 ? mixHex(c, "#FFFFFF", 0.14) : c, 0.05 + i * (b.height > 3 ? 0.035 : 0.02));
    if (this.flat) return;
    const [px, py] = this.point(x + 0.5, y + 0.5, base + b.height * 15);
    g.fillStyle = b.connected ? "#3DFF8A" : "#FFB000";
    g.beginPath();
    g.arc(px, py, Math.max(2, 3 * this.cam.zoom), 0, 7);
    g.fill();
  }

  /** Где машина стоит на экране: между клетками она едет плавно. */
  unitPoint(u: Unit, k: number, from: Map<string, Cell>): { px: number; py: number; h: number } {
    const p = from.get(u.uid), far = !p || Math.abs(p[0] - u.x) + Math.abs(p[1] - u.y) > 4;
    const x = far ? u.x : p[0] + (u.x - p[0]) * k, y = far ? u.y : p[1] + (u.y - p[1]) * k;
    const up = far ? this.lift(u.x, u.y) : this.lift(...p) * (1 - k) + this.lift(u.x, u.y) * k;
    const [px, py] = this.point(x + 0.5, y + 0.5, up);
    return { px, py, h: Math.max(20, Math.min(220, 44 * this.cam.zoom * unitScale(u.level))) };
  }

  draw(k: number, from: Map<string, Cell>) {
    if (!this.w || !this.h) return;
    const g = this.ctx, m = this.model, { ox, oy } = this.origin();
    const id = `${m.landRev}|${this.cam.zoom}|${this.flat}|${m.w}x${m.h}`;
    if (id !== this.landKey || Math.abs(ox - this.landAt.ox) > MARGIN || Math.abs(oy - this.landAt.oy) > MARGIN) {
      this.drawLand();
      this.landKey = id;
    } else this.fog();
    this.frames++;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.fillStyle = "#060C16";
    g.fillRect(0, 0, this.canvas.width, this.canvas.height);
    g.drawImage(this.land, Math.round((ox - this.landAt.ox - MARGIN) * this.dpr), Math.round((oy - this.landAt.oy - MARGIN) * this.dpr));
    g.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);

    const seen = m.visible(), z = this.cam.zoom, z1 = Math.max(9, 13 * z);
    const inView = (x: number, y: number) => { const [px, py] = this.point(x + 0.5, y + 0.5); return px > -80 && py > -160 && px < this.w + 80 && py < this.h + 160; };
    g.textAlign = "center";
    g.textBaseline = "middle";

    // разметка: стройплощадка, чертежи платформ, связи зданий
    g.lineWidth = 1;
    for (const [x, y] of m.siteCells()) if (inView(x, y) && !m.blocks.has(key(x, y))) { this.diamond(x, y, this.lift(x, y), 0.08); g.strokeStyle = "#FFB000"; g.stroke(); }
    const goal = m.priority;
    // чертежи — только ближайшие к отряду: сотня рамок и слепит, и тормозит
    const me = m.active, dist = (p: { center: Cell }) => Math.abs(p.center[0] - me.x) + Math.abs(p.center[1] - me.y);
    const plans = m.platforms.filter((p) => !p.complete && (p === goal || inView(...p.center))).sort((a, b) => Number(b === goal) - Number(a === goal) || dist(a) - dist(b)).slice(0, 8);
    for (const p of plans) {
      g.strokeStyle = RES_COLOR[p.resource];
      g.setLineDash(p === goal ? [] : [4, 4]);
      g.lineWidth = p === goal ? 2 : 1;
      for (const [x, y] of platformCells(p)) if (!p.built.has(key(x, y)) && m.inside(x, y)) { this.diamond(x, y, this.lift(x, y), 0.12); g.stroke(); }
    }
    g.setLineDash([]);
    if (m.buildings.length > 1) {
      g.strokeStyle = "rgba(61,255,138,.5)";
      g.lineWidth = 1.5;
      m.buildings.forEach((a, i) => m.buildings.slice(i + 1).forEach((b) => {
        if (Math.abs(a.center[0] - b.center[0]) + Math.abs(a.center[1] - b.center[1]) > 6) return;
        g.beginPath();
        g.moveTo(...this.point(a.center[0] + 0.5, a.center[1] + 0.5, this.lift(...a.center)));
        g.lineTo(...this.point(b.center[0] + 0.5, b.center[1] + 0.5, this.lift(...b.center)));
        g.stroke();
      }));
    }
    for (const [c, ttl] of m.worm.trail) {
      if (!seen.has(c)) continue;
      const [x, y] = unkey(c);
      this.diamond(x, y, this.lift(x, y) + 2, 0.2);
      g.fillStyle = `rgba(199,154,74,${0.15 + ttl * 0.045})`;
      g.fill();
    }
    if (this.hover) { this.diamond(...this.hover, this.lift(...this.hover), 0.03); g.strokeStyle = "#D6F4FF"; g.lineWidth = 1.5; g.stroke(); }
    for (const u of m.units) {
      if (!u.path.length || !m.selected.has(u.uid)) continue;
      const [tx, ty] = u.path[u.path.length - 1]!;
      this.diamond(tx, ty, this.lift(tx, ty), 0.25);
      g.strokeStyle = "#3DFF8A";
      g.stroke();
    }

    // объекты от дальних к ближним
    const items: [number, () => void][] = [];
    for (const [c, f] of m.revealed) {
      const [x, y] = unkey(c);
      if (inView(x, y)) items.push([x + y, () => { const [px, py] = this.point(x + 0.5, y + 0.5, this.lift(x, y)); this.icon(RES_ICON[f.res], z1 * 1.2, px, py); }]);
    }
    for (const c of m.spiceCells) {
      const [x, y] = unkey(c);
      if (m.explored.has(c) && inView(x, y)) items.push([x + y, () => { const [px, py] = this.point(x + 0.5, y + 0.5, this.lift(x, y) + 4); this.icon("✨", z1 * 1.2, px, py); }]);
    }
    for (const c of m.blocks) { const [x, y] = unkey(c); if (inView(x, y)) items.push([x + y, () => this.box(x, y, this.lift(x, y), 9, "#A9B4C0")]); }
    for (const p of m.platforms) {
      const tall = p.complete ? 7 * p.height : 8;
      for (const c of p.built) { const [x, y] = unkey(c); if (inView(x, y)) items.push([x + y, () => this.box(x, y, this.lift(x, y), tall, p.complete ? RES_COLOR[p.resource] : "#8B95A1")]); }
    }
    for (const b of m.buildings) if (inView(...b.center)) items.push([b.center[0] + b.center[1] + 0.1, () => this.building(b)]);
    const w = m.worm;
    if (w.alive && seen.has(key(w.x, w.y))) items.push([w.x + w.y + 0.2, () => {
      const [px, py] = this.point(w.x + 0.5, w.y + 0.5, this.lift(w.x, w.y));
      g.fillStyle = "#C79A4A";
      g.strokeStyle = "#FFB000";
      g.lineWidth = 2;
      for (let i = 2; i >= 0; i--) { g.beginPath(); g.ellipse(px + i * 7 * z, py - (10 - i * 3) * z, (11 - i * 2) * z, (9 - i * 2) * z, 0, 0, 7); g.fill(); g.stroke(); }
    }]);
    for (const u of m.units) items.push([u.x + u.y + 0.3, () => this.unit(u, k, from)]);
    items.sort((a, b) => a[0] - b[0]);
    for (const [, f] of items) f();

    if (this.drag) {
      const { x0, y0, x1, y1 } = this.drag;
      g.fillStyle = "rgba(0,229,255,.12)";
      g.strokeStyle = "#00E5FF";
      g.lineWidth = 1;
      g.fillRect(x0, y0, x1 - x0, y1 - y0);
      g.strokeRect(x0, y0, x1 - x0, y1 - y0);
    }
  }

  private unit(u: Unit, k: number, from: Map<string, Cell>) {
    const g = this.ctx, { px, py, h } = this.unitPoint(u, k, from), on = this.model.selected.has(u.uid);
    if (px < -h || py < -h || px > this.w + h || py > this.h + h) return;
    g.fillStyle = "rgba(3,6,12,.35)";
    g.beginPath();
    g.ellipse(px, py, h * 0.36, h * 0.17, 0, 0, 7);
    g.fill();
    if (on) { g.strokeStyle = "#3DFF8A"; g.lineWidth = 2; g.stroke(); }
    const im = robotImage(u.level, this.wake);
    if (im) { const w = (h * im.naturalWidth) / im.naturalHeight; g.drawImage(im, px - w / 2, py - h * 0.88, w, h); }
    else { g.fillStyle = "#D6F4FF"; g.beginPath(); g.arc(px, py - h * 0.35, h * 0.25, 0, 7); g.fill(); }
    if (u.hp < 100) {
      g.fillStyle = "#15314D"; g.fillRect(px - 16, py - h - 4, 32, 4);
      g.fillStyle = u.hp > 50 ? "#3DFF8A" : "#FF3B5C"; g.fillRect(px - 16, py - h - 4, 0.32 * u.hp, 4);
    }
    if (u.mode !== "manual") { g.font = `${Math.max(9, 10 * this.cam.zoom)}px sans-serif`; g.fillStyle = "#00E5FF"; g.fillText("⟳", px + h * 0.34, py - h * 0.7); }
  }
}

function toHex(rgb: string): string {
  return "#" + rgb.slice(4, -1).split(",").map((v) => Number(v).toString(16).padStart(2, "0")).join("");
}
const mixHex = (a: string, b: string, k: number) => toHex(mix(a, b, k));

/** Миникарта: один пиксель на клетку, масштабирует браузер. */
export function drawMinimap(cv: HTMLCanvasElement, m: TrainerModel) {
  const g = cv.getContext("2d");
  if (!g) return;
  if (cv.width !== m.w || cv.height !== m.h) { cv.width = m.w; cv.height = m.h; }
  const im = g.createImageData(m.w, m.h), px = new Uint32Array(im.data.buffer);
  px.fill(0xff160c06);
  const seen = m.visible();
  for (const k of m.explored) {
    const [x, y] = unkey(k);
    px[y * m.w + x] = m.dugAt(x, y) ? 0xff22385e : seen.has(k) ? 0xff5f93c4 : 0xff33506b;
  }
  const dot = (x: number, y: number, c: number) => { if (m.inside(x, y)) px[y * m.w + x] = c; };
  for (const [x, y] of m.siteCells()) dot(x, y, 0xffb4a69a);
  for (const k of m.blocks) dot(...unkey(k), 0xffffffff);
  for (const k of m.platformBlocks) dot(...unkey(k), 0xffffe500);
  for (const k of m.revealed.keys()) dot(...unkey(k), 0xffff9b2e);
  for (const b of m.buildings) dot(...b.center, 0xff00b0ff);
  if (seen.has(key(m.worm.x, m.worm.y))) dot(m.worm.x, m.worm.y, 0xff5c3bff);
  for (const u of m.units) for (const [dx, dy] of [[0, 0], [1, 0], [0, 1], [1, 1]] as Cell[]) dot(u.x + dx, u.y + dy, 0xff8aff3d);
  g.putImageData(im, 0, 0);
}
