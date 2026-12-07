import { describe, expect, it } from "vitest";
import {
  buildOnTile,
  createPlanet,
  digTileNow,
  exploredPercent,
  orderUnit,
  stepTick,
  tileAt,
} from "./isoEngine";
import { isRobotUnlocked, ROBOTS, robotById } from "./robots";

describe("terraformer isoEngine & robots", () => {
  it("содержит ровно 12 роботов (8 CEFR + 4 частотных)", () => {
    expect(ROBOTS.length).toBe(12);
    expect(ROBOTS.filter((r) => r.line === "cefr").length).toBe(8);
    expect(ROBOTS.filter((r) => r.line === "freq").length).toBe(4);
    expect(isRobotUnlocked(robotById("a1"), {}, false)).toBe(true);
    expect(isRobotUnlocked(robotById("a2"), {}, false)).toBe(false);
    expect(isRobotUnlocked(robotById("a2"), {}, true)).toBe(true);
  });

  it("генерирует планету с базой, туманом войны и стартовыми жилами", () => {
    const st = createPlanet(42, 4);
    expect(st.tiles.length).toBe(st.width * st.height);
    expect(exploredPercent(st)).toBeGreaterThan(5);
    const cx = Math.floor(st.width / 2);
    const cy = Math.floor(st.height / 2);
    expect(tileAt(st, cx, cy)?.building).toBe("base");
    expect(tileAt(st, cx + 2, cy)?.terrain).toBe("iron");
  });

  it("добывает ресурсы, строит Железную платформу и защищает от червя", () => {
    const st = createPlanet(101, 4);
    const cx = Math.floor(st.width / 2);
    const cy = Math.floor(st.height / 2);

    const dug = digTileNow(st, cx + 2, cy, 1.5);
    expect(dug).toBeGreaterThan(0);
    expect(st.totalDug).toBe(dug);

    // Строим Железную платформу на разведанной свободной клетке рядом с базой
    const res = buildOnTile(st, "foundation", cx + 1, cy + 1, 4);
    expect(res.ok).toBe(true);
    expect(st.platformsBuilt).toBe(1);
    expect(st.quests.find((q) => q.id === "q_platform")?.done).toBe(true);

    // Ставим всех юнитов на базу/платформу и запускаем червя — червь должен отступить!
    st.units[0]!.x = cx;
    st.units[0]!.y = cy;
    st.units[0]!.tx = cx;
    st.units[0]!.ty = cy;
    st.units[1]!.x = cx + 1;
    st.units[1]!.y = cy + 1;
    st.units[1]!.tx = cx + 1;
    st.units[1]!.ty = cy + 1;
    st.worm.active = true;
    st.worm.tickCount = 2;
    stepTick(st, 4, 1);
    expect(st.worm.active).toBe(false);
  });

  it("отправляет юнита по приказу к цели", () => {
    const st = createPlanet(7, 4);
    const u = st.units[0]!;
    const targetX = u.x + 1;
    const targetY = u.y;
    orderUnit(st, u.id, targetX, targetY);
    stepTick(st, 4, 1);
    expect(u.x).toBe(targetX);
  });
});
