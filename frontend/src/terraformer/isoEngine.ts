/**
 * Игровой движок изометрической стратегии Терраформера.
 * Порт правил stamina/terraformer_strategy.py + адаптация для 60 FPS Canvas в браузере.
 */

export const MAP_W = 22;
export const MAP_H = 22;
export const WORM_DAMAGE = 34;
export const WORM_MOVE_EVERY = 3;
export const SAVE_KEY = "st_terraformer_save_v1";

export type Terrain = "sand" | "rock" | "iron" | "quartz" | "spice" | "water" | "green";
export type FogState = 0 | 1 | 2; // 0 = unseen, 1 = seen, 2 = visible
export type BuildingKind = "base" | "foundation" | "radar" | "refinery" | "greenhouse";

export type Tile = {
  x: number;
  y: number;
  terrain: Terrain;
  height: number; // 0..3
  amount: number; // запас ресурса на клетке
  fog: FogState;
  building: BuildingKind | null;
};

export type Unit = {
  id: number;
  name: string;
  x: number;
  y: number;
  tx: number;
  ty: number;
  hp: number;
  maxHp: number;
  task: "idle" | "move" | "dig";
};

export type Worm = {
  active: boolean;
  x: number;
  y: number;
  tickCount: number;
  trail: { x: number; y: number }[];
  warning: string;
};

export type Resources = {
  iron: number;
  quartz: number;
  spice: number;
  energy: number;
};

export type Quest = {
  id: string;
  title: string;
  desc: string;
  xp: number;
  done: boolean;
};

export type BuildCost = {
  kind: BuildingKind;
  name: string;
  hotkey: string;
  iron: number;
  quartz: number;
  spice: number;
  desc: string;
};

export const BUILDINGS: BuildCost[] = [
  {
    kind: "foundation",
    name: "Железная платформа",
    hotkey: "1",
    iron: 6,
    quartz: 0,
    spice: 0,
    desc: "Безопасный фундамент — песчаный червь не атакует на платформе (открывает A2).",
  },
  {
    kind: "radar",
    name: "Радар-маяк",
    hotkey: "2",
    iron: 8,
    quartz: 4,
    spice: 0,
    desc: "Рассеивает туман войны в радиусе 6 клеток.",
  },
  {
    kind: "refinery",
    name: "Очиститель специи",
    hotkey: "3",
    iron: 10,
    quartz: 6,
    spice: 4,
    desc: "Перерабатывает пряность (+2 специи и +4 энергии за цикл).",
  },
  {
    kind: "greenhouse",
    name: "Биокупол",
    hotkey: "4",
    iron: 12,
    quartz: 8,
    spice: 6,
    desc: "Озеленяет почву вокруг, повышая уровень терраформинга планеты.",
  },
];

export type StrategyState = {
  seed: number;
  tick: number;
  width: number;
  height: number;
  tiles: Tile[];
  units: Unit[];
  resources: Resources;
  worm: Worm;
  quests: Quest[];
  totalDug: number;
  platformsBuilt: number;
  radarsBuilt: number;
  greenhousesBuilt: number;
  xpEarned: number;
  log: string[];
};

function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function tileAt(st: StrategyState, x: number, y: number): Tile | null {
  if (x < 0 || y < 0 || x >= st.width || y >= st.height) return null;
  return st.tiles[y * st.width + x] ?? null;
}

export function createPlanet(seed = Math.floor(Math.random() * 100000), sight = 4): StrategyState {
  const rng = mulberry32(seed);
  const cx = Math.floor(MAP_W / 2);
  const cy = Math.floor(MAP_H / 2);
  const tiles: Tile[] = [];

  for (let y = 0; y < MAP_H; y++) {
    for (let x = 0; x < MAP_W; x++) {
      const dist = Math.hypot(x - cx, y - cy);
      let terrain: Terrain = "sand";
      let height = 0;
      let amount = 0;
      const r = rng();

      if (dist <= 2.2) {
        terrain = "sand";
        height = 0;
      } else if (dist <= 5.2 && r < 0.24) {
        terrain = r < 0.16 ? "iron" : "quartz";
        height = 1;
        amount = 14 + Math.floor(rng() * 10);
      } else if (r < 0.11) {
        terrain = "iron";
        height = 1;
        amount = 16 + Math.floor(rng() * 14);
      } else if (r < 0.19) {
        terrain = "quartz";
        height = 1;
        amount = 14 + Math.floor(rng() * 12);
      } else if (r < 0.27 && dist > 4.2) {
        terrain = "spice";
        height = 0;
        amount = 18 + Math.floor(rng() * 15);
      } else if (r < 0.33 && dist > 3.5) {
        terrain = "rock";
        height = 2;
      } else if (r < 0.36 && dist > 4) {
        terrain = "water";
        height = 0;
      }

      tiles.push({
        x,
        y,
        terrain,
        height,
        amount,
        fog: 0,
        building: x === cx && y === cy ? "base" : null,
      });
    }
  }

  // Гарантируем стартовые жилы рядом с базой
  const ensure = (dx: number, dy: number, t: Terrain, amt: number) => {
    const idx = (cy + dy) * MAP_W + (cx + dx);
    if (tiles[idx] && !tiles[idx]!.building) {
      tiles[idx]!.terrain = t;
      tiles[idx]!.height = t === "spice" ? 0 : 1;
      tiles[idx]!.amount = amt;
    }
  };
  ensure(2, 0, "iron", 24);
  ensure(-2, 1, "quartz", 20);
  ensure(3, -3, "spice", 28);

  const st: StrategyState = {
    seed,
    tick: 0,
    width: MAP_W,
    height: MAP_H,
    tiles,
    units: [
      { id: 1, name: "Юнит-1", x: cx + 1, y: cy, tx: cx + 1, ty: cy, hp: 100, maxHp: 100, task: "idle" },
      { id: 2, name: "Юнит-2", x: cx, y: cy + 1, tx: cx, ty: cy + 1, hp: 100, maxHp: 100, task: "idle" },
    ],
    resources: { iron: 12, quartz: 6, spice: 2, energy: 25 },
    worm: { active: false, x: 2, y: 2, tickCount: 0, trail: [], warning: "" },
    quests: [
      { id: "q_explore", title: "Разведка сектора", desc: "Исследовать 25% поверхности планеты", xp: 40, done: false },
      { id: "q_ore", title: "Первая руда", desc: "Добыть 10 единиц ресурсов (железо/кварц/специя)", xp: 50, done: false },
      { id: "q_platform", title: "Фундамент безопасности", desc: "Построить Железную платформу (открывает робота A2)", xp: 70, done: false },
      { id: "q_radar", title: "Око станции", desc: "Построить Радар-маяк для расширения обзора", xp: 60, done: false },
      { id: "q_spice", title: "Урожай специи", desc: "Накопить 15 единиц специи", xp: 80, done: false },
      { id: "q_green", title: "Зелёная планета", desc: "Построить Биокупол и озеленить 12 клеток", xp: 100, done: false },
    ],
    totalDug: 0,
    platformsBuilt: 0,
    radarsBuilt: 0,
    greenhousesBuilt: 0,
    xpEarned: 0,
    log: ["Высадка на планету завершена. Командная база активна."],
  };

  recomputeFog(st, sight);
  return st;
}

export function recomputeFog(st: StrategyState, unitSight = 4): void {
  for (const t of st.tiles) {
    if (t.fog === 2) t.fog = 1;
  }
  const reveal = (cx: number, cy: number, radius: number) => {
    const r2 = radius * radius;
    for (let y = Math.max(0, cy - radius); y <= Math.min(st.height - 1, cy + radius); y++) {
      for (let x = Math.max(0, cx - radius); x <= Math.min(st.width - 1, cx + radius); x++) {
        if ((x - cx) ** 2 + (y - cy) ** 2 <= r2) {
          const tile = tileAt(st, x, y);
          if (tile) tile.fog = 2;
        }
      }
    }
  };
  for (const u of st.units) reveal(u.x, u.y, unitSight);
  for (const t of st.tiles) {
    if (t.building === "base") reveal(t.x, t.y, 5);
    else if (t.building === "radar") reveal(t.x, t.y, 6);
    else if (t.building === "greenhouse") reveal(t.x, t.y, 3);
  }
}

export function exploredPercent(st: StrategyState): number {
  const seen = st.tiles.filter((t) => t.fog > 0).length;
  return Math.round((seen / Math.max(1, st.tiles.length)) * 100);
}

export function greenPercent(st: StrategyState): number {
  const g = st.tiles.filter((t) => t.terrain === "green").length;
  return Math.round((g / Math.max(1, st.tiles.length)) * 100);
}

export function orderUnit(st: StrategyState, unitId: number, x: number, y: number, dig = false): void {
  const u = st.units.find((a) => a.id === unitId);
  const t = tileAt(st, x, y);
  if (!u || !t) return;
  u.tx = x;
  u.ty = y;
  u.task = dig || t.amount > 0 ? "dig" : "move";
}

export function buildOnTile(
  st: StrategyState,
  kind: BuildingKind,
  x: number,
  y: number,
  sight = 4,
): { ok: boolean; reason?: string } {
  const tile = tileAt(st, x, y);
  if (!tile) return { ok: false, reason: "Клетка вне карты" };
  if (tile.fog === 0) return { ok: false, reason: "Сначала разведайте сектор" };
  if (tile.building) return { ok: false, reason: "На клетке уже есть постройка" };
  if (tile.terrain === "water" || tile.terrain === "rock") {
    return { ok: false, reason: "Нельзя строить на воде или скале" };
  }
  const spec = BUILDINGS.find((b) => b.kind === kind);
  if (!spec) return { ok: false, reason: "Неизвестное здание" };
  if (
    st.resources.iron < spec.iron ||
    st.resources.quartz < spec.quartz ||
    st.resources.spice < spec.spice
  ) {
    return { ok: false, reason: "Не хватает ресурсов" };
  }

  st.resources.iron -= spec.iron;
  st.resources.quartz -= spec.quartz;
  st.resources.spice -= spec.spice;
  tile.building = kind;
  if (kind === "foundation") {
    st.platformsBuilt += 1;
    st.log.unshift(`Построена Железная платформа (${x}, ${y}) — зона защищена от червя.`);
  } else if (kind === "radar") {
    st.radarsBuilt += 1;
    st.log.unshift(`Радар-маяк (${x}, ${y}) активирован — туман войны рассеян.`);
  } else if (kind === "refinery") {
    st.log.unshift(`Очиститель специи (${x}, ${y}) запущен.`);
  } else if (kind === "greenhouse") {
    st.greenhousesBuilt += 1;
    tile.terrain = "green";
    st.log.unshift(`Биокупол (${x}, ${y}) начал озеленение планеты!`);
  }
  st.log = st.log.slice(0, 12);
  recomputeFog(st, sight);
  evaluateQuests(st);
  return { ok: true };
}

export function digTileNow(st: StrategyState, x: number, y: number, workMult = 1): number {
  const tile = tileAt(st, x, y);
  if (!tile || tile.amount <= 0) return 0;
  const gain = Math.min(tile.amount, Math.max(1, Math.round(2 * workMult)));
  tile.amount -= gain;
  st.totalDug += gain;
  if (tile.terrain === "iron") st.resources.iron += gain;
  else if (tile.terrain === "quartz") st.resources.quartz += gain;
  else if (tile.terrain === "spice") {
    st.resources.spice += gain;
    // Добыча специи на открытом песке может привлечь песчаного червя
    if (!st.worm.active && st.tick > 3 && (st.totalDug + x + y) % 3 === 0) {
      st.worm.active = true;
      st.worm.x = Math.max(1, Math.min(st.width - 2, x + (x < st.width / 2 ? 4 : -4)));
      st.worm.y = Math.max(1, Math.min(st.height - 2, y + (y < st.height / 2 ? 4 : -4)));
      st.worm.trail = [{ x: st.worm.x, y: st.worm.y }];
      st.worm.warning = "⚠ ВИБРАЦИЯ ПЕСКА — ПЕСЧАНЫЙ ЧЕРВЬ РЯДОМ! Уведите отряд на платформу!";
      st.log.unshift(st.worm.warning);
      st.log = st.log.slice(0, 12);
    }
  }
  if (tile.amount <= 0) {
    tile.terrain = "sand";
    tile.height = 0;
  }
  evaluateQuests(st);
  return gain;
}

export function stepTick(st: StrategyState, sight = 4, workMult = 1): void {
  st.tick += 1;

  // 1. Движение и добыча юнитов
  for (const u of st.units) {
    if (u.x !== u.tx || u.y !== u.ty) {
      const dx = Math.sign(u.tx - u.x);
      const dy = Math.sign(u.ty - u.y);
      const nx = u.x + dx;
      const ny = u.y + dy;
      const next = tileAt(st, nx, ny);
      if (next && next.terrain !== "water") {
        u.x = nx;
        u.y = ny;
      } else {
        u.tx = u.x;
        u.ty = u.y;
      }
    } else if (u.task === "dig") {
      const tile = tileAt(st, u.x, u.y);
      if (tile && tile.amount > 0) {
        digTileNow(st, u.x, u.y, workMult);
      } else {
        u.task = "idle";
      }
    }
    // Починка у базы или на платформе
    const cur = tileAt(st, u.x, u.y);
    if ((cur?.building === "base" || cur?.building === "foundation") && u.hp < u.maxHp) {
      u.hp = Math.min(u.maxHp, u.hp + 8);
    }
  }

  // 2. Здания (очистители и биокуполы) каждые 4 тика
  if (st.tick % 4 === 0) {
    for (const t of st.tiles) {
      if (t.building === "refinery") {
        st.resources.spice += 2;
        st.resources.energy += 4;
      } else if (t.building === "greenhouse") {
        // Озеленяем случайную песчаную клетку рядом
        for (let dy = -2; dy <= 2; dy++) {
          let spread = false;
          for (let dx = -2; dx <= 2; dx++) {
            const nb = tileAt(st, t.x + dx, t.y + dy);
            if (nb && nb.terrain === "sand" && !nb.building) {
              nb.terrain = "green";
              spread = true;
              break;
            }
          }
          if (spread) break;
        }
      }
    }
  }

  // 3. Песчаный червь (обходит платформы foundation и базу!)
  if (st.worm.active) {
    st.worm.tickCount += 1;
    if (st.worm.tickCount % WORM_MOVE_EVERY === 0) {
      // Цель — ближайший юнит на открытом песке (не на foundation/base!)
      const exposed = st.units.filter((u) => {
        const tile = tileAt(st, u.x, u.y);
        return tile && tile.building !== "foundation" && tile.building !== "base" && tile.terrain !== "rock";
      });
      if (exposed.length === 0) {
        st.worm.active = false;
        st.worm.warning = "";
        st.log.unshift("Отряд на безопасном фундаменте — песчаный червь ушёл в глубину.");
        st.log = st.log.slice(0, 12);
      } else {
        const target = exposed[0]!;
        const nx = st.worm.x + Math.sign(target.x - st.worm.x);
        const ny = st.worm.y + Math.sign(target.y - st.worm.y);
        const nt = tileAt(st, nx, ny);
        if (nt && nt.building !== "foundation" && nt.building !== "base") {
          st.worm.x = nx;
          st.worm.y = ny;
          st.worm.trail = [...st.worm.trail.slice(-7), { x: nx, y: ny }];
        }
        if (st.worm.x === target.x && st.worm.y === target.y) {
          target.hp = Math.max(10, target.hp - WORM_DAMAGE);
          st.log.unshift(`Червь атаковал ${target.name} (-${WORM_DAMAGE} HP)!`);
          st.log = st.log.slice(0, 12);
          st.worm.active = false;
          st.worm.warning = "";
        }
      }
    }
  }

  recomputeFog(st, sight);
  evaluateQuests(st);
}

export function evaluateQuests(st: StrategyState): number {
  let gained = 0;
  const greenCount = st.tiles.filter((t) => t.terrain === "green").length;
  const checks: Record<string, boolean> = {
    q_explore: exploredPercent(st) >= 25,
    q_ore: st.totalDug >= 10,
    q_platform: st.platformsBuilt >= 1,
    q_radar: st.radarsBuilt >= 1,
    q_spice: st.resources.spice >= 15,
    q_green: st.greenhousesBuilt >= 1 && greenCount >= 12,
  };
  for (const q of st.quests) {
    if (!q.done && checks[q.id]) {
      q.done = true;
      st.xpEarned += q.xp;
      gained += q.xp;
      st.log.unshift(`✓ Задание выполнено: ${q.title} (+${q.xp} XP)`);
      st.log = st.log.slice(0, 12);
    }
  }
  return gained;
}

export function saveStrategy(st: StrategyState): void {
  try {
    localStorage.setItem(SAVE_KEY, JSON.stringify(st));
  } catch {
    /* ignore */
  }
}

export function loadStrategy(): StrategyState | null {
  try {
    const raw = localStorage.getItem(SAVE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as StrategyState;
    if (Array.isArray(parsed.tiles) && parsed.tiles.length === MAP_W * MAP_H) return parsed;
    return null;
  } catch {
    return null;
  }
}
