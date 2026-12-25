/** Правки схемы и макета: выделение, история, выравнивание. Те же правила — stamina/scheme_model.py. */
import { bounds, fitHeight, rnd } from "./scene";
import {
  type Block, type Color, DEFAULT_COLOR, type Flow, type FlowEdge, type FlowNode, GRID, LIMITS, type Scheme, type Shape, SIZES,
  type Site,
} from "./types";

const HISTORY = 100;
export const snap = (v: number) => rnd(v / GRID) * GRID;
const clone = <T,>(v: T): T => JSON.parse(JSON.stringify(v)) as T;

export function newId(prefix: string, used: Set<string>): string {
  let i = 1;
  while (used.has(`${prefix}${i}`)) i += 1;
  return `${prefix}${i}`;
}

class History {
  private back: string[] = [];
  private next: string[] = [];

  remember(data: Scheme) {
    const shot = JSON.stringify(data);
    if (this.back[this.back.length - 1] === shot) return;
    this.back.push(shot);
    if (this.back.length > HISTORY) this.back.shift();
    this.next = [];
  }

  swap<T extends Scheme>(data: T, undo: boolean): T | null {
    const [src, dst] = undo ? [this.back, this.next] : [this.next, this.back];
    const now = JSON.stringify(data);
    while (src.length) {
      const shot = src.pop()!;
      if (shot !== now) {
        dst.push(now);
        return JSON.parse(shot) as T;
      }
    }
    return null;
  }
}

export type AlignHow = "left" | "center" | "right" | "top" | "middle" | "bottom";

export class FlowModel {
  data: Flow;
  sel = new Set<string>();
  edge: string | null = null;
  private history = new History();

  constructor(data: Flow) {
    this.data = clone(data);
  }

  get nodes() {
    return this.data.nodes;
  }
  get edges() {
    return this.data.edges;
  }
  node = (id: string | null) => this.nodes.find((n) => n.id === id) ?? null;
  getEdge = (id: string | null) => this.edges.find((e) => e.id === id) ?? null;
  selected = () => this.nodes.filter((n) => this.sel.has(n.id));
  private ids = () => new Set([...this.nodes, ...this.edges].map((x) => x.id));

  remember() {
    this.history.remember(this.data);
  }

  undo(back = true): boolean {
    const data = this.history.swap(this.data, back);
    if (!data) return false;
    this.data = data;
    this.sel = new Set([...this.sel].filter((id) => this.node(id)));
    if (!this.getEdge(this.edge)) this.edge = null;
    return true;
  }

  // -- выделение
  pick(id: string | null, more = false) {
    this.edge = null;
    if (id === null) this.sel = new Set();
    else if (more) {
      this.sel = new Set(this.sel);
      if (!this.sel.delete(id)) this.sel.add(id);
    } else if (!this.sel.has(id)) this.sel = new Set([id]);
  }
  pickEdge(id: string) {
    this.sel = new Set();
    this.edge = id;
  }
  pickBox(x1: number, y1: number, x2: number, y2: number) {
    this.edge = null;
    this.sel = new Set(this.nodes.filter((n) => n.x >= x1 && n.y >= y1 && n.x + n.w <= x2 && n.y + n.h <= y2).map((n) => n.id));
  }
  pickAll() {
    this.edge = null;
    this.sel = new Set(this.nodes.map((n) => n.id));
  }
  /** Tab: фигуры, затем стрелки. false — дошли до края, фокус уходит дальше. */
  cycle(step: number): boolean {
    const order = [...this.nodes.map((n) => ["n", n.id]), ...this.edges.map((e) => ["e", e.id])];
    const now = this.edge ?? this.nodes.find((n) => this.sel.has(n.id))?.id;
    const at = now ? order.findIndex(([, id]) => id === now) : -1;
    const i = at >= 0 ? at + step : step > 0 ? 0 : order.length - 1;
    if (i < 0 || i >= order.length) {
      this.pick(null);
      return false;
    }
    const [kind, id] = order[i];
    if (kind === "n") {
      this.edge = null;
      this.sel = new Set([id]);
    } else this.pickEdge(id);
    return true;
  }

  // -- фигуры
  private free(x: number, y: number, w: number, h: number): [number, number] {
    for (let i = 0; i < 200; i++) {
      const hit = this.nodes.find((n) => n.shape !== "frame" && x < n.x + n.w + GRID && x + w + GRID > n.x && y < n.y + n.h + GRID && y + h + GRID > n.y);
      if (!hit) break;
      x = hit.x + hit.w + 4 * GRID;
    }
    return [x, y];
  }

  add(shape: Shape, cx: number, cy: number, text = "", free = false): string | null {
    if (this.nodes.length >= LIMITS.nodes) return null;
    this.remember();
    const [w, h] = SIZES[shape];
    let x = snap(cx - w / 2);
    let y = snap(cy - h / 2);
    if (free) [x, y] = this.free(x, y, w, h);
    const id = newId("n", this.ids());
    const n: FlowNode = { id, shape, x, y, w, h, text, color: DEFAULT_COLOR[shape] };
    n.h = fitHeight(n);
    this.nodes.push(n);
    this.sel = new Set([id]);
    this.edge = null;
    return id;
  }

  /** Новая фигура под выделенной и стрелка к ней. */
  grow(shape: Shape = "step"): string | null {
    const [s, ...rest] = this.selected();
    if (!s || rest.length || s.shape === "frame") return null;
    const id = this.add(shape, s.x + Math.floor(s.w / 2), s.y + s.h + 5 * GRID + SIZES[shape][1] / 2, "", true);
    if (id) this.link(s.id, id);
    return id;
  }

  setText(id: string, text: string) {
    const n = this.node(id);
    text = text.trim().slice(0, LIMITS.text);
    if (!n || n.text === text) return;
    this.remember();
    n.text = text;
    n.h = fitHeight(n);
  }

  setColor(color: Color) {
    if (!this.sel.size) return;
    this.remember();
    for (const n of this.selected()) n.color = color;
  }

  setShape(shape: Shape) {
    if (!this.sel.size) return;
    this.remember();
    for (const n of this.selected()) {
      const cx = n.x + n.w / 2;
      const cy = n.y + n.h / 2;
      [n.w, n.h] = SIZES[shape];
      n.shape = shape;
      n.color = DEFAULT_COLOR[shape];
      n.h = fitHeight(n);
      n.x = snap(cx - n.w / 2);
      n.y = snap(cy - n.h / 2);
    }
  }

  /** Рамка забирает с собой фигуры внутри себя. */
  carried(): Set<string> {
    const ids = new Set(this.sel);
    for (const f of this.selected()) {
      if (f.shape !== "frame") continue;
      for (const n of this.nodes) if (n.x >= f.x && n.y >= f.y && n.x + n.w <= f.x + f.w && n.y + n.h <= f.y + f.h) ids.add(n.id);
    }
    return ids;
  }

  shift(ids: Set<string>, dx: number, dy: number) {
    for (const n of this.nodes) {
      if (ids.has(n.id)) {
        n.x += dx;
        n.y += dy;
      }
    }
  }

  nudge(dx: number, dy: number) {
    if (!this.sel.size) return;
    this.remember();
    this.shift(this.carried(), dx, dy);
  }

  resize(id: string, w: number, h: number) {
    const n = this.node(id)!;
    n.w = Math.max(40, Math.min(3000, snap(w)));
    n.h = Math.max(30, Math.min(3000, snap(h)));
  }

  delete() {
    if (this.edge) {
      this.remember();
      this.data.edges = this.edges.filter((e) => e.id !== this.edge);
      this.edge = null;
    } else if (this.sel.size) {
      this.remember();
      this.data.nodes = this.nodes.filter((n) => !this.sel.has(n.id));
      this.data.edges = this.edges.filter((e) => !this.sel.has(e.from) && !this.sel.has(e.to));
      this.sel = new Set();
    }
  }

  copy(): Flow {
    const ids = this.carried();
    return clone({ v: 1, kind: "flow", nodes: this.nodes.filter((n) => ids.has(n.id)), edges: this.edges.filter((e) => ids.has(e.from) && ids.has(e.to)) });
  }

  paste(part: Flow, dx = 2 * GRID, dy = 2 * GRID): boolean {
    if (!part.nodes.length || this.nodes.length + part.nodes.length > LIMITS.nodes || this.edges.length + part.edges.length > LIMITS.edges) return false;
    this.remember();
    const used = this.ids();
    const names = new Map<string, string>();
    for (const n of part.nodes) {
      const id = newId("n", used);
      used.add(id);
      names.set(n.id, id);
      this.nodes.push({ ...n, id, x: n.x + dx, y: n.y + dy });
    }
    for (const e of part.edges) {
      const id = newId("e", used);
      used.add(id);
      this.edges.push({ ...e, id, from: names.get(e.from)!, to: names.get(e.to)! });
    }
    this.sel = new Set(names.values());
    this.edge = null;
    return true;
  }
  duplicate = () => this.paste(this.copy());

  // -- выравнивание
  align(how: AlignHow) {
    const ns = this.selected();
    if (ns.length < 2) return;
    this.remember();
    const [x1, y1, x2, y2] = bounds(ns);
    for (const n of ns) {
      if (how === "left") n.x = x1;
      else if (how === "right") n.x = x2 - n.w;
      else if (how === "center") n.x = rnd((x1 + x2 - n.w) / 2);
      else if (how === "top") n.y = y1;
      else if (how === "bottom") n.y = y2 - n.h;
      else n.y = rnd((y1 + y2 - n.h) / 2);
    }
  }

  spread(axis: "x" | "y") {
    const size = axis === "x" ? "w" : "h";
    const ns = this.selected().sort((a, b) => a[axis] - b[axis] || (a.id < b.id ? -1 : 1));
    if (ns.length < 3) return;
    this.remember();
    const last = ns[ns.length - 1];
    const gap = (last[axis] + last[size] - ns[0][axis] - ns.reduce((s, n) => s + n[size], 0)) / (ns.length - 1);
    let at = ns[0][axis];
    for (const n of ns) {
      n[axis] = rnd(at);
      at += n[size] + gap;
    }
  }

  // -- стрелки
  link(a: string, b: string): string | null {
    if (a === b || this.edges.length >= LIMITS.edges || this.edges.some((e) => e.from === a && e.to === b)) return null;
    const id = newId("e", this.ids());
    this.edges.push({ id, from: a, to: b, text: "" });
    return id;
  }

  connect(a: string, b: string): string | null {
    this.remember();
    const id = this.link(a, b);
    if (id) this.pickEdge(id);
    return id;
  }

  /** undefined убирает поле. */
  editEdge(changes: Partial<FlowEdge>) {
    const e = this.getEdge(this.edge);
    if (!e) return;
    this.remember();
    Object.assign(e, changes);
    for (const key of ["fs", "ts", "dash", "arrow"] as const) if (e[key] === undefined) delete e[key];
  }

  reverse() {
    const e = this.getEdge(this.edge);
    if (!e || this.edges.some((o) => o.from === e.to && o.to === e.from)) return;
    this.editEdge({ from: e.to, to: e.from, fs: e.ts, ts: e.fs });
  }
}

export class SiteModel {
  data: Site;
  page: string;
  block: string | null = null;
  private history = new History();

  constructor(data: Site) {
    this.data = clone(data);
    this.page = this.data.pages[0].id;
  }

  remember() {
    this.history.remember(this.data);
  }
  undo(back = true): boolean {
    const data = this.history.swap(this.data, back);
    if (!data) return false;
    this.data = data;
    if (!this.pages.some((p) => p.id === this.page)) this.page = this.pages[0].id;
    if (!this.current) this.block = null;
    return true;
  }

  get pages() {
    return this.data.pages;
  }
  get here() {
    return this.pages.find((p) => p.id === this.page)!;
  }
  get current(): Block | null {
    return this.here.blocks.find((b) => b.id === this.block) ?? null;
  }

  openPage(id: string) {
    if (this.pages.some((p) => p.id === id)) {
      this.page = id;
      this.block = null;
    }
  }

  addPage(name: string, like = false): boolean {
    if (this.pages.length >= LIMITS.pages) return false;
    this.remember();
    const id = newId("p", new Set(this.pages.map((p) => p.id)));
    const keep = this.here.blocks.filter((b) => like || ["header", "menu", "footer"].includes(b.type));
    this.pages.splice(this.pages.indexOf(this.here) + 1, 0, { id, name: name.slice(0, LIMITS.label), blocks: clone(keep) });
    this.openPage(id);
    return true;
  }

  renamePage(name: string) {
    name = name.trim().slice(0, LIMITS.label);
    if (!name || name === this.here.name) return;
    this.remember();
    this.here.name = name;
  }

  deletePage(): boolean {
    if (this.pages.length < 2) return false;
    this.remember();
    const gone = this.page;
    this.data.pages = this.pages.filter((p) => p.id !== gone);
    for (const p of this.pages) for (const b of p.blocks) for (const it of b.items) if (it.to === gone) it.to = "";
    this.page = this.pages[0].id;
    this.block = null;
    return true;
  }

  addBlock(block: Block): boolean {
    const blocks = this.here.blocks;
    if (blocks.length >= LIMITS.blocks) return false;
    this.remember();
    const made = { ...clone(block), id: newId("b", new Set(blocks.map((b) => b.id))) };
    const last = blocks[blocks.length - 1];
    const at = this.current
      ? blocks.indexOf(this.current) + 1
      : blocks.length - (last?.type === "footer" && made.type !== "footer" ? 1 : 0);
    blocks.splice(at, 0, made);
    this.block = made.id;
    return true;
  }
  duplicate = () => this.current !== null && this.addBlock(this.current);

  deleteBlock() {
    if (!this.current) return;
    this.remember();
    const blocks = this.here.blocks;
    const i = blocks.indexOf(this.current);
    blocks.splice(i, 1);
    this.block = blocks[Math.min(i, blocks.length - 1)]?.id ?? null;
  }

  moveBlock(step: number) {
    if (this.current) this.placeBlock(this.here.blocks.indexOf(this.current) + step);
  }
  placeBlock(at: number) {
    const blocks = this.here.blocks;
    const b = this.current;
    if (!b || at < 0 || at >= blocks.length || blocks[at] === b) return;
    this.remember();
    blocks.splice(blocks.indexOf(b), 1);
    blocks.splice(at, 0, b);
  }

  cycle(step: number): boolean {
    const blocks = this.here.blocks;
    const i = this.current ? blocks.indexOf(this.current) + step : step > 0 ? 0 : blocks.length - 1;
    if (i < 0 || i >= blocks.length) return false;
    this.block = blocks[i].id;
    return true;
  }

  edit(changes: Partial<Pick<Block, "title" | "text" | "items">>) {
    const b = this.current;
    if (!b) return;
    this.remember();
    Object.assign(b, clone(changes));
  }

  setAccent(color: Color) {
    this.remember();
    this.data.accent = color;
  }
}
