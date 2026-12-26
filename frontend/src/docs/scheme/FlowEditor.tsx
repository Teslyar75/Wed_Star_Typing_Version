/** Редактор блок-схемы: фигуры, стрелки, масштаб, выравнивание. Правила правок — model.ts, рисунок — scene.ts. */
import { type KeyboardEvent, memo, type PointerEvent, useCallback, useEffect, useMemo, useReducer, useRef, useState } from "react";
import { t } from "../../i18n";
import { MenuButton, type MenuItem, MenuList } from "./Menu";
import { type AlignHow, FlowModel, snap } from "./model";
import { colorNames, shapeNames } from "./names";
import { Shapes } from "./SceneView";
import { anchor, colorOf, edgeRoute, edgeScene, flowScene, labelAt, nodeScene, obstacles } from "./scene";
import { COLORS, type Flow, type FlowEdge, type FlowNode, LIMITS, type Prim, SHAPES, type Shape, type Side, SIDES } from "./types";
import "./scheme.css";

export type EditorProps<T> = {
  data: T;
  onChange: (data: T) => void;
  onClose?: () => void;
  onExport: (kind: "png" | "svg" | "zip") => void;
};
type View = { k: number; ox: number; oy: number };
type Drag =
  | { mode: "pan"; x: number; y: number }
  | { mode: "box"; x: number; y: number; x2: number; y2: number }
  | { mode: "move"; x: number; y: number; dx: number; dy: number; ids: Set<string>; moved: boolean }
  | { mode: "size"; id: string; dx: number; dy: number }
  | { mode: "link"; from: string; side: Side; x: number; y: number };
type Editing = { id: string; edge: boolean; x: number; y: number; w: number; h: number; text: string };

/** Фигура или стрелка (у неё есть путь): перерисовывается, только когда сменился её рисунок. */
const Part = memo(function Part({ id, items, pts, on }: { id: string; items: Prim[]; pts?: number[][]; on?: boolean }) {
  return (
    <g data-ref={id} className={pts ? "sch-edge" + (on ? " on" : "") : "sch-node"}>
      {pts ? <polyline className="sch-reach" points={pts.join(" ")} /> : null}
      <Shapes items={items} />
    </g>
  );
});

/** Свой буфер: фигуры переносятся и между схемами. */
let clip: Flow | null = null;
const MIN = 0.1;
const MAX = 4;

export default function FlowEditor({ data, onChange, onClose, onExport }: EditorProps<Flow>) {
  const m = useRef<FlowModel>(null as unknown as FlowModel);
  if (!m.current) m.current = new FlowModel(data);
  const model = m.current;
  const [, redraw] = useReducer((n: number) => n + 1, 0);
  const [view, setView] = useState<View>({ k: 1, ox: 40, oy: 40 });
  const v = useRef(view);
  v.current = view;
  const [drag, setDrag] = useState<Drag | null>(null);
  const [editing, setEditing] = useState<Editing | null>(null);
  const [linkFrom, setLinkFrom] = useState<string | null>(null);
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null);
  const [note, setNote] = useState("");
  const board = useRef<HTMLDivElement | null>(null);
  const touched = useRef(false);
  const fingers = useRef(new Map<number, { x: number; y: number }>());
  const input = useRef<HTMLTextAreaElement | null>(null);
  const names = shapeNames();

  // -- рисунок: у каждой фигуры и стрелки свой готовый набор, меняется только затронутое
  const cache = useRef(new Map<string, { key: string; items: Prim[]; pts?: number[][] }>());
  const nodeKey = (n: FlowNode) => `${n.shape}|${n.x}|${n.y}|${n.w}|${n.h}|${n.color}|${n.text}`;
  const byId = new Map(model.nodes.map((n) => [n.id, n]));
  const moving = drag?.mode === "move" && drag.moved;
  // при перетаскивании остальные фигуры и стрелки стоят: их готовый рисунок даже не сверяем
  const still = (...ids: string[]) => drag?.mode === "move" && drag.moved && !ids.some((id) => drag.ids.has(id));
  const drawnNode = (n: FlowNode) => {
    let got = cache.current.get(n.id);
    if (got && still(n.id)) return got.items;
    const key = nodeKey(n);
    if (got?.key !== key) {
      got = { key, items: nodeScene(n) };
      cache.current.set(n.id, got);
    }
    return got.items;
  };
  // номер расстановки растёт, когда сдвинулась любая фигура: по нему стрелка узнаёт, что пора обойти препятствия заново
  const layout = useRef({ key: "", n: 0 });
  if (!moving) {
    const key = model.nodes.map(nodeKey).join(";");
    if (key !== layout.current.key) layout.current = { key, n: layout.current.n + 1 };
  }
  const drawnEdge = (e: FlowEdge) => {
    let got = cache.current.get(e.id);
    if (got && still(e.from, e.to)) return got;
    const own = `${JSON.stringify(e)}|${nodeKey(byId.get(e.from)!)}|${nodeKey(byId.get(e.to)!)}`;
    // на лету обход чужих фигур не считаем: точный путь — когда фигуру отпустили
    if (!got || (moving ? !got.key.startsWith(own) : got.key !== `${own}#${layout.current.n}`)) {
      const others = moving ? [] : obstacles(model.data, e);
      const items = edgeScene(e, byId, others);
      got = { key: `${own}#${moving ? 0 : layout.current.n}`, items, pts: (items[0] as { pts: number[][] }).pts };
      cache.current.set(e.id, got);
    }
    return got;
  };

  // -- вид
  const world = useCallback((cx: number, cy: number): [number, number] => {
    const r = board.current!.getBoundingClientRect();
    return [(cx - r.left - v.current.ox) / v.current.k, (cy - r.top - v.current.oy) / v.current.k];
  }, []);
  const fit = useCallback(() => {
    const r = board.current?.getBoundingClientRect();
    if (!r?.width) return;
    const sc = flowScene(m.current.data);
    const k = Math.max(MIN, Math.min(1.25, r.width / sc.w, r.height / sc.h));
    setView({ k, ox: (r.width - sc.w * k) / 2 - sc.x * k, oy: (r.height - sc.h * k) / 2 - sc.y * k });
  }, []);
  const zoom = useCallback((by: number, cx?: number, cy?: number) => {
    touched.current = true;
    const r = board.current!.getBoundingClientRect();
    const x = cx === undefined ? r.width / 2 : cx - r.left;
    const y = cy === undefined ? r.height / 2 : cy - r.top;
    setView((o) => {
      const k = Math.max(MIN, Math.min(MAX, o.k * by));
      return { k, ox: x - (x - o.ox) * (k / o.k), oy: y - (y - o.oy) * (k / o.k) };
    });
  }, []);
  const pan = useCallback((dx: number, dy: number) => {
    touched.current = true;
    setView((o) => ({ ...o, ox: o.ox + dx, oy: o.oy + dy }));
  }, []);

  useEffect(() => {
    const el = board.current!;
    fit();
    el.focus({ preventScroll: true });
    const ro = new ResizeObserver(() => {
      if (!touched.current) fit();
    });
    ro.observe(el);
    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      e.stopPropagation();
      if (e.ctrlKey || e.metaKey) zoom(Math.exp(-e.deltaY * 0.0015), e.clientX, e.clientY);
      else if (e.shiftKey && !e.deltaX) pan(-e.deltaY, 0);
      else pan(-e.deltaX, -e.deltaY);
    };
    el.addEventListener("wheel", wheel, { passive: false });
    return () => {
      ro.disconnect();
      el.removeEventListener("wheel", wheel);
    };
  }, [fit, zoom, pan]);

  // -- правки
  const changed = useCallback(() => {
    redraw();
    onChange(m.current.data);
  }, [onChange]);

  const show = useCallback(() => {
    const [n] = m.current.selected();
    const r = board.current?.getBoundingClientRect();
    if (!n || !r) return;
    const x = (n.x + n.w / 2) * v.current.k + v.current.ox;
    const y = (n.y + n.h / 2) * v.current.k + v.current.oy;
    if (x < 30 || y < 30 || x > r.width - 30 || y > r.height - 30) pan(r.width / 2 - x, r.height / 2 - y);
  }, [pan]);

  const editText = useCallback(() => {
    const { k, ox, oy } = v.current;
    const e = model.getEdge(model.edge);
    const ns = model.selected();
    if (e) {
      const [x, y] = labelAt(edgeRoute(e, new Map(model.nodes.map((n) => [n.id, n])), obstacles(model.data, e)));
      setEditing({ id: e.id, edge: true, x: x * k + ox - 90, y: y * k + oy - 16, w: 180, h: 32, text: e.text });
    } else if (ns.length === 1) {
      const n = ns[0];
      const h = n.shape === "frame" ? 36 : Math.max(44, n.h * k);
      setEditing({ id: n.id, edge: false, x: n.x * k + ox, y: n.y * k + oy, w: Math.max(130, n.w * k), h, text: n.text });
    }
  }, [model]);
  useEffect(() => {
    input.current?.focus();
    input.current?.select();
  }, [editing?.id]);

  const commit = (keep = true) => {
    if (!editing) return;
    const text = input.current?.value ?? editing.text;
    setEditing(null);
    if (keep && editing.edge) {
      const clean = text.split(/\s+/).join(" ").trim().slice(0, LIMITS.label);
      if (clean !== model.getEdge(editing.id)?.text) {
        model.pickEdge(editing.id);
        model.editEdge({ text: clean });
        changed();
      }
    } else if (keep && text.trim() !== model.node(editing.id)?.text) {
      model.setText(editing.id, text);
      changed();
    }
  };
  // недописанная надпись не теряется, когда редактор закрывают
  const last = useRef(commit);
  last.current = commit;
  useEffect(() => () => last.current(), []);

  const center = () => {
    const r = board.current!.getBoundingClientRect();
    return world(r.left + r.width / 2, r.top + r.height / 2);
  };
  const add = (shape: Shape, at?: [number, number]) => {
    const [x, y] = at ?? center();
    if (!model.add(shape, x, y, "", !at)) {
      setNote(t("Слишком много фигур: предел — {0}").replace("{0}", String(LIMITS.nodes)));
      return;
    }
    changed();
    show();
    editText();
  };
  const grow = () => {
    if (model.grow()) {
      changed();
      show();
      editText();
    }
  };
  const remove = () => {
    model.delete();
    changed();
    board.current?.focus();
  };
  const undo = (back: boolean) => {
    if (model.undo(back)) changed();
  };
  const startLink = () => {
    if (model.sel.size !== 1) return;
    setLinkFrom([...model.sel][0]);
    setNote(t("Куда вести стрелку? Щёлкните фигуру или выберите её клавишей Tab и нажмите Enter. Esc — отмена."));
    board.current?.focus();
  };
  const finishLink = (id: string | null) => {
    if (linkFrom && id && id !== linkFrom && model.connect(linkFrom, id)) changed();
    setLinkFrom(null);
    setNote("");
  };

  // -- мышь, перо, палец
  const down = (e: PointerEvent<HTMLDivElement>) => {
    if ((e.target as Element).closest(".sch-input")) return;
    commit();
    touched.current = true;
    board.current!.focus({ preventScroll: true });
    fingers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (fingers.current.size > 1) {
      setDrag(null);
      return;
    }
    board.current!.setPointerCapture?.(e.pointerId);
    const hit = (e.target as Element).closest<SVGElement>("[data-ref],[data-port],[data-grip]")?.dataset;
    const [x, y] = world(e.clientX, e.clientY);
    const more = e.shiftKey || e.ctrlKey || e.metaKey;
    if (e.button === 1) {
      e.preventDefault();
      setDrag({ mode: "pan", x: e.clientX, y: e.clientY });
    } else if (e.button === 2) {
      if (hit?.ref && byId.has(hit.ref) && !model.sel.has(hit.ref)) model.pick(hit.ref);
      else if (hit?.ref && !byId.has(hit.ref)) model.pickEdge(hit.ref);
    } else if (hit?.port) {
      setDrag({ mode: "link", from: model.selected()[0].id, side: hit.port as Side, x, y });
    } else if (hit?.grip !== undefined) {
      const n = model.selected()[0];
      model.remember();
      setDrag({ mode: "size", id: n.id, dx: n.x + n.w - x, dy: n.y + n.h - y });
    } else if (hit?.ref && byId.has(hit.ref)) {
      if (linkFrom) {
        finishLink(hit.ref);
        return;
      }
      model.pick(hit.ref, more);
      if (model.sel.size) setDrag({ mode: "move", x, y, dx: 0, dy: 0, ids: model.carried(), moved: false });
    } else if (hit?.ref) model.pickEdge(hit.ref);
    else {
      if (!more) model.pick(null);
      setDrag(e.pointerType === "touch" ? { mode: "pan", x: e.clientX, y: e.clientY } : { mode: "box", x, y, x2: x, y2: y });
    }
    redraw();
  };

  const move = (e: PointerEvent<HTMLDivElement>) => {
    const was = fingers.current.get(e.pointerId);
    if (was && fingers.current.size === 2) {
      const [a, b] = [...fingers.current.entries()].map(([id, p]) => (id === e.pointerId ? { was, now: { x: e.clientX, y: e.clientY } } : { was: p, now: p }));
      const d = (p: "was" | "now") => Math.hypot(a[p].x - b[p].x, a[p].y - b[p].y) || 1;
      zoom(d("now") / d("was"), (a.now.x + b.now.x) / 2, (a.now.y + b.now.y) / 2);
      pan((e.clientX - was.x) / 2, (e.clientY - was.y) / 2);
    }
    if (was) fingers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (!drag) return;
    const [x, y] = world(e.clientX, e.clientY);
    if (drag.mode === "pan") {
      pan(e.clientX - drag.x, e.clientY - drag.y);
      setDrag({ ...drag, x: e.clientX, y: e.clientY });
    } else if (drag.mode === "box") setDrag({ ...drag, x2: x, y2: y });
    else if (drag.mode === "link") setDrag({ ...drag, x, y });
    else if (drag.mode === "size") {
      const n = model.node(drag.id)!;
      model.resize(drag.id, x + drag.dx - n.x, y + drag.dy - n.y);
      redraw();
    } else {
      const [dx, dy] = [snap(x - drag.x), snap(y - drag.y)];
      if (dx === drag.dx && dy === drag.dy) return;
      if (!drag.moved) model.remember();
      model.shift(drag.ids, dx - drag.dx, dy - drag.dy);
      setDrag({ ...drag, dx, dy, moved: true });
    }
  };

  const up = (e: PointerEvent<HTMLDivElement>) => {
    fingers.current.delete(e.pointerId);
    if (!drag) return;
    setDrag(null);
    if (drag.mode === "size" || (drag.mode === "move" && drag.moved)) changed();
    else if (drag.mode === "box" && Math.abs(drag.x2 - drag.x) + Math.abs(drag.y2 - drag.y) > 6 / view.k) {
      model.pickBox(Math.min(drag.x, drag.x2), Math.min(drag.y, drag.y2), Math.max(drag.x, drag.x2), Math.max(drag.y, drag.y2));
      redraw();
    } else if (drag.mode === "link") {
      const ref = document.elementFromPoint?.(e.clientX, e.clientY)?.closest<SVGElement>("[data-ref]")?.dataset.ref;
      if (ref && byId.has(ref)) {
        if (ref !== drag.from && model.connect(drag.from, ref)) changed();
      } else if (!ref) {
        const id = model.add("step", ...world(e.clientX, e.clientY));
        if (id) {
          model.link(drag.from, id);
          changed();
          editText();
        }
      }
    }
  };

  const onDouble = (e: React.MouseEvent) => {
    if ((e.target as Element).closest(".sch-input")) return;
    const ref = (e.target as Element).closest<SVGElement>("[data-ref]")?.dataset.ref;
    if (ref) editText();
    else if (!(e.target as Element).closest("[data-port],[data-grip]")) add("step", world(e.clientX, e.clientY));
  };

  // -- клавиши
  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.target !== board.current) return;
    const code = e.code;
    let used = true;
    const arrows: Record<string, [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
    const step = arrows[e.key];
    if (e.ctrlKey || e.metaKey) {
      if (code === "KeyZ") undo(!e.shiftKey);
      else if (code === "KeyY") undo(false);
      else if (code === "KeyA") {
        model.pickAll();
        redraw();
      } else if (code === "KeyD") {
        if (model.duplicate()) changed();
      } else if ((code === "KeyC" || code === "KeyX") && model.sel.size) {
        clip = model.copy();
        if (code === "KeyX") remove();
      } else if (code === "KeyV" && clip) {
        if (model.paste(clip)) changed();
      } else used = false;
    } else if (e.altKey) used = false;
    else if (e.key === "Tab") {
      used = model.cycle(e.shiftKey ? -1 : 1);
      redraw();
      show();
    } else if (step && model.sel.size) {
      const by = e.shiftKey ? 1 : 10;
      model.nudge(step[0] * by, step[1] * by);
      changed();
      show();
    } else if (step) pan(-60 * step[0], -60 * step[1]);
    else if (e.key === "Enter" || e.key === "F2") {
      if (linkFrom) finishLink([...model.sel][0] ?? null);
      else editText();
    } else if (e.key === "Delete" || e.key === "Backspace") {
      if (model.sel.size || model.edge) remove();
    } else if (e.key === "Escape") {
      if (linkFrom) finishLink(null);
      else if (model.sel.size || model.edge) {
        model.pick(null);
        redraw();
      } else if (onClose) onClose();
      else used = false;
    } else if (code === "KeyN") grow();
    else if (code === "KeyC") startLink();
    else if (e.key === "+" || e.key === "=") zoom(1.25);
    else if (e.key === "-") zoom(1 / 1.25);
    else if (e.key === "0") fit();
    else if (/^[1-9]$/.test(e.key)) add(SHAPES[Number(e.key) - 1]);
    else used = false;
    if (used) {
      e.preventDefault();
      e.stopPropagation();
    }
  };

  // -- меню
  const act = (fn: () => void) => () => {
    fn();
    changed();
  };
  const addItems = (at?: [number, number]): MenuItem[] =>
    SHAPES.map((s, i) => ({ label: `${i + 1} · ${names[s]}`, id: `sch-add-${s}`, run: () => add(s, at) }));
  const linkItems = (): MenuItem[] => {
    const e = model.getEdge(model.edge);
    if (!e) return [{ label: t("Провести от выделенной фигуры (C)"), off: model.sel.size !== 1, run: startLink }];
    const sides: [Side | undefined, string][] = [[undefined, t("сама")], ["t", t("сверху")], ["r", t("справа")], ["b", t("снизу")], ["l", t("слева")]];
    return [
      { label: t("Надпись"), run: editText },
      { label: t("Развернуть"), run: act(() => model.reverse()) },
      { label: e.dash ? t("Сплошная") : t("Пунктир"), run: act(() => model.editEdge({ dash: e.dash ? undefined : true })) },
      { label: t("Стрелка в конце"), on: !e.arrow, run: act(() => model.editEdge({ arrow: undefined })) },
      { label: t("Стрелки с двух сторон"), on: e.arrow === "both", run: act(() => model.editEdge({ arrow: "both" })) },
      { label: t("Без стрелок"), on: e.arrow === "none", run: act(() => model.editEdge({ arrow: "none" })) },
      { label: t("Откуда выходит"), head: true },
      ...sides.map(([s, label]) => ({ label, on: e.fs === s, run: act(() => model.editEdge({ fs: s })) })),
      { label: t("Куда входит"), head: true },
      ...sides.map(([s, label]) => ({ label, on: e.ts === s, run: act(() => model.editEdge({ ts: s })) })),
      { line: true, label: "" },
      { label: t("Удалить"), run: remove },
    ];
  };
  const alignItems = (): MenuItem[] => {
    if (model.sel.size < 2) return [{ label: t("Выделите две фигуры или больше: рамкой мышью или щелчком с Shift"), off: true }];
    const hows: [AlignHow, string][] = [["left", t("По левому краю")], ["center", t("По центру, друг под другом")], ["right", t("По правому краю")],
      ["top", t("По верху")], ["middle", t("По середине, в один ряд")], ["bottom", t("По низу")]];
    return [
      ...hows.map(([h, label]) => ({ label, id: `sch-align-${h}`, run: act(() => model.align(h)) })),
      { line: true, label: "" },
      { label: t("Равные промежутки в ряду"), off: model.sel.size < 3, run: act(() => model.spread("x")) },
      { label: t("Равные промежутки в столбце"), off: model.sel.size < 3, run: act(() => model.spread("y")) },
    ];
  };
  const contextItems = (): MenuItem[] => {
    if (model.edge) return linkItems();
    if (!model.sel.size) return addItems(menu ? world(menu.x, menu.y) : undefined);
    return [
      { label: t("Надпись"), run: editText },
      { label: t("Следующий шаг (N)"), run: grow },
      { label: t("Копия (Ctrl+D)"), run: act(() => model.duplicate()) },
      { label: t("Удалить"), run: remove },
      { label: t("Сменить фигуру"), head: true },
      ...SHAPES.map((s) => ({ label: names[s], run: act(() => model.setShape(s)) })),
    ];
  };

  const [one, ...others] = model.selected();
  const single = one && !others.length ? one : null;
  const edge = model.getEdge(model.edge);
  const spoken = edge
    ? `${t("Стрелка")}: ${byId.get(edge.from)?.text || "…"} → ${byId.get(edge.to)?.text || "…"}`
    : single ? `${names[single.shape]}: ${single.text}` : "";
  const colors = useMemo(colorNames, []);
  const drawNode = (n: FlowNode) => <Part key={n.id} id={n.id} items={drawnNode(n)} />;

  return (
    <div className="sch" data-testid="sch-flow">
      <div className="docs-toolbar sch-bar">
        {onClose ? (
          <button type="button" className="btn" data-testid="sch-back" onClick={() => { commit(); onClose(); }}>{t("◀ К ТЕКСТУ")}</button>
        ) : null}
        <MenuButton id="sch-add" className="btn" label={t("+ ФИГУРА ▾")} items={() => addItems()} />
        <MenuButton id="sch-link" label={t("СТРЕЛКА ▾")} items={linkItems} />
        <button type="button" className="btn ghost" data-testid="sch-text" disabled={!single && !edge} onClick={editText}>{t("НАДПИСЬ")}</button>
        <MenuButton id="sch-color" label={t("ЦВЕТ ▾")} disabled={!model.sel.size}
          items={() => COLORS.map((c) => ({ label: <><i className="sch-dot" style={{ background: colorOf("s:" + c) }} />{colors[c]}</>, run: act(() => model.setColor(c)) }))} />
        <MenuButton id="sch-align" label={t("РОВНЯТЬ ▾")} items={alignItems} />
        <button type="button" className="btn ghost" onClick={() => zoom(1 / 1.25)} title={t("Мельче")} aria-label={t("Мельче")}>−</button>
        <button type="button" className="btn ghost" onClick={() => zoom(1.25)} title={t("Крупнее")} aria-label={t("Крупнее")}>+</button>
        <button type="button" className="btn ghost" data-testid="sch-fit" onClick={fit}>{t("ВПИСАТЬ")}</button>
        <button type="button" className="btn ghost" data-testid="sch-undo" onClick={() => undo(true)} title={t("Отменить")} aria-label={t("Отменить")}>↶</button>
        <button type="button" className="btn ghost" data-testid="sch-redo" onClick={() => undo(false)} title={t("Повторить")} aria-label={t("Повторить")}>↷</button>
        <button type="button" className="btn ghost" data-testid="sch-delete" disabled={!model.sel.size && !edge} onClick={remove}>{t("УДАЛИТЬ")}</button>
        <MenuButton id="sch-export" label={t("КАРТИНКОЙ ▾")} items={() => [{ label: "PNG", run: () => onExport("png") }, { label: "SVG", run: () => onExport("svg") }]} />
      </div>
      <div ref={board} className={"sch-board" + (drag?.mode === "pan" ? " pan" : "")} tabIndex={0} role="application" aria-label={t("Блок-схема")} data-testid="sch-board"
        onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} onDoubleClick={onDouble} onKeyDown={onKey}
        onContextMenu={(e) => { e.preventDefault(); setMenu({ x: e.clientX, y: e.clientY }); }}>
        <svg width="100%" height="100%">
          <g transform={`translate(${view.ox} ${view.oy}) scale(${view.k})`}>
            {model.nodes.filter((n) => n.shape === "frame").map(drawNode)}
            {model.edges.map((e) => {
              const d = drawnEdge(e);
              return <Part key={e.id} id={e.id} items={d.items} pts={d.pts} on={e.id === model.edge} />;
            })}
            {model.nodes.filter((n) => n.shape !== "frame").map(drawNode)}
            {model.selected().map((n) => <rect key={n.id} className="sch-sel" x={n.x - 4} y={n.y - 4} width={n.w + 8} height={n.h + 8} />)}
            {linkFrom && byId.has(linkFrom) ? (
              <rect className="sch-sel from" x={byId.get(linkFrom)!.x - 8} y={byId.get(linkFrom)!.y - 8} width={byId.get(linkFrom)!.w + 16} height={byId.get(linkFrom)!.h + 16} />
            ) : null}
            {single && !drag ? (
              <>
                {single.shape !== "frame" ? SIDES.map((s) => {
                  const [x, y] = anchor(single, s);
                  return <circle key={s} className="sch-port" data-port={s} cx={x} cy={y} r={7 / Math.max(0.5, view.k)} />;
                }) : null}
                <rect className="sch-grip" data-grip="" x={single.x + single.w} y={single.y + single.h} width={10 / Math.max(0.5, view.k)} height={10 / Math.max(0.5, view.k)} />
              </>
            ) : null}
            {drag?.mode === "link" ? <line className="sch-rubber" x1={anchor(byId.get(drag.from)!, drag.side)[0]} y1={anchor(byId.get(drag.from)!, drag.side)[1]} x2={drag.x} y2={drag.y} /> : null}
            {drag?.mode === "box" ? <rect className="sch-box" x={Math.min(drag.x, drag.x2)} y={Math.min(drag.y, drag.y2)} width={Math.abs(drag.x2 - drag.x)} height={Math.abs(drag.y2 - drag.y)} /> : null}
          </g>
        </svg>
        {!model.nodes.length ? <div className="sch-empty">{t("Пока пусто.\nДвойной щелчок — первая фигура, или кнопка «+ ФИГУРА».")}</div> : null}
        {editing ? (
          <textarea key={editing.id} ref={input} className="sch-input" data-testid="sch-input" defaultValue={editing.text} aria-label={t("НАДПИСЬ")}
            style={{ left: editing.x, top: editing.y, width: editing.w, height: editing.h, fontSize: Math.max(11, 14 * view.k) }}
            onBlur={() => commit()}
            onKeyDown={(e) => {
              e.stopPropagation();
              if (e.key === "Escape" || e.key === "Tab" || (e.key === "Enter" && !e.shiftKey)) {
                e.preventDefault();
                commit(e.key !== "Escape");
                board.current?.focus();
              }
            }} />
        ) : null}
      </div>
      {menu ? <MenuList items={contextItems()} at={menu} onClose={(back) => { setMenu(null); if (back) board.current?.focus(); }} /> : null}
      <div className="sch-hint" aria-live="polite">
        {note || t("Двойной щелчок — новая фигура или надпись · точки у фигуры — потянуть стрелку · колесо с Ctrl — масштаб · Tab — следующая · 1–9 — фигура · N — следующий шаг · C — стрелка · Enter — надпись · стрелки — сдвиг")}
        <span className="sch-spoken">{spoken}</span>
      </div>
    </div>
  );
}
