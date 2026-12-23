import { describe, expect, it } from "vitest";
import fixture from "./desktopFixture.json";
import { fbm, TrainerModel, platformCells, type Pilot } from "./model";
import { PyRandom } from "./pyRandom";
import { findForCell, key, maxHeight, pathfind, unkey, wormStep, type Worm } from "./strategy";

const CADET: Pilot = { cefr: {}, developer: false };
const fresh = (seed = fixture.seed) => new TrainerModel(CADET, seed);

describe("совпадает с десктопом", () => {
  it("случайные числа, находки, рельеф и путь червя — те же", () => {
    const rng = new PyRandom("проверка");
    expect(fixture.random.map(() => rng.random())).toEqual(fixture.random);
    const finds: unknown[] = [];
    for (let y = 0; y < 40; y++) for (let x = 0; x < 64; x++) { const f = findForCell(fixture.seed, x, y); if (f) finds.push([x, y, f.res, f.layer]); }
    expect(finds).toEqual(fixture.finds);
    for (const [x, y, v] of fixture.elev) expect(fbm(x!, y!, fixture.seed)).toBeCloseTo(v!, 8);
    const at = new Set(fixture.finds.map((f) => key(f[0] as number, f[1] as number)));
    const w: Worm = { x: 58, y: 34, heading: 0, trail: new Map(), cooldown: 0, attacks: 0, alive: true };
    expect(fixture.worm.map(() => { const s = wormStep(w, 64, 40, fixture.seed, (x, y) => at.has(key(x, y))); return [w.x, w.y, Number(s)]; })).toEqual(fixture.worm);
  });
});

describe("тренажёр", () => {
  it("отсек вмещает пять, блок опустошает его и ложится в фундамент", () => {
    const m = fresh(), u = m.main;
    let dug = 0;
    for (let x = 10; dug < 5; x++) if (m.digAt(x, 30) === "ok") dug++;
    expect(u.holds.soil).toBe(5);
    expect(m.digAt(40, 30)).toBe("hold_full");
    expect(m.placeBlock(30, 30).ok).toBe(false);
    expect(m.placeBlock(2, 2).ok).toBe(true);
    expect([u.holds.soil, m.foundation]).toEqual([0, [1, 12]]);
    expect(m.digAt(3, 2)).toBe("site");
  });

  it("АВТО само копает, находит и строит — уровень A1 проходится до A2", () => {
    const m = fresh();
    m.worm.alive = false;
    m.setMode([m.main], "autonomous");
    for (let i = 0; i < 6000 && !m.done.has("a1-platform"); i++) m.tick();
    expect([...m.done]).toEqual(expect.arrayContaining(["a1-dig", "a1-find", "a1-platform"]));
    expect(m.standing.current.level).not.toBe("A1");
    expect(m.units.length).toBeGreaterThan(1);
    expect([m.w, m.h]).toEqual([64, 40]); // карту расширяет пилот, а не автомат
  });

  it("глина не закрывает путь к железу: блок забирает все слои", () => {
    const m = new TrainerModel({ cefr: {}, developer: true }, 5);
    const u = m.addUnit("A1", 20, 20);
    Object.assign(u.holds, { soil: 5, clay: 5, metal: 2 });
    expect(m.placeBlock(2, 2, u).ok).toBe(true);
    expect([u.holds.soil, u.holds.clay, u.holds.metal]).toEqual([0, 0, 0]);
  });

  it("специю надо подобрать — она лежит на клетке, а не падает в отсек сама", () => {
    const m = fresh(), u = m.main;
    m.spiceCells.add(key(u.x + 1, u.y));
    expect(m.total("spice")).toBe(0);
    m.move(1, 0);
    expect([m.total("spice"), m.spiceCells.size]).toEqual([1, 0]);
  });

  it("отряд обходит преграды, а из ямы среди ям всё равно выезжает", () => {
    const wall = (x: number, y: number) => x === 5 && y < 9;
    const path = pathfind([2, 2], [8, 2], 20, 10, wall);
    expect(path.at(-1)).toEqual([8, 2]);
    expect(path).toHaveLength(20);
    expect(path.some(([x, y]) => wall(x, y))).toBe(false);
    const m = fresh(), { x, y } = m.main;
    for (let j = -2; j <= 2; j++) for (let i = -2; i <= 2; i++) m.dug[(y + j) * m.w + x + i] = 1;
    expect(m.commandMove(x + 6, y)).toBe(1);
  });

  it("карта растёт у края, а находки, постройки и чертёж остаются на своих местах", () => {
    const m = fresh();
    const [fx, fy, res] = fixture.finds.find((f) => (f[0] as number) > 10 && f[3] === 0) as [number, number, string];
    m.digAt(fx, fy);
    expect(m.platforms[0]?.resource).toBe(res);
    m.commandMove(2, 20);
    for (let i = 0; i < 60 && m.w === 64; i++) m.tick();
    expect([m.w, m.shift[0]]).toEqual([68, -4]);
    expect(m.revealed.get(key(fx + 4, fy))?.res).toBe(res);
    const back = TrainerModel.fromBlueprint(JSON.parse(JSON.stringify(m.toBlueprint())), CADET)!;
    expect([...back.revealed]).toEqual([...m.revealed]);
    expect(back.toBlueprint()).toEqual(JSON.parse(JSON.stringify(m.toBlueprint())));
    for (const [x, y, r] of fixture.finds.slice(0, 40) as [number, number, string][]) expect(back.findAt(x + 4, y)?.res).toBe(r);
  });

  it("высокую платформу строит только подходящая машина", () => {
    const m = fresh();
    m.platforms.push({ resource: "iron", center: [20, 20], variant: 0, built: new Set(), complete: false, priority: 1, height: 2 });
    m.main.holds.soil = 5;
    expect(maxHeight("A1")).toBe(1);
    const [x, y] = platformCells(m.platforms[0]!)[0]!;
    expect(m.placeBlock(x, y).ok).toBe(false);
    expect(unkey(key(x, y))).toEqual([x, y]);
  });
});
