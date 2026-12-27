import { describe, expect, it } from "vitest";
import { FlowModel, SiteModel } from "./model";
import cases from "./scheme_cases.json";
import type { Flow, Scheme, Site } from "./types";

const all = (cases as unknown as { data: Scheme }[]).map((c) => c.data);
const shop = all.filter((d) => d.kind === "site")[1] as Site;
const blank = (): Flow => ({ v: 1, kind: "flow", nodes: [], edges: [] });

/** Те же случаи, что в tests/test_scheme_model.py десктопа. */
describe("правки схемы", () => {
  const start = () => {
    const m = new FlowModel(blank());
    const a = m.add("step", 100, 100, "А")!;
    const b = m.add("step", 100, 300, "Б")!;
    return { m, a, b };
  };

  it("следующий шаг соединяется и находит свободное место", () => {
    const { m, a } = start();
    m.pick(a);
    const c = m.node(m.grow())!;
    m.pick(a);
    const d = m.node(m.grow())!;
    expect(m.edges.map((e) => [e.from, e.to])).toEqual([[a, c.id], [a, d.id]]);
    expect([c.x, c.y]).not.toEqual([d.x, d.y]);
  });

  it("отмена и повтор", () => {
    const { m, a, b } = start();
    m.setText(a, "Новое");
    m.connect(a, b);
    m.undo();
    expect([m.edges.length, m.edge]).toEqual([0, null]);
    m.undo();
    expect(m.node(a)!.text).toBe("А");
    m.undo(false);
    m.undo(false);
    expect([m.node(a)!.text, m.edges.length]).toEqual(["Новое", 1]);
    expect(m.undo(false)).toBe(false);
  });

  it("повторная стрелка и петля не создаются, разворот меняет стороны", () => {
    const { m, a, b } = start();
    expect(m.connect(a, b)).toBeTruthy();
    expect(m.connect(a, b)).toBeNull();
    expect(m.connect(a, a)).toBeNull();
    m.pickEdge(m.edges[0].id);
    m.editEdge({ fs: "r", text: "да" });
    m.reverse();
    expect(m.edges[0]).toEqual({ id: "e1", from: b, to: a, text: "да", ts: "r" });
  });

  it("удаление забирает стрелки, рамка — содержимое", () => {
    const { m, a, b } = start();
    m.connect(a, b);
    m.pick(a);
    m.delete();
    expect([m.nodes.length, m.edges.length]).toEqual([1, 0]);
    m.add("frame", 100, 200);
    Object.assign(m.selected()[0], { x: -200, y: -100, w: 600, h: 600 });
    const x = m.node(b)!.x;
    m.nudge(10, 0);
    expect(m.node(b)!.x).toBe(x + 10);
  });

  it("выравнивание и равные промежутки", () => {
    const { m, a, b } = start();
    const c = m.add("if", 333, 900)!;
    m.pickAll();
    m.align("center");
    expect(new Set(m.nodes.map((n) => n.x + n.w / 2)).size).toBe(1);
    m.spread("y");
    const [p, q, r] = [a, b, c].map((id) => m.node(id)!);
    expect(q.y - p.y - p.h).toBe(r.y - q.y - q.h);
  });

  it("копия сохраняет внутренние стрелки", () => {
    const { m, a, b } = start();
    m.connect(a, b);
    m.pickAll();
    m.duplicate();
    expect([m.nodes.length, m.edges.length]).toEqual([4, 2]);
    expect(new Set([...m.nodes, ...m.edges].map((x) => x.id)).size).toBe(6);
  });
});

describe("правки макета", () => {
  it("новая страница берёт шапку и подвал, блок встаёт над подвалом", () => {
    const m = new SiteModel(shop);
    m.addPage("Доставка");
    m.addBlock({ id: "x", type: "text", title: "", text: "", items: [] });
    expect(m.here.blocks.map((b) => b.type)).toEqual(["header", "menu", "text", "footer"]);
  });

  it("удаление страницы гасит ссылки, последняя остаётся", () => {
    const m = new SiteModel(shop);
    m.openPage("item");
    m.deletePage();
    expect(JSON.stringify(m.data)).not.toContain('"to":"item"');
    m.undo();
    expect(m.pages.map((p) => p.id)).toContain("item");
    while (m.deletePage());
    expect(m.pages).toHaveLength(1);
  });

  it("переставить, повторить, отменить", () => {
    const m = new SiteModel(shop);
    m.cycle(1);
    const first = m.block;
    m.moveBlock(1);
    expect(m.here.blocks[1].id).toBe(first);
    m.duplicate();
    m.deleteBlock();
    m.undo();
    m.undo();
    m.undo();
    expect(m.data).toEqual(shop);
  });
});
