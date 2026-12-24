/** Поле, отряд и стройка — порт stamina/terraformer_trainer.py (TrainerModel).
 *  Чертёж совместим с десктопом (версия 7). Клетки — числа key(x, y): быстро и
 *  без мусора в памяти. Находки не раскладываются заранее: клетка вычисляется,
 *  когда до неё дошли, поэтому большая карта открывается сразу. */
import {
  HOLD_CAP, LAYERS, LEVEL_TITLE, MISSIONS, PLATFORMS, PLATFORM_HEIGHT, RESOURCES, RESOURCE_NAME, STRUCTURES, WORM_DAMAGE,
  WORM_MOVE_EVERY, YIELD, YIELD_MULT, depthFor, findForCell, key, levelForHeight, mapSize,
  maxHeight, openVariants, pathfind, sightRadius, standing, structureOpen, unitSpeed, unitWork, unkey, wormStep,
  type Alert, type Cell, type Find, type MissionSpec, type Resource, type Standing, type Stats, type StructureKey, type Worm,
} from "./strategy";
import { tt } from "./terraI18n";

export type Mode = "manual" | "autonomous" | "semi-autonomous";
export type Unit = {
  uid: string; level: string; serial: number; x: number; y: number; hp: number;
  path: Cell[]; target: Cell | null; order: string; holds: Record<string, number>; mode: Mode;
};
export type Platform = {
  resource: Resource; center: Cell; variant: number; built: Set<number>; complete: boolean; priority: number; height: number;
};
export type Building = { type: StructureKey; center: Cell; height: number; income: number; built: boolean; connected: boolean };
export type Pilot = { cefr: Record<string, number>; developer: boolean };
export type DigResult = "ok" | "hold_full" | "too_deep" | "site" | "spring";
export type TickEvents = { spice?: boolean; attacked?: boolean; lostIntel?: boolean; missions: MissionSpec[]; units: Unit[] };

export const unitName = (u: Unit) => `${u.level}-${u.serial}`;
export const progressPct = (p: Platform) => {
  const n = PLATFORMS[p.resource][p.variant]!.length;
  return n ? Math.floor((100 * p.built.size) / n) : 100;
};
export const platformCells = (p: Platform): Cell[] =>
  PLATFORMS[p.resource][p.variant]!.map(([dx, dy]) => [p.center[0] + dx, p.center[1] + dy]);

const SITE = [2, 2, 4, 3] as const;
const SPICE_MAX = 6;
const FLAT = 0.16;
const FLAT_R = 5.5;

function hash(ix: number, iy: number, seed: number): number {
  let n = Math.imul(ix, 374761393) + Math.imul(iy, 668265263) + Math.imul(seed, 1442695041);
  n = Math.imul((n >>> 0) ^ ((n >>> 0) >>> 13), 1274126177) >>> 0;
  return ((n ^ (n >>> 16)) & 0xffff) / 65535;
}
function noise(x: number, y: number, seed: number): number {
  const x0 = Math.floor(x), y0 = Math.floor(y), fx = x - x0, fy = y - y0;
  const ux = fx * fx * (3 - 2 * fx), uy = fy * fy * (3 - 2 * fy);
  const a = hash(x0, y0, seed), b = hash(x0 + 1, y0, seed), c = hash(x0, y0 + 1, seed), d = hash(x0 + 1, y0 + 1, seed);
  const top = a + (b - a) * ux;
  return top + (c + (d - c) * ux - top) * uy;
}
/** Холмы 0…1 — тот же шум, что на десктопе. */
export const fbm = (x: number, y: number, seed: number) =>
  0.55 * noise(x * 0.11, y * 0.11, seed) + 0.3 * noise(x * 0.23, y * 0.23, seed + 17) + 0.15 * noise(x * 0.47, y * 0.47, seed + 53);

const emptyHolds = () => Object.fromEntries([...LAYERS, ...RESOURCES, "spice"].map((n) => [n, 0])) as Record<string, number>;

export class TrainerModel {
  w = 64; h = 40; depth = 1;
  seed = 1;
  /** Клетка (0,0) карты в неизменных координатах планеты: меняется, когда карта растёт влево и вверх. */
  shift: Cell = [0, 0];
  home: Cell = [32, 20];
  dug: Uint8Array = new Uint8Array(0);
  elev: Float32Array = new Float32Array(0);
  site: [number, number, number, number] = [...SITE];
  units: Unit[] = [];
  selected = new Set<string>();
  facing: Cell = [1, 0];
  blocks = new Set<number>();
  platformBlocks = new Set<number>();
  platforms: Platform[] = [];
  buildings: Building[] = [];
  revealed = new Map<number, Find>();
  explored = new Set<number>();
  visited = new Set<number>();
  spiceCells = new Set<number>();
  counts: Record<Resource, number> = { water: 0, stone: 0, organic: 0, iron: 0, quartz: 0 };
  wallsOpen = false;
  credits = 0;
  done = new Set<string>();
  alerts: Alert[] = [];
  worm: Worm = { x: 58, y: 34, heading: 0, trail: new Map(), cooldown: 0, attacks: 0, alive: true };
  wormSeen = false;
  wormAttacks = 0;
  maxBuilt = 1;
  connected = 0;
  lastFind: { res: Resource; first: boolean } | null = null;
  standing: Standing;
  /** Растут при изменениях: по ним сцена решает, что перерисовать, а страница — что сохранить. */
  terrainRev = 0;
  /** Земля изменилась целиком (карта выросла, туман вернулся); отдельные клетки — в touched. */
  landRev = 0;
  touched: number[] = [];
  saveRev = 0;
  private ticks = 0;
  private prio = 0;
  private finds = new Map<number, Find | null>();
  private probed = new Set<number>();
  private seen: Set<number> | null = null;

  constructor(private pilot: Pilot, seed = 1 + Math.floor(Math.random() * 2147483646), size?: readonly [number, number]) {
    this.standing = standing(pilot.cefr, {}, pilot.developer);
    [this.w, this.h] = size ?? mapSize(this.standing.current.level);
    this.seed = seed;
    this.depth = depthFor(this.standing.current.index);
    this.home = [this.w >> 1, this.h >> 1];
    this.worm.x = this.w - 6;
    this.worm.y = this.h - 6;
    this.dug = new Uint8Array(this.w * this.h);
    this.elev = this.makeElev();
    this.addUnit(this.standing.current.level, ...this.home, false);
    this.selected.add("u1");
    this.explore();
  }

  get developer() { return this.pilot.developer; }
  get level() { return this.standing.current.level; }
  get main(): Unit { return this.units[0]!; }
  get active(): Unit { return this.units.find((u) => this.selected.has(u.uid)) ?? this.main; }
  get chosen(): Unit[] { const s = this.units.filter((u) => this.selected.has(u.uid)); return s.length ? s : [this.main]; }
  inside(x: number, y: number) { return x >= 0 && y >= 0 && x < this.w && y < this.h; }
  dugAt(x: number, y: number) { return this.inside(x, y) ? this.dug[y * this.w + x]! : 0; }
  elevAt(x: number, y: number) { return this.inside(x, y) ? this.elev[y * this.w + x]! : 0; }
  onSite(x: number, y: number) { const [sx, sy, sw, sh] = this.site; return x >= sx && x < sx + sw && y >= sy && y < sy + sh; }
  siteCells(): Cell[] {
    const [sx, sy, sw, sh] = this.site;
    return Array.from({ length: sw * sh }, (_, i) => [sx + (i % sw), sy + Math.floor(i / sw)]);
  }
  unitAt(x: number, y: number) { return this.units.find((u) => u.x === x && u.y === y); }
  get foundation(): [number, number] { return [this.blocks.size, this.site[2] * this.site[3]]; }

  // ── рельеф и находки ──────────────────────────────────────────────────────
  private elevValue(wx: number, wy: number): number {
    let v = fbm(wx, wy, this.seed);
    const d = Math.min(Math.hypot(wx - this.home[0], wy - this.home[1]), Math.hypot(wx - SITE[0] - SITE[2] / 2, wy - SITE[1] - SITE[3] / 2));
    if (d < FLAT_R) { const q = d / FLAT_R; v = FLAT + (v - FLAT) * q * q * (3 - 2 * q); }
    return Math.max(0, v) * 1.4;
  }
  private makeElev(): Float32Array {
    const out = new Float32Array(this.w * this.h);
    for (let y = 0, i = 0; y < this.h; y++) for (let x = 0; x < this.w; x++) out[i++] = this.elevValue(x + this.shift[0], y + this.shift[1]);
    return out;
  }
  findAt(x: number, y: number): Find | null {
    if (!this.inside(x, y) || this.onSite(x, y)) return null;
    const k = key(x, y);
    const hit = this.revealed.get(k);
    if (hit) return hit;
    let f = this.finds.get(k);
    if (f === undefined) {
      const wx = x + this.shift[0], wy = y + this.shift[1];
      f = wx === this.home[0] && wy === this.home[1] ? null : findForCell(this.seed, wx, wy);
      this.finds.set(k, f);
    }
    return f;
  }
  private isSpring(x: number, y: number) { return this.revealed.get(key(x, y))?.res === "water"; }

  // ── отряд ────────────────────────────────────────────────────────────────
  addUnit(level: string, x?: number, y?: number, tell = true): Unit {
    if (x === undefined || y === undefined) {
      const { x: mx, y: my } = this.main;
      const spot = ([[1, 0], [0, 1], [-1, 0], [0, -1], [1, 1], [-1, 1], [1, -1], [-1, -1]] as Cell[])
        .find(([dx, dy]) => this.inside(mx + dx, my + dy) && !this.unitAt(mx + dx, my + dy)) ?? [0, 0];
      x = mx + spot[0];
      y = my + spot[1];
    }
    let n = this.units.length + 1;
    while (this.units.some((u) => u.uid === `u${n}`)) n++;
    const unit: Unit = { uid: `u${n}`, level, serial: this.units.filter((u) => u.level === level).length + 1, x, y, hp: 100,
      path: [], target: null, order: "", holds: emptyHolds(), mode: "manual" };
    this.units.push(unit);
    this.arrive(unit);
    if (tell) this.push("reward", tt("Новый терраформер {0}", unitName(unit)), tt("Уровень {0} · высота зданий до {1}", level, maxHeight(level)), level);
    return unit;
  }
  private syncUnits(): Unit[] {
    const st = this.standing, added: Unit[] = [];
    const have = (l: string) => this.units.filter((u) => u.level === l).length;
    if (this.developer) {
      for (const s of st.levels) if (!have(s.level)) added.push(this.addUnit(s.level));
      return added;
    }
    const lv = st.current.level;
    if (!have(lv)) added.push(this.addUnit(lv));
    if (st.secondUnit && have(lv) < 2) added.push(this.addUnit(lv));
    if (st.nextUnit && !have(st.nextLevel)) added.push(this.addUnit(st.nextLevel));
    return added;
  }
  select(units: Unit[]) { this.selected = new Set(units.map((u) => u.uid)); this.saveRev++; }
  selectRect(x0: number, y0: number, x1: number, y1: number): Unit[] {
    const [ax, bx] = [Math.min(x0, x1), Math.max(x0, x1)], [ay, by] = [Math.min(y0, y1), Math.max(y0, y1)];
    const hit = this.units.filter((u) => u.x >= ax && u.x <= bx && u.y >= ay && u.y <= by);
    this.select(hit);
    return hit;
  }
  setMode(units: Unit[], mode: Mode) {
    for (const u of units) Object.assign(u, { mode, path: [], order: "", target: null });
    this.probed.clear();
    this.saveRev++;
  }

  private solid(x: number, y: number): boolean {
    const k = key(x, y);
    return this.isSpring(x, y) || this.blocks.has(k) || this.platformBlocks.has(k)
      || this.buildings.some((b) => b.center[0] === x && b.center[1] === y);
  }
  private route(from: Cell, to: Cell): Cell[] {
    const strict = (x: number, y: number) => this.dugAt(x, y) > 0 || this.solid(x, y)
      || this.buildings.some((b) => Math.abs(b.center[0] - x) < b.height && Math.abs(b.center[1] - y) < b.height);
    const path = pathfind(from, to, this.w, this.h, strict);
    // вокруг одни ямы — лучше проехать по ним, чем застрять
    return path.length ? path : pathfind(from, to, this.w, this.h, (x, y) => this.solid(x, y));
  }
  /** Приказ выделенным: отряд встаёт квадратом вокруг цели. Возвращает, сколько поехало. */
  commandMove(tx: number, ty: number, units = this.chosen): number {
    const side = Math.ceil(Math.sqrt(units.length)), start = units.length > 1 ? -(side >> 1) : 0;
    let n = 0;
    [...units].sort((a, b) => (a.uid < b.uid ? -1 : 1)).forEach((u, i) => {
      const goal: Cell = [Math.max(0, Math.min(this.w - 1, tx + start + (i % side))), Math.max(0, Math.min(this.h - 1, ty + start + Math.floor(i / side)))];
      u.path = this.route([u.x, u.y], goal);
      u.target = goal;
      u.order = "move";
      if (u.path.length) n++;
    });
    if (!n && !units.some((u) => u.x === tx && u.y === ty)) {
      this.push("warn", tt("Путь закрыт"), tt("Клетка {0},{1} недоступна — обойдите преграду.", tx, ty), units[0]!.level);
    }
    return n;
  }
  /** Проехать одну клетку (WASD). */
  move(dx: number, dy: number, u = this.active): boolean {
    this.facing = [dx, dy];
    if (!this.inside(u.x + dx, u.y + dy)) return false;
    u.x += dx;
    u.y += dy;
    u.path = [];
    this.arrive(u);
    if ((this.standing.current.index >= 2 || this.developer) && this.autoLay(u)) this.terrainRev++;
    this.expandIfNeeded();
    return true;
  }
  /** Автовыгрузка (B1.1+): блок ложится сам, когда машина заехала на клетку схемы. */
  private autoLay(u: Unit): boolean {
    let laid = false;
    for (const p of this.platforms) if (!p.complete && (this.developer || maxHeight(u.level) >= p.height)) laid = this.addBlock(p, u.x, u.y) || laid;
    return laid;
  }
  private arrive(u: Unit) {
    const k = key(u.x, u.y);
    this.visited.add(k);
    this.explored.add(k);
    this.seen = null;
    this.reveal(u.x, u.y, sightRadius(u.level), this.explored);
    if (this.spiceCells.delete(k)) {
      u.holds.spice = (u.holds.spice ?? 0) + 1;
      this.push("reward", tt("Специя!"), tt("{0} подобрал специю.", unitName(u)), u.level);
    }
    this.saveRev++;
  }

  /** Такт игры (250 мс). */
  tick(): TickEvents {
    const ev: TickEvents = { missions: [], units: [] };
    this.ticks++;
    for (const u of this.units) {
      for (let i = unitSpeed(u.level); i > 0 && u.path.length; i--) {
        const [x, y] = u.path.shift()!;
        if (this.units[0] === u) this.facing = [Math.sign(x - u.x), Math.sign(y - u.y)];
        u.x = x;
        u.y = y;
        this.arrive(u);
      }
      if (!u.path.length) {
        if (u.order === "move") { u.order = ""; u.target = null; }
        if (u.mode !== "manual") this.autoWork(u);
      }
      // на фундаменте техника в безопасности и понемногу чинится
      if (u.hp < 100 && this.safe(u.x, u.y)) u.hp++;
    }
    this.expandIfNeeded();
    for (const b of this.buildings) if (b.built && b.connected) this.credits += b.income;
    this.extract();
    if (this.worm.alive && this.ticks % WORM_MOVE_EVERY === 0) this.tickWorm(ev);
    ev.missions = this.evaluate();
    const before = this.standing.current.index;
    this.standing = standing(this.pilot.cefr, this.gamePct(), this.developer);
    if (this.standing.current.index > before) this.push("reward", tt("Новый уровень: {0}", tt(LEVEL_TITLE[this.level])), "", this.level);
    this.depth = Math.max(this.depth, depthFor(this.standing.current.index));
    ev.units = this.syncUnits();
    if (ev.missions.length || ev.units.length || this.income || this.platforms.some((p) => p.complete)) this.saveRev++;
    return ev;
  }

  private autoWork(u: Unit) {
    const full = u.holds.soil! >= HOLD_CAP;
    const here: Cell = [u.x, u.y];
    const build = full ? this.buildTarget(u) : null;
    const goal = build ?? this.digTarget(u);
    if (!goal) return;
    if (goal[0] === here[0] && goal[1] === here[1]) {
      u.order = "";
      u.target = null;
      if (build) this.placeBlock(u.x, u.y, u);
      else if (this.digAt(u.x, u.y, u) !== "ok") this.probed.add(key(u.x, u.y)); // отсек полон — только разведка
      return;
    }
    u.path = this.route(here, goal);
    u.target = goal;
    u.order = build ? "auto_unload" : "auto_dig";
    if (!u.path.length) this.probed.add(key(...goal));
  }
  private buildTarget(u: Unit): Cell | null {
    let best: Cell | null = null, dist = Infinity;
    const look = (cells: Cell[]) => {
      for (const c of cells) {
        const k = key(...c), d = Math.abs(c[0] - u.x) + Math.abs(c[1] - u.y);
        if (d < dist && this.inside(...c) && !this.platformBlocks.has(k) && !this.blocks.has(k) && !this.probed.has(k)) { best = c; dist = d; }
      }
    };
    for (const p of this.platforms) if (!p.complete && (this.developer || maxHeight(u.level) >= p.height)) look(platformCells(p));
    if (!best && !this.wallsOpen) look(this.siteCells());
    return best;
  }
  /** Ближайшая нетронутая клетка: кольцами от машины, а не перебором всей карты. */
  private digTarget(u: Unit): Cell | null {
    const ok = (x: number, y: number) => {
      const k = key(x, y);
      // к краю сам не едет: иначе карта росла бы без пилота
      return x > 3 && y > 3 && x < this.w - 4 && y < this.h - 4 && this.inside(x, y) && !this.dugAt(x, y) && !this.onSite(x, y) && !this.isSpring(x, y) && !this.probed.has(k)
        && !this.platformBlocks.has(k) && !this.units.some((o) => o !== u && ((o.x === x && o.y === y) || (o.target?.[0] === x && o.target[1] === y)));
    };
    for (let r = 0; r < 40; r++) {
      for (let i = -r; i <= r; i++) {
        const j = r - Math.abs(i);
        if (ok(u.x + i, u.y + j)) return [u.x + i, u.y + j];
        if (j && ok(u.x + i, u.y - j)) return [u.x + i, u.y - j];
      }
    }
    return null;
  }

  // ── копка и блоки ─────────────────────────────────────────────────────────
  digAt(x: number, y: number, u = this.active): DigResult {
    this.lastFind = null;
    if (this.onSite(x, y)) return "site";
    if (this.isSpring(x, y)) return "spring";
    let layer = this.dugAt(x, y);
    if (layer >= this.depth) return "too_deep";
    let taken = 0;
    for (const work = unitWork(u.level); taken < work && layer < this.depth; taken++, layer++) {
      this.open(x, y, layer);
      const hold = LAYERS[layer]!;
      if (u.holds[hold]! >= HOLD_CAP) {
        if (!taken) return "hold_full";
        break;
      }
      this.dug[y * this.w + x] = layer + 1;
      this.touched.push(key(x, y));
      u.holds[hold]! += 1;
    }
    this.terrainRev++;
    this.saveRev++;
    return "ok";
  }
  private open(x: number, y: number, layer: number) {
    const k = key(x, y), f = this.findAt(x, y);
    if (!f || f.layer !== layer || this.revealed.has(k)) return;
    this.revealed.set(k, f);
    this.touched.push(k);
    this.lastFind = { res: f.res, first: !this.counts[f.res] };
    this.counts[f.res]++;
    const variant = (this.developer ? 3 : openVariants(this.standing.current.index)) - 1;
    this.platforms.push({ resource: f.res, center: [x, y], variant, built: new Set(), complete: false, priority: 0, height: PLATFORM_HEIGHT[f.res][variant]! });
    this.nextPriority();
    this.probed.clear();
    this.terrainRev++;
    this.saveRev++;
  }
  private nextPriority() {
    const p = this.platforms.find((o) => !o.complete && !o.priority);
    if (p) p.priority = ++this.prio;
  }
  /** Платформа, к которой ведёт подсказка: сначала та, что по силам отряду. */
  get priority(): Platform | null {
    const can = this.developer ? 9 : Math.max(...this.units.map((u) => maxHeight(u.level)));
    return this.platforms.filter((p) => !p.complete)
      .sort((a, b) => Number(b.height <= can) - Number(a.height <= can) || b.priority - a.priority)[0] ?? null;
  }
  cyclePriority(): Platform | null {
    const open = this.platforms.filter((p) => !p.complete);
    if (!open.length) return null;
    const next = open[(open.indexOf(this.priority!) + 1) % open.length]!;
    this.setPriority(next);
    return next;
  }
  setPriority(p: Platform) { p.priority = ++this.prio; this.saveRev++; }

  private addBlock(p: Platform, x: number, y: number): boolean {
    const k = key(x, y);
    if (p.complete || p.built.has(k) || !platformCells(p).some(([a, b]) => a === x && b === y)) return false;
    p.built.add(k);
    this.platformBlocks.add(k);
    this.explored.add(k);
    if (p.built.size >= PLATFORMS[p.resource][p.variant]!.length) this.finish(p);
    this.probed.clear();
    return true;
  }
  private finish(p: Platform) {
    p.complete = true;
    this.maxBuilt = Math.max(this.maxBuilt, p.height);
    this.nextPriority();
  }
  placeBlock(x: number, y: number, u = this.active): { ok: boolean; msg: string } {
    if (u.holds.soil! < HOLD_CAP) return { ok: false, msg: tt("Соберите {0} грунта (Пробел)", HOLD_CAP - u.holds.soil!) };
    const p = this.platforms.find((o) => !o.complete && platformCells(o).some(([a, b]) => a === x && b === y) && !o.built.has(key(x, y)));
    const site = !p && this.onSite(x, y) && !this.wallsOpen && !this.blocks.has(key(x, y));
    if (!p && !site) return { ok: false, msg: this.whereTo(u) };
    if (p && !this.developer && maxHeight(u.level) < p.height) {
      return { ok: false, msg: tt("Нужен терраформер {0}: здание высотой {1}", levelForHeight(p.height), p.height) };
    }
    // в блок уходит всё, что вынуто: грунт, глина и металл — иначе глина навсегда закрыла бы путь к железу
    for (const l of LAYERS) u.holds[l] = 0;
    this.terrainRev++;
    this.saveRev++;
    if (p) {
      this.addBlock(p, x, y);
      return { ok: true, msg: p.complete ? tt("Платформа готова: {0}", tt(resName(p.resource))) : tt("Блок уложен: {0} {1}%", tt(resName(p.resource)), progressPct(p)) };
    }
    this.blocks.add(key(x, y));
    const [n, all] = this.foundation;
    if (n >= all) this.wallsOpen = true;
    return { ok: true, msg: n >= all ? tt("Фундамент готов — стены открыты!") : tt("Блок уложен на фундамент ({0}/{1})", n, all) };
  }
  /** Куда везти полный отсек — стрелкой и расстоянием. */
  nextBuild(u = this.active): Cell | null { return this.buildTarget(u); }
  private whereTo(u: Unit): string {
    const c = this.buildTarget(u);
    if (!c) return tt("Чертежей рядом нет — ищите находки");
    const dx = c[0] - u.x, dy = c[1] - u.y;
    return tt("Чертёж: {0} клеток {1}", Math.abs(dx) + Math.abs(dy), (dx > 0 ? "→" : dx < 0 ? "←" : "") + (dy > 0 ? "↓" : dy < 0 ? "↑" : ""));
  }
  /** «СФОРМИРОВАТЬ»: фундамент и доступные платформы этапа одним нажатием. */
  formStage(): boolean {
    let changed = !this.wallsOpen;
    for (const [x, y] of this.siteCells()) this.blocks.add(key(x, y));
    this.wallsOpen = true;
    for (const p of this.platforms) {
      const cells = platformCells(p);
      if (p.complete || (!this.developer && maxHeight(this.active.level) < p.height) || cells.some(([x, y]) => !this.inside(x, y))) continue;
      for (const [x, y] of cells) { p.built.add(key(x, y)); this.platformBlocks.add(key(x, y)); }
      this.finish(p);
      changed = true;
    }
    if (changed) { this.terrainRev++; this.saveRev++; }
    return changed;
  }

  // ── экономика ─────────────────────────────────────────────────────────────
  /** Сколько платформа даёт за такт. */
  yieldOf(p: Platform) {
    const boost = this.standing.current.index >= 3 || this.developer ? 1.5 : 1;
    return Math.floor(YIELD[p.resource] * YIELD_MULT[p.resource][p.variant]! * boost);
  }
  private extract() {
    const u = this.active;
    for (const p of this.platforms) if (p.complete) u.holds[p.resource]! += this.yieldOf(p);
  }
  total(res: string) { return this.units.reduce((n, u) => n + (u.holds[res] ?? 0), 0); }
  get income() { return this.buildings.reduce((n, b) => n + (b.built && b.connected ? b.income : 0), 0); }

  build(type: StructureKey, u = this.active): { ok: boolean; msg: string } {
    const sp = STRUCTURES.find((o) => o.key === type)!;
    if (!structureOpen(sp, u.level, this.developer)) return { ok: false, msg: tt("Нужен терраформер {0} (высота {1})", sp.level, sp.height) };
    if (this.credits < sp.cost) return { ok: false, msg: tt("Нужно {0} кредитов (есть {1})", sp.cost, this.credits) };
    if (this.buildings.some((b) => b.center[0] === u.x && b.center[1] === u.y)) return { ok: false, msg: tt("Здесь уже есть здание") };
    this.credits -= sp.cost;
    this.buildings.push({ type, center: [u.x, u.y], height: sp.height, income: sp.income, built: true, connected: false });
    this.maxBuilt = Math.max(this.maxBuilt, sp.height);
    this.connect();
    this.explore();
    this.saveRev++;
    this.push("reward", tt("Построено: {0}", tt(sp.title)), tt("Высота {0} · доход {1}/тик", sp.height, sp.income), u.level);
    return { ok: true, msg: tt("{0} построено (высота {1})", tt(sp.title), sp.height) };
  }
  private connect() {
    const spots: Cell[] = [...this.buildings.map((b) => b.center), [this.site[0], this.site[1]]];
    for (const b of this.buildings) {
      b.connected = spots.some(([x, y]) => { const d = Math.abs(x - b.center[0]) + Math.abs(y - b.center[1]); return d > 0 && d <= 6; });
    }
    this.connected = this.buildings.filter((b) => b.connected).length;
  }

  // ── червь ─────────────────────────────────────────────────────────────────
  private safe(x: number, y: number) {
    const k = key(x, y);
    return this.blocks.has(k) || this.platformBlocks.has(k) || this.revealed.get(k)?.res === "stone";
  }
  private tickWorm(ev: TickEvents) {
    const w = this.worm;
    const spice = wormStep(w, this.w, this.h, this.seed, (x, y) => !!this.findAt(x, y) || this.onSite(x, y));
    w.cooldown = (w.cooldown + 1) % 100000; // новый бросок на каждом шаге, иначе червь ходил бы кругами
    const k = key(w.x, w.y);
    if (!this.wormSeen && this.visible().has(k)) { this.wormSeen = true; this.saveRev++; }
    if (spice && this.spiceCells.size < SPICE_MAX && !this.safe(w.x, w.y) && !this.unitAt(w.x, w.y)) {
      this.spiceCells.add(k);
      ev.spice = this.visible().has(k);
    }
    const u = this.safe(w.x, w.y) ? undefined : this.unitAt(w.x, w.y);
    if (!u) return;
    ev.attacked = true;
    u.hp = Math.max(0, u.hp - WORM_DAMAGE);
    this.wormAttacks++;
    this.saveRev++;
    this.push("warn", tt("Атака червя!"), tt("{0} повреждён: {1} HP. Уходите на фундамент.", unitName(u), u.hp), u.level);
    if (u.hp > 0) return;
    if (u === this.main) { u.hp = 10; return; }
    this.units = this.units.filter((o) => o !== u);
    this.selected.delete(u.uid);
    const keep = this.permanent();
    [...this.explored].filter((c) => !keep.has(c)).sort((a, b) => a - b).forEach((c, i) => i % 2 === 0 && this.explored.delete(c));
    this.seen = null;
    this.landRev++;
    this.terrainRev++;
    ev.lostIntel = true;
    this.push("warn", tt("Часть разведданных потеряна"), tt("{0} погиб. Карта открытых клеток уменьшилась.", unitName(u)), u.level);
  }

  // ── туман ─────────────────────────────────────────────────────────────────
  private reveal(cx: number, cy: number, r: number, into: Set<number>) {
    for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
      if (dx * dx + dy * dy <= r * r + r && this.inside(cx + dx, cy + dy)) into.add(key(cx + dx, cy + dy));
    }
  }
  visible(): Set<number> {
    if (!this.seen) {
      this.seen = new Set();
      for (const u of this.units) this.reveal(u.x, u.y, sightRadius(u.level), this.seen);
      for (const b of this.buildings) if (b.type === "radar") this.reveal(...b.center, 10, this.seen);
    }
    return this.seen;
  }
  private permanent(): Set<number> {
    const out = new Set([...this.visited, ...this.blocks, ...this.platformBlocks, ...this.visible()]);
    for (const c of [...this.siteCells(), ...this.buildings.map((b) => b.center)]) out.add(key(...c));
    return out;
  }
  private explore() { this.seen = null; for (const k of this.permanent()) this.explored.add(k); }

  // ── карта растёт ──────────────────────────────────────────────────────────
  private expandIfNeeded() {
    const u = this.units.find((o) => o.mode === "manual" && (o.x < 3 || o.y < 3 || o.x > this.w - 4 || o.y > this.h - 4));
    if (!u) return;
    const pad = 4;
    const left = u.x < pad ? pad : 0, right = u.x > this.w - 1 - pad ? pad : 0;
    const top = u.y < pad ? pad : 0, bottom = u.y > this.h - 1 - pad ? pad : 0;
    if (this.w + left + right > 400 || this.h + top + bottom > 400) return;
    this.grow(left, top, this.w + left + right, this.h + top + bottom);
    this.push("info", tt("Карта расширена"), tt("Теперь {0}×{1} клеток.", this.w, this.h), this.level);
  }
  private grow(dx: number, dy: number, w: number, h: number) {
    const dug = new Uint8Array(w * h);
    for (let y = 0; y < this.h; y++) dug.set(this.dug.subarray(y * this.w, (y + 1) * this.w), (y + dy) * w + dx);
    const by = key(dx, dy);
    const set = (s: Set<number>) => new Set([...s].map((k) => k + by));
    const map = <T,>(s: Map<number, T>) => new Map([...s].map(([k, v]) => [k + by, v] as const));
    const at = (c: Cell): Cell => [c[0] + dx, c[1] + dy];
    this.w = w; this.h = h; this.dug = dug;
    this.shift = [this.shift[0] - dx, this.shift[1] - dy];
    this.site = [this.site[0] + dx, this.site[1] + dy, this.site[2], this.site[3]];
    this.elev = this.makeElev();
    this.finds = map(this.finds);
    this.revealed = map(this.revealed);
    this.explored = set(this.explored);
    this.visited = set(this.visited);
    this.blocks = set(this.blocks);
    this.platformBlocks = set(this.platformBlocks);
    this.spiceCells = set(this.spiceCells);
    this.probed = set(this.probed);
    this.worm.trail = map(this.worm.trail);
    this.worm.x += dx;
    this.worm.y += dy;
    for (const p of this.platforms) { p.center = at(p.center); p.built = set(p.built); }
    for (const b of this.buildings) b.center = at(b.center);
    for (const u of this.units) { [u.x, u.y] = at([u.x, u.y]); u.path = u.path.map(at); if (u.target) u.target = at(u.target); }
    this.explore();
    this.landRev++;
    this.terrainRev++;
    this.saveRev++;
  }

  // ── задания ───────────────────────────────────────────────────────────────
  stats(): Stats {
    const done = this.platforms.filter((p) => p.complete).length;
    return {
      soil_dug: this.dug.reduce((a, b) => a + b, 0), finds: RESOURCES.reduce((n, r) => n + this.counts[r], 0), platforms_complete: done,
      buildings: this.buildings.length, buildings_complete: this.buildings.filter((b) => b.built).length, credits: this.credits,
      units: this.units.length, connected: this.connected, worm_seen: this.wormSeen ? 1 : 0, worm_attacks: this.wormAttacks,
      spice: this.total("spice"), max_height: this.maxBuilt, core: this.buildings.some((b) => b.type === "core") ? 1 : 0,
      map_cells: this.w * this.h, ...Object.fromEntries(RESOURCES.map((r) => [r, this.total(r)])),
    };
  }
  private evaluate(): MissionSpec[] {
    if (this.done.size === MISSIONS.length) return [];
    const st = this.stats();
    const fresh = MISSIONS.filter((q) => !this.done.has(q.id) && (st[q.metric] ?? 0) >= q.target);
    for (const q of fresh) {
      this.done.add(q.id);
      this.credits += q.reward;
      this.push("mission", "✓ " + tt(q.title), tt(q.hint), q.level);
    }
    return fresh;
  }
  private gamePct(): Record<string, number> {
    const out: Record<string, number> = {};
    for (const s of this.standing.levels) {
      const all = MISSIONS.filter((q) => q.level === s.level);
      out[s.level] = Math.floor((100 * all.filter((q) => this.done.has(q.id)).length) / all.length);
    }
    return out;
  }
  push(kind: Alert["kind"], title: string, body: string, level: string) {
    this.alerts.push({ kind, title, body, level, read: false, stamp: Date.now() / 1000 });
    if (this.alerts.length > 60) this.alerts.splice(0, this.alerts.length - 60);
  }

  /** Что нужно и что можно прямо сейчас — подсказка всегда на экране. */
  advice(): { need: string; can: string } {
    const next = MISSIONS.find((q) => q.level === this.level && !this.done.has(q.id));
    const [n, all] = this.foundation;
    const need = next ? `${tt(next.title)} — ${tt(next.hint)}` : !this.wallsOpen ? tt("уложить блоки фундамента ({0}/{1})", n, all) : tt("закрыть задания уровня");
    const u = this.active, c = u.holds.soil! >= HOLD_CAP ? this.buildTarget(u) : null;
    if (u.holds.soil! >= HOLD_CAP) return { need, can: c && c[0] === u.x && c[1] === u.y ? tt("уложить блок (E)") : this.whereTo(u) };
    const sp = [...STRUCTURES].reverse().find((o) => this.credits >= o.cost && structureOpen(o, u.level, this.developer) && !this.buildings.some((b) => b.type === o.key));
    return { need, can: sp ? tt("построить {0} (N)", tt(sp.title)) : tt("копайте грунт (Пробел)") };
  }

  // ── чертёж ────────────────────────────────────────────────────────────────
  toBlueprint(): Record<string, unknown> {
    const cells = (s: Iterable<number>) => [...s].sort((a, b) => a - b).map(unkey);
    const rows = <T,>(f: (i: number) => T) => Array.from({ length: this.h }, (_, y) => Array.from({ length: this.w }, (_, x) => f(y * this.w + x)));
    return {
      kind: "terraformer_trainer", version: 7, w: this.w, h: this.h, depth: this.depth, seed: this.seed,
      dug: rows((i) => this.dug[i]!), elev: rows((i) => Math.round(this.elev[i]! * 100)), elev_shift: this.shift, home: this.home,
      robot: [this.active.x, this.active.y], active_uid: this.active.uid, blocks: cells(this.blocks), platform_blocks: cells(this.platformBlocks),
      walls_open: this.wallsOpen, revealed: cells(this.revealed.keys()), explored: cells(this.explored), visited: cells(this.visited),
      spice_cells: cells(this.spiceCells), finds_count: this.counts,
      platforms: this.platforms.map((p) => ({ resource: p.resource, center: p.center, built: cells(p.built), complete: p.complete, priority: p.priority, variant_index: p.variant })),
      buildings: this.buildings.map((b) => ({ type: b.type, center: b.center, built: b.built, score: b.income, height: b.height, income: b.income, connected: b.connected })),
      site: this.site, credits: this.credits, units: this.units, selected: [...this.selected],
      missions: { missions: MISSIONS.map((q) => ({ id: q.id, done: this.done.has(q.id) })), alerts: this.alerts.slice(-30) },
      worm: { ...this.worm, trail: [...this.worm.trail].map(([k, ttl]) => [...unkey(k), ttl]) },
      worm_seen: this.wormSeen, worm_attacks: this.wormAttacks, max_build_height: this.maxBuilt, connected: this.connected,
    };
  }

  static fromBlueprint(raw: unknown, pilot: Pilot): TrainerModel | null {
    try {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const d = raw as any;
      if (d?.kind !== "terraformer_trainer" || !(d.w > 0 && d.h > 0 && d.w <= 1000 && d.h <= 1000) || d.dug?.length !== d.h) return null;
      const m = new TrainerModel(pilot, Number(d.seed) || 1, [d.w, d.h]);
      const cells = (v: unknown) => new Set(((v as Cell[] | undefined) ?? []).filter((c) => m.inside(c[0], c[1])).map((c) => key(c[0], c[1])));
      m.shift = d.elev_shift ?? [0, 0];
      if (d.home) m.home = d.home;
      m.dug = Uint8Array.from((d.dug as number[][]).flat());
      if (m.dug.length !== m.w * m.h) return null;
      m.elev = d.elev?.length === m.h ? Float32Array.from((d.elev as number[][]).flat(), (v) => v / 100) : m.makeElev();
      m.depth = Math.max(m.depth, Number(d.depth) || 1);
      if (d.site?.length === 4) m.site = d.site;
      m.finds.clear();
      m.blocks = cells(d.blocks);
      m.platformBlocks = cells(d.platform_blocks);
      m.wallsOpen = !!d.walls_open;
      m.platforms = (d.platforms ?? []).filter((p: { resource: string }) => p.resource in PLATFORMS)
        .map((p: { resource: Resource; center: Cell; built: Cell[]; complete: boolean; priority: number; variant_index: number }) => {
          const variant = Math.min(2, p.variant_index ?? 0);
          return { resource: p.resource, center: p.center, built: cells(p.built), complete: !!p.complete, priority: p.priority ?? 0, variant, height: PLATFORM_HEIGHT[p.resource][variant]! };
        });
      m.prio = Math.max(0, ...m.platforms.map((p) => p.priority));
      m.revealed = new Map();
      for (const k of cells(d.revealed)) {
        const [x, y] = unkey(k);
        const p = m.platforms.find((o) => o.center[0] === x && o.center[1] === y);
        const f = p ? { res: p.resource, layer: 0 } : m.findAt(x, y);
        if (f) m.revealed.set(k, f);
      }
      m.counts = { ...m.counts, ...d.finds_count };
      m.buildings = (d.buildings ?? []).filter((b: Building) => STRUCTURES.some((o) => o.key === b.type))
        .map((b: Building) => ({ type: b.type, center: b.center, height: b.height || 1, income: b.income || 0, built: !!b.built, connected: !!b.connected }));
      m.credits = Number(d.credits) || 0;
      if (d.units?.length) {
        m.units = d.units.map((u: Unit) => ({ ...u, x: Math.min(m.w - 1, Math.max(0, u.x)), y: Math.min(m.h - 1, Math.max(0, u.y)), path: u.path ?? [],
          target: u.target ?? null, holds: { ...emptyHolds(), ...u.holds }, mode: u.mode ?? "manual", hp: u.hp ?? 100, serial: u.serial ?? 1 }));
      }
      m.selected = new Set((d.selected ?? []).filter((id: string) => m.units.some((u) => u.uid === id)));
      m.done = new Set((d.missions?.missions ?? []).filter((q: { done: boolean }) => q.done).map((q: { id: string }) => q.id));
      m.alerts = d.missions?.alerts ?? [];
      if (d.worm) m.worm = { ...m.worm, ...d.worm, trail: new Map((d.worm.trail ?? []).map((q: number[]) => [key(q[0]!, q[1]!), q[2]!])) };
      m.wormSeen = !!d.worm_seen;
      m.wormAttacks = d.worm_attacks ?? 0;
      m.maxBuilt = Math.max(1, d.max_build_height ?? 1);
      m.explored = cells(d.explored);
      m.visited = cells(d.visited);
      m.spiceCells = cells(d.spice_cells);
      m.standing = standing(pilot.cefr, m.gamePct(), pilot.developer);
      m.connect();
      m.explore();
      m.saveRev = 0;
      return m;
    } catch {
      return null;
    }
  }
}

const resName = (r: Resource) => RESOURCE_NAME[r]!;

