/** Правила стратегии — порт stamina/terraformer_strategy.py (числа и тексты те же). */
import { PyRandom } from "./pyRandom";
import { N_ } from "./terraI18n";

export const LEVELS = ["A1", "A2", "B1.1", "B1.2", "B2.1", "B2.2", "C1", "C2"] as const;
export type Level = (typeof LEVELS)[number];
export const LEVEL_TITLE: Record<Level, string> = {
  "A1": N_("A1 · Высадка"), "A2": N_("A2 · Лагерь"), "B1.1": N_("B1.1 · Посёлок"), "B1.2": N_("B1.2 · Станция"),
  "B2.1": N_("B2.1 · Город"), "B2.2": N_("B2.2 · Агломерация"), "C1": N_("C1 · Колония"), "C2": N_("C2 · Цивилизация"),
};
const MAP_SIZES = [[64, 40], [72, 44], [80, 48], [84, 52], [88, 52], [92, 56], [96, 56], [100, 60]] as const;
const MAX_HEIGHT = [1, 1, 3, 3, 3, 3, 6, 8];
const SIGHT = [4, 5, 5, 6, 6, 7, 7, 9];
const SPEED = [1, 1, 1, 2, 2, 2, 2, 3];
const WORK = [1, 1, 2, 2, 2, 3, 3, 4];
export const WORM_DAMAGE = 34;
export const WORM_TRAIL_TTL = 14;
export const WORM_MOVE_EVERY = 3;
const WORM_SPICE_CHANCE = 0.28;
export const HOLD_CAP = 5;
export const LAYERS = ["soil", "clay", "metal"] as const;
export const RESOURCES = ["water", "stone", "organic", "iron", "quartz"] as const;
export type Resource = (typeof RESOURCES)[number];
export type Cell = [number, number];

export const levelIndex = (l: string) => Math.max(0, LEVELS.indexOf(l as Level));
export const levelName = (i: number): Level => LEVELS[Math.max(0, Math.min(7, i))]!;
export const mapSize = (l: string) => MAP_SIZES[levelIndex(l)]!;
export const maxHeight = (l: string) => MAX_HEIGHT[levelIndex(l)]!;
export const sightRadius = (l: string) => SIGHT[levelIndex(l)]!;
export const unitSpeed = (l: string) => SPEED[levelIndex(l)]!;
export const unitWork = (l: string) => WORK[levelIndex(l)]!;
export const unitScale = (l: string) => 1 + 0.085 * levelIndex(l);
export const levelForHeight = (h: number): Level => LEVELS.find((l) => maxHeight(l) >= h) ?? "C2";
export const depthFor = (index: number) => (index >= 3 ? 3 : index >= 2 ? 2 : 1);

// ─── уровни пилота ──────────────────────────────────────────────────────────
export type LevelState = { level: Level; index: number; pct: number; unlocked: boolean };

export class Standing {
  constructor(public levels: LevelState[], public developer = false) {}
  get current(): LevelState {
    return [...this.levels].reverse().find((s) => s.unlocked) ?? this.levels[0]!;
  }
  get secondUnit() { return this.developer || this.current.pct >= 50; }
  get nextUnit() { return this.developer || this.current.pct > 80; }
  get nextLevel() { return levelName(this.current.index + 1); }
}

export function standing(lang: Record<string, number>, game: Record<string, number>, developer: boolean): Standing {
  let open = true;
  return new Standing(LEVELS.map((level, index) => {
    const pct = Math.max(0, Math.min(100, Math.floor(Math.max(lang[level] ?? 0, game[level] ?? 0))));
    const unlocked = developer || index === 0 || open;
    open = developer || (unlocked && pct > 80);
    return { level, index, pct, unlocked };
  }), developer);
}

// ─── задания ────────────────────────────────────────────────────────────────
export type Stats = Record<string, number>;
export type MissionSpec = { id: string; level: Level; title: string; hint: string; metric: string; target: number; reward: number };
const m = (id: string, level: Level, title: string, hint: string, metric: string, target: number, reward: number): MissionSpec =>
  ({ id, level, title, hint, metric, target, reward });

export const MISSIONS: MissionSpec[] = [
  m("a1-dig", "A1", N_("Первый грунт"), N_("Сними 5 слоёв грунта пробелом."), "soil_dug", 5, 10),
  m("a1-find", "A1", N_("Первая находка"), N_("Открой любую находку (Q)."), "finds", 1, 15),
  m("a1-platform", "A1", N_("Первая платформа"), N_("Дострой платформу добычи."), "platforms_complete", 1, 25),
  m("a2-water", "A2", N_("Вода для базы"), N_("Собери 20 единиц воды."), "water", 20, 20),
  m("a2-build", "A2", N_("Навес"), N_("Построй укрытие (N)."), "buildings_complete", 1, 30),
  m("a2-second", "A2", N_("Второй терраформер"), N_("Получи второй терраформер уровня A2."), "units", 2, 40),
  m("b11-organic", "B1.1", N_("Теплица"), N_("Построй теплицу."), "buildings", 2, 30),
  m("b11-income", "B1.1", N_("Первый доход"), N_("Накопи 100 кредитов."), "credits", 100, 30),
  m("b11-connect", "B1.1", N_("Связь"), N_("Соедини два здания коммуникацией."), "connected", 1, 40),
  m("b12-stone", "B1.2", N_("Каменный пояс"), N_("Добудь 50 камня."), "stone", 50, 30),
  m("b12-worm", "B1.2", N_("След червя"), N_("Увидь след песчаного червя."), "worm_seen", 1, 40),
  m("b12-spice", "B1.2", N_("Специя"), N_("Подбери специю, оставленную червём."), "spice", 1, 60),
  m("b21-height3", "B2.1", N_("Высота три"), N_("Построй здание высотой 3."), "max_height", 3, 50),
  m("b21-iron", "B2.1", N_("Металл"), N_("Добудь 30 железа."), "iron", 30, 50),
  m("b21-third", "B2.1", N_("Третий терраформер"), N_("Доведи отряд до трёх единиц."), "units", 3, 60),
  m("b22-quartz", "B2.2", N_("Кварц"), N_("Добудь 30 кварца."), "quartz", 30, 60),
  m("b22-income", "B2.2", N_("Поток"), N_("Накопи 500 кредитов."), "credits", 500, 60),
  m("b22-worm2", "B2.2", N_("Охота"), N_("Переживи две атаки червя."), "worm_attacks", 2, 70),
  m("c1-height5", "C1", N_("Высота пять"), N_("Построй здание высотой 5."), "max_height", 5, 80),
  m("c1-connect", "C1", N_("Сеть"), N_("Соедини четыре здания."), "connected", 4, 80),
  m("c1-spice5", "C1", N_("Специи"), N_("Собери 5 специй."), "spice", 5, 100),
  m("c2-height8", "C2", N_("Атмосферная башня"), N_("Построй здание высотой 8."), "max_height", 8, 120),
  m("c2-core", "C2", N_("Ядро"), N_("Построй ядро терраформирования."), "core", 1, 150),
  m("c2-world", "C2", N_("Новый мир"), N_("Доведи карту до 100×60 клеток."), "map_cells", 6000, 200),
];

export type Alert = { kind: "mission" | "warn" | "info" | "reward"; title: string; body: string; level: string; read: boolean; stamp: number };

// ─── здания ─────────────────────────────────────────────────────────────────
export type StructureKey = "shelter" | "greenhouse" | "energy_panel" | "refinery" | "habitat" | "radar" | "spire" | "core";
export type Structure = { key: StructureKey; title: string; height: number; cost: number; income: number; level: Level; hint: string };
const s = (key: StructureKey, title: string, height: number, cost: number, income: number, level: Level, hint: string): Structure =>
  ({ key, title, height, cost, income, level, hint });
export const STRUCTURES: Structure[] = [
  s("shelter", N_("Укрытие"), 1, 0, 1, "A1", N_("Навес от пыли. Первый доход базы.")),
  s("greenhouse", N_("Теплица"), 1, 40, 2, "A2", N_("Органика в пищу и рассаду.")),
  s("energy_panel", N_("Энергопанель"), 1, 60, 3, "A2", N_("Питание для насосов и вышек.")),
  s("refinery", N_("Переработка"), 3, 120, 5, "B1.1", N_("Железо и кварц превращаются в материалы.")),
  s("habitat", N_("Жилой блок"), 3, 200, 7, "B2.1", N_("Поселенцы платят за жильё.")),
  s("radar", N_("Радар"), 3, 320, 9, "B2.2", N_("Открывает карту вокруг базы.")),
  s("spire", N_("Шпиль связи"), 6, 500, 12, "C1", N_("Коммуникации между колониями.")),
  s("core", N_("Ядро терраформирования"), 8, 900, 20, "C2", N_("Меняет биом планеты.")),
];
export const structureOpen = (sp: Structure, level: string, developer: boolean) =>
  developer || levelIndex(level) >= levelIndex(sp.level);

// ─── платформы добычи ───────────────────────────────────────────────────────
/** Рисунок → клетки относительно находки: «#» — блок, «o» — сама находка. */
function draw(...rows: string[]): Cell[] {
  let ox = 0;
  let oy = 0;
  rows.forEach((r, y) => { const x = r.search(/[oO]/); if (x >= 0) { ox = x; oy = y; } });
  const out: Cell[] = [];
  rows.forEach((r, y) => [...r].forEach((c, x) => { if (c === "#" || c === "O") out.push([x - ox, y - oy]); }));
  return out;
}
const RING = draw("###", "#o#", "###");
export const PLATFORMS: Record<Resource, Cell[][]> = {
  water: [RING, draw("###", "#o#"), draw("#####", "#...#", "#.o.#", "#...#", "#####")],
  stone: [RING, draw("###o###"), draw("#####", "#.o.#", "#####")],
  organic: [RING, draw("##O###"), draw("###", "#o#", "#.#")],
  iron: [draw(".#.", "#o#", ".#."), draw(".#..", "#o##", ".#..", ".#.."),
    draw("#####", "#...#", "#.o.#", "#####", "#####")],
  quartz: [draw("#.#", ".o.", "#.#"), draw("#####", "..o..", "#####"), draw("#####", "#...#", "#.o.#", "#...#", "#####")],
};
export const YIELD: Record<Resource, number> = { water: 10, stone: 5, organic: 8, iron: 3, quartz: 4 };
export const YIELD_MULT: Record<Resource, number[]> = {
  water: [1, 0.6, 1.8], stone: [1, 0.8, 1.5], organic: [1, 0.7, 1.3], iron: [1, 1.3, 2], quartz: [1, 1.2, 1.6],
};
export const PLATFORM_HEIGHT: Record<Resource, number[]> = {
  water: [1, 2, 4], stone: [1, 2, 3], organic: [1, 2, 3], iron: [2, 3, 6], quartz: [2, 4, 8],
};
export const VARIANT_DESC: Record<Resource, string[]> = {
  water: [N_("Стандартная насосная площадка 3×3. Надёжная, средняя добыча."), N_("Компактная П-образная. Быстро строится, меньше вода."),
    N_("Расширенная с резервуаром 5×5. Максимальная добыча, много блоков.")],
  stone: [N_("Классический каменоломный контур 3×3. Сбалансированный."), N_("Линейная карьерная полоса. Удобна вдоль склона."),
    N_("Круглый фундамент с дроблённой зоной. Высокая добыча.")],
  organic: [N_("Стандартная компостная площадка 3×3."), N_("Тепличный ряд — удобен для длинных грядок."),
    N_("Компостная куча с вентиляцией. Ускоренное перегнивание.")],
  iron: [N_("Базовая шахта плюс-форма. Минимум блоков."), N_("Двойная шахта — два входа, лучше вентиляция."),
    N_("Промышленный комплекс с конвейером и дроблением. Максимум руды.")],
  quartz: [N_("Базовая печь крест-накрест. Компактная."), N_("Солнечная решётка — использует свет для очистки."),
    N_("Рефракторная башня — оптическое качество кварца.")],
};
export const RESOURCE_NAME: Record<string, string> = {
  water: N_("Источник воды"), stone: N_("Камень"), organic: N_("Органика"), iron: N_("Железная руда"),
  quartz: N_("Кварцевый песок"), spice: N_("Специя"), soil: N_("Грунт"),
};
export const RESOURCE_USE: Record<Resource, [string, string]> = {
  water: [N_("Для будущих поселенцев и раствора для стен."), N_("стены и инфраструктура")],
  stone: [N_("Укрепление фундамента и стен."), N_("стены")],
  organic: [N_("Почва для будущих теплиц."), N_("инфраструктура")],
  iron: [N_("Каркас и инструменты; переплавим позже."), N_("укрытие")],
  quartz: [N_("Стекло и солнечные панели."), N_("укрытие и инфраструктура")],
};
export const TIER_DESC = [
  N_("A1: базовые платформы и робот A1. Копайте грунт, ставьте первые блоки."),
  N_("A2: компактные платформы, робот A2 и пресс для грунта (блок из 3 единиц)."),
  N_("B1.1: все варианты платформ, робот B1.1, автовыгрузка и очистка воды."),
  N_("B1.2: робот B1.2, усилитель добычи +50% и быстрый шаг по карте."),
  N_("B2.1: робот B2.1, дистанционное управление отрядом и здания высотой 4."),
  N_("B2.2: робот B2.2, логистическая сеть и здания высотой 5."),
  N_("C1: робот C1, автостроитель и шпили высотой 6."),
  N_("C2: робот C2, ядро терраформирования и башни высотой 8."),
];
/** Сколько вариантов платформы открыто: A1 — один, A2 — два, дальше все три. */
export const openVariants = (index: number) => Math.min(3, index + 1);

// ─── находки и червь: те же случайные числа, что на десктопе ────────────────
export type Find = { res: Resource; layer: number };
export function findForCell(seed: number, x: number, y: number): Find | null {
  const rng = new PyRandom(`terraformer-edge:${seed}:${x}:${y}`);
  if (rng.random() >= 0.06) return null;
  const layer = rng.weighted([0, 1, 2], [5, 3, 2]);
  const res: Resource = layer === 0 ? rng.weighted(["organic", "quartz", "water"] as const, [6, 2, 2])
    : layer === 1 ? rng.weighted(["stone", "quartz"] as const, [7, 3]) : "iron";
  return { res, layer };
}

export type Worm = { x: number; y: number; heading: number; trail: Map<number, number>; cooldown: number; attacks: number; alive: boolean };
const DIRS: Cell[] = [[1, 0], [0, 1], [-1, 0], [0, -1]];
export const key = (x: number, y: number) => y * 1024 + x;
export const unkey = (k: number): Cell => [k % 1024, Math.floor(k / 1024)];

/** Один шаг червя; true — оставил специю. */
export function wormStep(w: Worm, mapW: number, mapH: number, seed: number, deposit: (x: number, y: number) => boolean): boolean {
  const rng = new PyRandom(`worm:${seed}:${w.x}:${w.y}:${w.cooldown}`);
  for (const [c, ttl] of w.trail) if (ttl <= 1) w.trail.delete(c); else w.trail.set(c, ttl - 1);
  w.trail.set(key(w.x, w.y), WORM_TRAIL_TTL);
  w.heading = (w.heading + rng.choice<number>([-1, 0, 1]) + 4) % 4;
  const free = (x: number, y: number) => x >= 0 && y >= 0 && x < mapW && y < mapH && !deposit(x, y);
  let [dx, dy] = DIRS[w.heading]!;
  if (!free(w.x + dx, w.y + dy)) {
    w.heading = (w.heading + 2) % 4;
    [dx, dy] = DIRS[w.heading]!;
    if (!free(w.x + dx, w.y + dy)) dx = dy = 0;
  }
  w.x += dx;
  w.y += dy;
  return rng.random() < WORM_SPICE_CHANCE;
}

/** Кратчайший путь по 4 направлениям (A*). Цель доступна, даже если занята. */
export function pathfind(from: Cell, to: Cell, w: number, h: number, blocked: (x: number, y: number) => boolean, limit = 6000): Cell[] {
  const [gx, gy] = to;
  if (gx < 0 || gy < 0 || gx >= w || gy >= h || (from[0] === gx && from[1] === gy)) return [];
  const start = key(...from);
  const goal = key(gx, gy);
  const cost = new Map([[start, 0]]);
  const prev = new Map<number, number>();
  // корзины по длине пути: в клеточной сетке f растёт только на 0 или 2
  const buckets: number[][] = [];
  let f = Math.abs(from[0] - gx) + Math.abs(from[1] - gy);
  buckets[f] = [start];
  for (let seen = 0; seen < limit;) {
    while (f < buckets.length && !buckets[f]?.length) f++;
    const cur = buckets[f]?.pop();
    if (cur === undefined) return [];
    const [x, y] = unkey(cur);
    const g = cost.get(cur)!;
    if (cur === goal) {
      const path: Cell[] = [];
      for (let k = cur; k !== start; k = prev.get(k)!) path.push(unkey(k));
      return path.reverse();
    }
    if (g + Math.abs(x - gx) + Math.abs(y - gy) < f) continue;
    seen++;
    for (const [dx, dy] of DIRS) {
      const nx = x + dx;
      const ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
      const n = key(nx, ny);
      if ((n !== goal && blocked(nx, ny)) || g + 1 >= (cost.get(n) ?? Infinity)) continue;
      cost.set(n, g + 1);
      prev.set(n, cur);
      (buckets[g + 1 + Math.abs(nx - gx) + Math.abs(ny - gy)] ??= []).push(n);
    }
  }
  return [];
}
