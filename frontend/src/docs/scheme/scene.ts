/**
 * Раскладка блок-схем и макетов — повтор stamina/scheme_core.py. Эталон там: меняете число здесь или там —
 * сверка scene.test.ts по общим примерам покажет расхождение.
 */
import {
  type Block, type Flow, type FlowEdge, type FlowNode, GRID, type Item, type Page, type PageScene, type Prim, type Scene,
  type Side, type Site,
} from "./types";

const FONT = 14;
const LINE = 18;
const CHAR = 0.6;
const STUB = 18;
const AROUND = 26;
export const AVOID_LIMIT = 200_000;
export const DESKTOP = 1200;
export const PHONE = 390;

const div = (a: number, b: number) => Math.floor(a / b);
export const rnd = (v: number) => Math.floor(v + 0.5);
/** Длина в символах, как в Python: эмодзи — один знак. */
const chars = (s: string) => Array.from(s);
const len = (s: string) => chars(s).length;
const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);

export function wrap(text: string, width: number, size: number): string[] {
  const per = Math.max(1, Math.floor(width / (CHAR * size) + 1e-6));
  const out: string[] = [];
  for (const para of text.split("\n")) {
    let line = "";
    for (let word of para.split(" ")) {
      while (len(word) > per) {
        if (line) {
          out.push(line);
          line = "";
        }
        const cs = chars(word);
        out.push(cs.slice(0, per).join(""));
        word = cs.slice(per).join("");
      }
      if (!line) line = word;
      else if (len(line) + 1 + len(word) <= per) line += " " + word;
      else {
        out.push(line);
        line = word;
      }
    }
    out.push(line);
  }
  return out;
}

const T = (x: number, y: number, s: string, size: number, color: string, a: "m" | "l" = "m", b = false): Prim =>
  ({ k: "text", x, y, s, size, color, a, b });
const R = (x: number, y: number, w: number, h: number, fill = "", stroke = "", r = 0, sw = 2, dash = false) =>
  ({ k: "rect" as const, x, y, w, h, r, fill, stroke, sw, dash });
const E = (x: number, y: number, w: number, h: number, fill = "", stroke = "", sw = 2): Prim =>
  ({ k: "ellipse", x, y, w, h, fill, stroke, sw });
const P = (pts: number[][], fill = "", stroke = "", sw = 2): Prim => ({ k: "poly", pts, fill, stroke, sw });
const L = (pts: number[][], stroke = "line", sw = 2, dash = false): Prim => ({ k: "line", pts, stroke, sw, dash });

// -- блок-схема ---------------------------------------------------------------------------
function box(n: FlowNode): [number, number, number, number] {
  const { x, y, w, h, shape: s } = n;
  if (s === "if") return [x + div(w, 4), y + div(h, 4), w - 2 * div(w, 4), h - 2 * div(h, 4)];
  if (s === "db") return [x + 8, y + 20, w - 16, h - 30];
  if (s === "user") return [x, y + 48, w, h - 48];
  if (s === "frame") return [x + 10, y + 6, w - 20, 24];
  const pad = s === "start" ? 14 : s === "io" ? 24 : s === "service" ? 18 : s === "note" ? 10 : 8;
  return [x + pad, y + 4, w - 2 * pad, h - 8];
}

export function fitHeight(n: FlowNode): number {
  const [, , w, h] = box(n);
  if (n.shape === "frame") return n.h;
  const need = wrap(n.text, w, FONT).length * LINE;
  if (need <= h) return n.h;
  const extra = (need - h) * (n.shape === "if" ? 2 : 1);
  return Math.min(3000, div(n.h + extra + 2 * GRID - 1, 2 * GRID) * (2 * GRID));
}

export function nodeScene(n: FlowNode): Prim[] {
  const { x, y, w, h, shape } = n;
  const f = "f:" + n.color;
  const s = "s:" + n.color;
  const mx = x + div(w, 2);
  let out: Prim[];
  switch (shape) {
    case "start":
      out = [R(x, y, w, h, f, s, div(Math.min(w, h), 2))];
      break;
    case "if":
      out = [P([[mx, y], [x + w, y + div(h, 2)], [mx, y + h], [x, y + div(h, 2)]], f, s)];
      break;
    case "io":
      out = [P([[x + 16, y], [x + w, y], [x + w - 16, y + h], [x, y + h]], f, s)];
      break;
    case "db":
      out = [E(x, y + h - 20, w, 20, f, s), R(x, y + 10, w, h - 20, f), L([[x, y + 10], [x, y + h - 10]], s),
        L([[x + w, y + 10], [x + w, y + h - 10]], s), E(x, y, w, 20, f, s)];
      break;
    case "service":
      out = [R(x, y, w, h, f, s, 4), L([[x + 10, y], [x + 10, y + h]], s), L([[x + w - 10, y], [x + w - 10, y + h]], s)];
      break;
    case "user":
      out = [E(mx - 10, y, 20, 20, f, s), P([[mx - 20, y + 46], [mx - 14, y + 26], [mx + 14, y + 26], [mx + 20, y + 46]], f, s)];
      break;
    case "note":
      out = [P([[x, y], [x + w - 14, y], [x + w, y + 14], [x + w, y + h], [x, y + h]], f, s),
        L([[x + w - 14, y], [x + w - 14, y + 14], [x + w, y + 14]], s)];
      break;
    case "frame":
      out = [R(x, y, w, h, "", s, 8, 2, true)];
      break;
    default:
      out = [R(x, y, w, h, f, s, 4)];
  }
  const [bx, by, bw, bh] = box(n);
  let lines = n.text ? wrap(n.text, bw, FONT) : [];
  const room = Math.max(1, div(bh, LINE));
  if (lines.length > room) {
    lines = lines.slice(0, room);
    lines[room - 1] = chars(lines[room - 1]).slice(0, -1).join("") + "…";
  }
  if (shape === "frame") return [...out, ...lines.slice(0, 1).map((ln) => T(bx, by + 12, ln, FONT, s, "l", true))];
  const top = by + (shape === "user" ? 0 : rnd((bh - lines.length * LINE) / 2));
  return [...out, ...lines.map((ln, i) => T(bx + div(bw, 2), top + i * LINE + div(LINE, 2), ln, FONT, "ink"))];
}

const DIR: Record<Side, [number, number]> = { t: [0, -1], b: [0, 1], l: [-1, 0], r: [1, 0] };

export function anchor(n: FlowNode, side: Side): [number, number] {
  const { x, y, w, h } = n;
  if (n.shape === "user" && (side === "l" || side === "r")) return [x + div(w, 2) + (side === "r" ? 24 : -24), y + 30];
  if (side === "t") return [x + div(w, 2), y];
  if (side === "b") return [x + div(w, 2), y + h];
  return side === "l" ? [x, y + div(h, 2)] : [x + w, y + div(h, 2)];
}

export function autoSides(a: FlowNode, b: FlowNode): [Side, Side] {
  const apart = b.x >= a.x + a.w || b.x + b.w <= a.x;
  const right = b.x + div(b.w, 2) >= a.x + div(a.w, 2);
  if (b.y >= a.y + a.h) return a.shape === "if" && apart ? [right ? "r" : "l", "t"] : ["b", "t"];
  if (b.y + b.h <= a.y && !apart) return ["r", "r"];
  return right ? ["r", "l"] : ["l", "r"];
}

const crosses = (x1: number, y1: number, x2: number, y2: number, n: FlowNode) =>
  Math.min(x1, x2) < n.x + n.w - 1 && Math.max(x1, x2) > n.x + 1 && Math.min(y1, y2) < n.y + n.h - 1 && Math.max(y1, y2) > n.y + 1;

function tidy(pts: number[][]): number[][] {
  const out: number[][] = [];
  for (const p of pts) {
    const b = out[out.length - 1];
    if (b && b[0] === p[0] && b[1] === p[1]) continue;
    if (out.length >= 2) {
      const a = out[out.length - 2];
      if ((a[0] === b[0] && b[0] === p[0] && (b[1] - a[1]) * (p[1] - b[1]) > 0)
        || (a[1] === b[1] && b[1] === p[1] && (b[0] - a[0]) * (p[0] - b[0]) > 0)) {
        out[out.length - 1] = p;
        continue;
      }
    }
    out.push(p);
  }
  return out;
}

export function route(a: FlowNode, b: FlowNode, fs?: Side, ts?: Side, others: FlowNode[] = []): number[][] {
  const auto = autoSides(a, b);
  const f = fs ?? auto[0];
  const t = ts ?? auto[1];
  const s = anchor(a, f);
  const e = anchor(b, t);
  let stub = STUB;
  if (DIR[f][0] + DIR[t][0] === 0 && DIR[f][1] + DIR[t][1] === 0) {
    const gap = (e[0] - s[0]) * DIR[f][0] + (e[1] - s[1]) * DIR[f][1];
    if (gap >= 0) stub = Math.max(1, Math.min(STUB, div(gap, 2)));
  }
  const p = [s[0] + DIR[f][0] * stub, s[1] + DIR[f][1] * stub];
  const q = [e[0] + DIR[t][0] * stub, e[1] + DIR[t][1] * stub];
  const mx = div(p[0] + q[0], 2);
  const my = div(p[1] + q[1], 2);
  const left = Math.min(a.x, b.x) - AROUND;
  const right = Math.max(a.x + a.w, b.x + b.w) + AROUND;
  const top = Math.min(a.y, b.y) - AROUND;
  const low = Math.max(a.y + a.h, b.y + b.h) + AROUND;
  const ways = [
    [[q[0], p[1]]], [[p[0], q[1]]], [[mx, p[1]], [mx, q[1]]], [[p[0], my], [q[0], my]],
    [[right, p[1]], [right, q[1]]], [[left, p[1]], [left, q[1]]], [[p[0], low], [q[0], low]], [[p[0], top], [q[0], top]],
  ];
  const near = others.filter((n) => n.x < right + AROUND && n.x + n.w > left - AROUND && n.y < low + AROUND && n.y + n.h > top - AROUND);
  let best: number[][] = [];
  let bestCost = Infinity;
  for (const way of ways) {
    const pts = tidy([s, p, ...way, q, e]);
    let cost = 40 * pts.length;
    for (let i = 0; i < pts.length - 1; i++) {
      const [x1, y1] = pts[i];
      const [x2, y2] = pts[i + 1];
      cost += Math.abs(x2 - x1) + Math.abs(y2 - y1);
      if (i && ((x1 === x2 && x2 === pts[i - 1][0]) || (y1 === y2 && y2 === pts[i - 1][1]))) cost += 5000;
      cost += 3000 * (Number(crosses(x1, y1, x2, y2, a)) + Number(crosses(x1, y1, x2, y2, b)));
      for (const n of near) if (crosses(x1, y1, x2, y2, n)) cost += 600;
    }
    if (cost < bestCost) {
      best = pts;
      bestCost = cost;
    }
  }
  return best;
}

function arrow(tip: number[], before: number[]): Prim {
  const dx = Math.sign(tip[0] - before[0]);
  const dy = Math.sign(tip[1] - before[1]);
  const [x, y] = tip;
  return P([[x, y], [x - 10 * dx - 5 * dy, y - 10 * dy - 5 * dx], [x - 10 * dx + 5 * dy, y - 10 * dy + 5 * dx]], "line");
}

export function labelAt(pts: number[][]): [number, number] {
  let size = -1;
  let at: [number, number] = [0, 0];
  for (let i = 0; i < pts.length - 1; i++) {
    const [x1, y1] = pts[i];
    const [x2, y2] = pts[i + 1];
    const d = Math.abs(x2 - x1) + Math.abs(y2 - y1);
    if (d > size) {
      size = d;
      at = [div(x1 + x2, 2), div(y1 + y2, 2)];
    }
  }
  return at;
}

export function edgeRoute(e: FlowEdge, byId: Map<string, FlowNode>, others: FlowNode[] = []): number[][] {
  return route(byId.get(e.from)!, byId.get(e.to)!, e.fs, e.ts, others);
}

export function edgeScene(e: FlowEdge, byId: Map<string, FlowNode>, others: FlowNode[] = []): Prim[] {
  const pts = edgeRoute(e, byId, others);
  const out: Prim[] = [L(pts, "line", 2, Boolean(e.dash))];
  if (e.arrow !== "none") out.push(arrow(pts[pts.length - 1], pts[pts.length - 2]));
  if (e.arrow === "both") out.push(arrow(pts[0], pts[1]));
  if (e.text) {
    const [x, y] = labelAt(pts);
    const w = Math.ceil(len(e.text) * 12 * CHAR) + 8;
    out.push(R(x - div(w, 2), y - 9, w, 18, "paper"), T(x, y, e.text, 12, "ink"));
  }
  return out;
}

export function obstacles(data: Flow, e: FlowEdge): FlowNode[] {
  if (data.nodes.length * data.edges.length > AVOID_LIMIT) return [];
  return data.nodes.filter((n) => n.shape !== "frame" && n.id !== e.from && n.id !== e.to);
}

export function bounds(items: (Prim | FlowNode)[]): [number, number, number, number] {
  let x1 = Infinity, y1 = Infinity, x2 = -Infinity, y2 = -Infinity;
  const add = (x: number, y: number) => {
    x1 = Math.min(x1, x);
    y1 = Math.min(y1, y);
    x2 = Math.max(x2, x);
    y2 = Math.max(y2, y);
  };
  for (const it of items) {
    if ("w" in it) {
      add(it.x, it.y);
      add(it.x + it.w, it.y + it.h);
    } else if ("pts" in it) for (const p of it.pts) add(p[0], p[1]);
  }
  return x1 === Infinity ? [0, 0, 400, 200] : [x1, y1, x2, y2];
}

export function flowScene(data: Flow): Scene {
  const byId = new Map(data.nodes.map((n) => [n.id, n]));
  const items: Prim[] = [];
  const add = (ref: string, more: Prim[]) => {
    for (const it of more) items.push({ ...it, ref });
  };
  for (const n of data.nodes) if (n.shape === "frame") add(n.id, nodeScene(n));
  for (const e of data.edges) add(e.id, edgeScene(e, byId, obstacles(data, e)));
  for (const n of data.nodes) if (n.shape !== "frame") add(n.id, nodeScene(n));
  const [x1, y1, x2, y2] = bounds([...items, ...data.nodes]);
  return { x: x1 - 24, y: y1 - 24, w: x2 - x1 + 48, h: y2 - y1 + 48, items };
}

// -- макет сайта ------------------------------------------------------------------------------
class Pen {
  items: Prim[] = [];
  hits: PageScene["hits"] = [];
  pad: number;
  constructor(public w: number, public phone: boolean, public y: number) {
    this.pad = phone ? 20 : 80;
  }

  para(text: string, size: number, color = "w:ink", bold = false, center = false, x = this.pad, w = this.w - 2 * this.pad) {
    const step = rnd(size * 1.4);
    for (const ln of text ? wrap(text, w, size) : []) {
      this.items.push(T(center ? x + div(w, 2) : x, this.y + div(step, 2), ln, size, color, center ? "m" : "l", bold));
      this.y += step;
    }
  }

  link(x: number, y: number, w: number, h: number, to: string) {
    if (to) this.hits.push({ x, y, w, h, to });
  }

  buttons(items: Item[]) {
    const h = 44, size = 15, gap = 12;
    const room = this.w - 2 * this.pad;
    const rows: [Item, number][][] = [[]];
    let used = 0;
    for (const it of items) {
      const w = this.phone ? room : Math.min(room, Math.ceil(len(it.text) * size * CHAR) + 48);
      if (rows[rows.length - 1].length && used + gap + w > room) {
        rows.push([]);
        used = 0;
      }
      const row = rows[rows.length - 1];
      row.push([it, w]);
      used += w + (row.length > 1 ? gap : 0);
    }
    let first = true;
    for (const row of rows) {
      if (!row.length) continue;
      const total = sum(row.map(([, w]) => w)) + gap * (row.length - 1);
      let x = div(this.w - total, 2);
      for (const [it, w] of row) {
        const s = wrap(it.text, w - 16, size)[0];
        this.items.push(R(x, this.y, w, h, first ? "w:accent" : "w:bg", "w:accent", 8),
          T(x + div(w, 2), this.y + div(h, 2), s, size, first ? "w:on" : "w:accent", "m", true));
        this.link(x, this.y, w, h, it.to);
        x += w + gap;
        first = false;
      }
      this.y += h + gap;
    }
    if (!first) this.y -= gap;
  }

  title(b: Block, center = false) {
    if (b.title) {
      this.para(b.title, this.phone ? 22 : 28, "w:ink", true, center);
      this.y += 10;
    }
  }
}

const DRAW: Record<Block["type"], (p: Pen, b: Block) => void> = {
  header(p, b) {
    const y = p.y, h = 72, size = 15;
    p.items.push(R(0, y, p.w, h, "w:bg"));
    const widths = b.items.map((i) => Math.ceil(len(i.text) * size * CHAR));
    const room = p.w - 2 * p.pad;
    const title = wrap(b.title, room - 60, 20)[0];
    const free = room - Math.ceil(len(title) * 20 * CHAR) - 40;
    p.items.push(T(p.pad, y + div(h, 2), title, 20, "w:ink", "l", true));
    if (b.items.length && (p.phone || sum(widths) + 28 * (widths.length - 1) > free)) {
      for (let i = 0; i < 3; i++) p.items.push(L([[p.w - p.pad - 26, y + 28 + 8 * i], [p.w - p.pad, y + 28 + 8 * i]], "w:ink", 3));
    } else {
      let x = p.w - p.pad - sum(widths) - 28 * (widths.length - 1);
      b.items.forEach((it, i) => {
        p.items.push(T(x, y + div(h, 2), it.text, size, it.to ? "w:accent" : "w:muted", "l"));
        p.link(x, y + 20, widths[i], 32, it.to);
        x += widths[i] + 28;
      });
    }
    p.items.push(L([[0, y + h], [p.w, y + h]], "w:line", 1));
    p.y = y + h;
  },
  menu(p, b) {
    const y = p.y, size = 15;
    const room = p.w - 2 * p.pad;
    const rows: [Item, number][][] = [[]];
    let used = 0;
    for (const it of b.items) {
      const w = Math.min(room, Math.ceil(len(it.text) * size * CHAR));
      if (rows[rows.length - 1].length && (p.phone || used + 28 + w > room)) {
        rows.push([]);
        used = 0;
      }
      const row = rows[rows.length - 1];
      row.push([it, w]);
      used += w + (row.length > 1 ? 28 : 0);
    }
    const h = 44 * rows.length;
    p.items.push(R(0, y, p.w, h, "w:soft"));
    rows.forEach((row, r) => {
      let x = p.phone ? p.pad : div(p.w - sum(row.map(([, w]) => w)) - 28 * Math.max(0, row.length - 1), 2);
      for (const [it, w] of row) {
        p.items.push(T(x, y + 44 * r + 22, wrap(it.text, room, size)[0], size, it.to ? "w:accent" : "w:ink", "l"));
        p.link(x, y + 44 * r + 6, w, 32, it.to);
        x += w + 28;
      }
    });
    p.y = y + h;
  },
  hero(p, b) {
    const back = R(0, p.y, p.w, 0, "w:soft");
    p.items.push(back);
    p.y += p.phone ? 40 : 80;
    p.para(b.title, p.phone ? 28 : 42, "w:ink", true, true);
    p.y += 12;
    p.para(b.text, p.phone ? 16 : 18, "w:muted", false, true);
    if (b.items.length) {
      p.y += 24;
      p.buttons(b.items);
    }
    p.y += p.phone ? 40 : 80;
    back.h = p.y - back.y;
  },
  text(p, b) {
    p.y += 32;
    p.title(b);
    p.para(b.text, 16);
    p.y += 32;
  },
  image(p, b) {
    p.y += 24;
    const x = p.pad, y = p.y, w = p.w - 2 * p.pad, h = p.phone ? 200 : 360;
    p.items.push(R(x, y, w, h, "w:soft", "w:line", 0, 2), L([[x, y], [x + w, y + h]], "w:line", 1), L([[x + w, y], [x, y + h]], "w:line", 1));
    if (b.title) {
      const s = wrap(b.title, w - 40, 16)[0];
      const lw = Math.ceil(len(s) * 16 * CHAR) + 20;
      p.items.push(R(x + div(w - lw, 2), y + div(h, 2) - 15, lw, 30, "w:bg"), T(x + div(w, 2), y + div(h, 2), s, 16, "w:muted"));
    }
    p.y = y + h;
    if (b.text) {
      p.y += 10;
      p.para(b.text, 14, "w:muted", false, true);
    }
    p.y += 24;
  },
  cards(p, b) {
    p.y += 32;
    p.title(b, true);
    p.para(b.text, 16, "w:muted", false, true);
    if (b.text) p.y += 10;
    const cols = p.phone ? 1 : Math.max(1, Math.min(3, b.items.length));
    const gap = 20;
    const w = div(p.w - 2 * p.pad - gap * (cols - 1), cols);
    for (let at = 0; at < b.items.length; at += cols) {
      const top = p.y;
      let low = p.y;
      const backs: [ReturnType<typeof R>, string][] = [];
      b.items.slice(at, at + cols).forEach((it, c) => {
        const x = p.pad + c * (w + gap);
        const back = R(x, top, w, 0, "w:bg", "w:line", 10, 1);
        backs.push([back, it.to]);
        p.items.push(back);
        p.y = top + 18;
        p.para(it.text, 17, it.to ? "w:accent" : "w:ink", true, false, x + 18, w - 36);
        if (it.note) {
          p.y += 6;
          p.para(it.note, 14, "w:muted", false, false, x + 18, w - 36);
        }
        low = Math.max(low, p.y + 18);
      });
      for (const [back, to] of backs) {
        back.h = low - top;
        p.link(back.x, top, w, low - top, to);
      }
      p.y = low + gap;
    }
    if (b.items.length) p.y -= gap;
    p.y += 32;
  },
  form(p, b) {
    p.y += 32;
    p.title(b, true);
    const w = Math.min(520, p.w - 2 * p.pad);
    const x = div(p.w - w, 2);
    for (const it of b.items) {
      p.para(it.text, 14, "w:muted", false, false, x, w);
      p.items.push(R(x, p.y + 4, w, 42, "w:bg", "w:line", 6, 1));
      if (it.note) p.items.push(T(x + 12, p.y + 25, wrap(it.note, w - 24, 14)[0], 14, "w:line", "l"));
      p.y += 60;
    }
    if (b.text) {
      p.items.push(R(x, p.y, w, 44, "w:accent", "w:accent", 8), T(x + div(w, 2), p.y + 22, wrap(b.text, w - 16, 15)[0], 15, "w:on", "m", true));
      p.y += 44;
    }
    p.y += 32;
  },
  buttons(p, b) {
    p.y += 24;
    p.title(b, true);
    p.buttons(b.items);
    p.y += 24;
  },
  footer(p, b) {
    const back = R(0, p.y, p.w, 0, "w:soft");
    p.items.push(back, L([[0, p.y], [p.w, p.y]], "w:line", 1));
    p.y += 24;
    if (b.title) p.para(b.title, 16, "w:ink", true);
    for (const it of b.items) {
      const top = p.y;
      p.para(it.text, 14, it.to ? "w:accent" : "w:muted");
      p.link(p.pad, top, p.w - 2 * p.pad, p.y - top, it.to);
    }
    if (b.text) {
      p.y += 6;
      p.para(b.text, 13, "w:muted");
    }
    p.y += 24;
    back.h = p.y - back.y;
  },
};

export function pageScene(_data: Site, page: Page, phone = false): PageScene {
  const w = phone ? PHONE : DESKTOP;
  const back = R(0, 0, w, 0, "w:bg");
  const items: Prim[] = [back];
  const blocks: PageScene["blocks"] = [];
  const hits: PageScene["hits"] = [];
  let y = 0;
  for (const b of page.blocks) {
    const p = new Pen(w, phone, y);
    DRAW[b.type](p, b);
    const h = Math.max(24, p.y - y);
    for (const it of p.items) items.push(Object.assign(it, { ref: b.id }));
    hits.push(...p.hits);
    blocks.push({ id: b.id, y, h });
    y += h;
  }
  back.h = Math.max(y, phone ? 700 : 600);
  return { x: 0, y: 0, w, h: back.h, items, blocks, hits };
}

/** Цвет роли на экране: схема — в цветах скина, макет — светлый лист, как настоящая страница. */
const WEB: Record<string, string> = {
  "w:bg": "#FFFFFF", "w:ink": "#1D2330", "w:muted": "#5B6675", "w:line": "#CBD3DE", "w:soft": "#F3F5F9", "w:on": "#FFFFFF",
};
export const ACCENTS: Record<string, string> = {
  blue: "#2F6FD6", green: "#2C8A4B", amber: "#B97700", red: "#C43A4B", violet: "#7A4BD0", gray: "#6A7585",
};
export function colorOf(role: string, accent = "blue"): string {
  if (!role) return "none";
  if (role === "w:accent") return ACCENTS[accent];
  return WEB[role] ?? `var(--sch-${role.replace(":", "-")})`;
}
