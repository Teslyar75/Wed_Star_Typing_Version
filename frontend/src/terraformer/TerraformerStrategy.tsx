/** Тренажёр «Терраформер · стратегия планеты»: экран поверх model.ts и scene.ts.
 *  Такт — 250 мс, как на десктопе; кадр рисуется, только когда что-то изменилось. */
import { useCallback, useEffect, useRef, useState, type PointerEvent as RPointer, type ReactNode } from "react";
import { calmBackground } from "../fx/pacer";
import useFullscreenControl from "../lounge/useFullscreenControl";
import { platformCells, progressPct, unitName, type Mode, type TrainerModel, type Unit } from "./model";
import { drawMinimap, RES_COLOR, Scene, ZOOM_STEP } from "./scene";
import { loadTerra, SiteStore } from "./store";
import {
  HOLD_CAP, LEVELS, LEVEL_TITLE, MISSIONS, PLATFORMS, PLATFORM_HEIGHT, RESOURCES, RESOURCE_NAME, RESOURCE_USE, STRUCTURES, TIER_DESC, VARIANT_DESC,
  YIELD, YIELD_MULT, key, levelForHeight, mapSize, openVariants, structureOpen, type Cell, type Resource,
} from "./strategy";
import { N_, tt, useTerraTexts } from "./terraI18n";
import "./terraformer.css";

type Props = { onBackToBay: () => void; backLabel?: string; embedded?: boolean };
type Overlay = "help" | "finds" | "plan" | "gallery" | "missions" | "structures" | "restart" | null;
const TICK = 250;
const EDGE = 28;
const FRAME = 32; // не чаще 30 кадров в секунду; медленной машине — реже

const HELP: [string, string][] = [
  ["WASD", N_("Ехать главным терраформером по клетке")],
  ["← ↑ ↓ →", N_("Двигать выделенный отряд")],
  ["␣", N_("Копать клетку под терраформером. Отсек вмещает 5 грунта")],
  ["E", N_("Уложить блок из полного отсека в фундамент или платформу")],
  ["🖱 L", N_("Клик выделяет терраформера, рамка — отряд")],
  ["🖱 R", N_("Приказ идти в точку. На телефоне — касание земли")],
  ["Ctrl + 🖱", N_("Масштаб вокруг курсора. Средняя кнопка таскает карту")],
  ["Q · B · G", N_("Находки, план платформы, галерея платформ")],
  ["T · N", N_("Задания и стройка зданий")],
  ["Tab · X · M", N_("Приоритет платформы, весь отряд, режим работы")],
  ["0 · I · + −", N_("К отряду, вид сверху, масштаб")],
  ["F4", N_("Vim-ход: h/j/k/l, w/b, gg/G, 0/$, число — повтор")],
  ["P · Esc", N_("Пауза")],
];
const RULES = [
  N_("Следующий уровень открывается, когда предыдущий пройден больше чем на 80 % — словами курса или заданиями."),
  N_("Чем выше уровень машины, тем больше слоёв она снимает и тем выше строит."),
  N_("Готовая платформа даёт ресурс каждый такт. Здания приносят кредиты, если до соседа или базы не дальше 6 клеток."),
  N_("Червь бьёт технику на открытом песке. На фундаменте, платформах и камне безопасно — там машина чинится."),
  N_("Режим АВТО: терраформер сам копает, ищет и строит."),
  N_("Площадка сохраняется сама. «ЗАНОВО» кладёт её в архив и начинает новую планету."),
];
const MODES: [Mode, string][] = [["manual", N_("РУЧНОЙ")], ["semi-autonomous", N_("ПОЛУ-АВТО")], ["autonomous", N_("АВТОНОМНЫЙ")]];
const ARROWS: Record<string, Cell> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
const WASD: Record<string, Cell> = { KeyA: [-1, 0], KeyD: [1, 0], KeyW: [0, -1], KeyS: [0, 1] };
const VIM: Record<string, Cell> = { KeyH: [-1, 0], KeyJ: [0, 1], KeyK: [0, -1], KeyL: [1, 0], KeyW: [5, 0], KeyB: [-5, 0] };

/** Всё, что показано в панели: изменилась строка — перерисовать панель. */
const hudKey = (m: TrainerModel) =>
  [m.credits, m.terrainRev, m.done.size, m.alerts.length, m.foundation[0], m.level, m.priority?.built.size, ...m.selected,
    ...m.units.map((u) => `${u.uid}${u.hp}${u.mode}${Object.values(u.holds).join()}`)].join("|");

export function TerraformerStrategy({ onBackToBay, backLabel, embedded }: Props) {
  const texts = useTerraTexts();
  const [store, setStore] = useState<SiteStore | null>(null);
  const [note, setNote] = useState("");
  const load = useCallback((fresh: boolean) => { void loadTerra(fresh).then((st) => setStore(new SiteStore(st))); }, []);
  useEffect(() => load(false), [load]);
  if (!texts || !store) return <div className="card tf-loading">{tt("Загрузка…")}</div>;
  return (
    <Game key={store.rev + ":" + note} store={store} note={note} onBack={onBackToBay} backLabel={backLabel} embedded={embedded}
      onConflict={() => { setNote(tt("Площадку изменили в другой вкладке — открыта последняя версия")); load(true); }} />
  );
}

function Game({ store, note, onBack, backLabel, embedded, onConflict }: {
  store: SiteStore; note: string; onBack: () => void; backLabel?: string; embedded?: boolean; onConflict: () => void;
}) {
  const [model, setModel] = useState(() => store.open());
  const [, repaint] = useState(0);
  const [overlay, setOverlay] = useState<Overlay>(null);
  const [paused, setPaused] = useState(false);
  const [msg, setMsg] = useState(note || tt("Копайте грунт пробелом — F1 подскажет остальное"));
  const [vim, setVim] = useState(false);
  const [pick, setPick] = useState(0);
  const canvas = useRef<HTMLCanvasElement>(null);
  const mini = useRef<HTMLCanvasElement>(null);
  const scene = useRef<Scene | null>(null);
  const wake = useRef<() => void>(() => undefined);
  const edge = useRef<Cell>([0, 0]);
  const tail = useRef(true);
  const vimBuf = useRef({ n: "", g: false });
  const full = useFullscreenControl();
  const refresh = useCallback(() => { repaint((n) => n + 1); wake.current(); }, []);
  const save = useCallback((now: boolean, leaving = false) => { void store.save(model, now, leaving).then((r) => { if (r === "conflict" && !leaving) onConflict(); }); }, [store, model, onConflict]);
  const saveRef = useRef(save);
  useEffect(() => { saveRef.current = save; }, [save]);

  const follow = useCallback(() => {
    const sc = scene.current, u = model.active;
    if (!sc) return;
    const [px, py] = sc.point(u.x + 0.5, u.y + 0.5);
    if (px < 90 || py < 90 || px > sc.w - 90 || py > sc.h - 90) sc.home();
  }, [model]);
  const followRef = useRef(follow);
  useEffect(() => { followRef.current = follow; }, [follow]);
  useEffect(() => calmBackground(), []);

  // ── сцена: размер, такт, кадры ────────────────────────────────────────────
  const live = !paused && (overlay === null || overlay === "finds" || overlay === "plan" || overlay === "structures");
  const liveRef = useRef(live);
  useEffect(() => { liveRef.current = live; }, [live]);
  useEffect(() => {
    const cv = canvas.current;
    if (!cv?.getContext("2d")) return;
    let raf = 0, dirty = true, last = 0, gap = FRAME, run = false, moved = 0, hud = "", miniAt = "";
    const from = new Map<string, Cell>();
    const sc = new Scene(cv, model, () => wake.current());
    scene.current = sc;
    const frame = (now: number) => {
      raf = 0;
      if (now - last < gap - 4) { raf = requestAnimationFrame(frame); return; }
      const [ex, ey] = edge.current;
      if (ex || ey) { tail.current = false; sc.pan(-ex * 12, -ey * 12); dirty = true; }
      const k = Math.min(1, (now - moved) / TICK);
      if (dirty || moved) {
        dirty = false;
        if (k >= 1) moved = 0;
        sc.draw(moved ? k : 1, from);
        // кадр опоздал — видеокарта не успевает: рисуем реже, до 10 в секунду
        if (run) gap = now - last > gap + 24 ? Math.min(100, gap * 1.25) : Math.max(FRAME, gap * 0.97);
      }
      last = now;
      run = moved > 0;
      if (moved || ex || ey) raf = requestAnimationFrame(frame);
    };
    const ask = () => { dirty = true; if (!raf && !document.hidden) raf = requestAnimationFrame(frame); };
    wake.current = ask;
    const size = () => { const r = cv.parentElement!.getBoundingClientRect(); if (r.width && r.height) { sc.resize(Math.floor(r.width), Math.floor(r.height)); ask(); } };
    const ro = new ResizeObserver(size);
    ro.observe(cv.parentElement!);
    size();
    const timer = window.setInterval(() => {
      if (document.hidden || !liveRef.current) return;
      const was = `${model.terrainRev}|${model.worm.x},${model.worm.y}|${model.spiceCells.size}|${model.w}`;
      from.clear();
      for (const u of model.units) from.set(u.uid, [u.x, u.y]);
      const width = model.w, sx = model.shift[0], sy = model.shift[1];
      const ev = model.tick();
      if (model.w !== width || sx !== model.shift[0] || sy !== model.shift[1]) { from.clear(); sc.cam.cx += sx - model.shift[0]; sc.cam.cy += sy - model.shift[1]; sc.hover = null; }
      if (tail.current) followRef.current();
      if (model.units.some((u) => { const p = from.get(u.uid); return p && (p[0] !== u.x || p[1] !== u.y); })) { moved = performance.now(); ask(); }
      else if (was !== `${model.terrainRev}|${model.worm.x},${model.worm.y}|${model.spiceCells.size}|${model.w}`) ask();
      if (ev.missions[0]) setMsg(tt("Задание выполнено: {0}", tt(ev.missions[0].title)));
      else if (ev.units[0]) setMsg(tt("Новый терраформер: {0}", unitName(ev.units[0])));
      else if (ev.attacked) setMsg(tt("Червь атакует технику на песке!"));
      else if (ev.spice) setMsg(tt("Специя! Червь оставил ценный ресурс"));
      const h = hudKey(model);
      if (h !== hud) { hud = h; repaint((n) => n + 1); }
      const mk = `${model.terrainRev}|${model.explored.size}|${model.units.map((u) => key(u.x, u.y)).join()}`;
      if (mini.current && mk !== miniAt) { miniAt = mk; drawMinimap(mini.current, model); }
    }, TICK);
    if (mini.current) drawMinimap(mini.current, model);
    const saver = window.setInterval(() => saveRef.current(false), 10_000);
    const leave = () => { if (document.hidden) saveRef.current(true, true); else ask(); };
    document.addEventListener("visibilitychange", leave);
    return () => {
      cancelAnimationFrame(raf);
      window.clearInterval(timer);
      window.clearInterval(saver);
      document.removeEventListener("visibilitychange", leave);
      ro.disconnect();
      wake.current = () => undefined;
      scene.current = null;
      saveRef.current(true);
    };
  }, [model]);

  // ── действия ──────────────────────────────────────────────────────────────
  const act = useCallback((name: string) => {
    const u = model.active;
    const open = (o: Overlay) => { setPick(0); setOverlay((cur) => (cur === o ? null : o)); };
    switch (name) {
      case "dig": {
        const r = model.digAt(u.x, u.y);
        const f = model.lastFind;
        setMsg(f ? (f.res === "water" ? tt("Отлично, нашёл источник воды!") : tt("Нашёл ресурс: {0}", tt(RESOURCE_NAME[f.res]!)))
          : r === "ok" ? tt("Грунт {0}/{1}", u.holds.soil!, HOLD_CAP) : r === "site" ? tt("Здесь стройплощадка") : r === "spring" ? tt("Здесь источник воды — копать нельзя")
            : r === "too_deep" ? tt("Глубже пока не копаем — переезжайте на соседнюю клетку") : tt("Отсек грунта полон — нажми E"));
        break;
      }
      case "place": setMsg(model.placeBlock(u.x, u.y).msg); break;
      case "form": setMsg(model.formStage() ? tt("Фундамент готов — стены открыты!") : tt("Все блоки уже уложены")); break;
      case "all": model.select(model.units); setMsg(tt("Выделен весь отряд: {0}", model.units.length)); break;
      case "priority": { const p = model.cyclePriority(); if (p) setMsg(tt("Приоритет: {0} ({1},{2})", tt(RESOURCE_NAME[p.resource]!), ...p.center)); break; }
      case "mode": { const i = MODES.findIndex(([m]) => m === u.mode); const [m, t] = MODES[(i + 1) % 3]!; model.setMode(model.chosen, m); setMsg(tt("Режим: {0}", tt(t))); break; }
      case "home": tail.current = true; scene.current?.home(); break;
      case "in": scene.current?.zoomAt(ZOOM_STEP); break;
      case "out": scene.current?.zoomAt(1 / ZOOM_STEP); break;
      case "iso": if (scene.current) scene.current.flat = !scene.current.flat; break;
      case "vim": setVim((v) => !v); setMsg(tt("Vim-ход: {0}", vim ? tt("ВЫКЛ") : tt("ВКЛ"))); break;
      case "pause": setPaused((p) => { if (!p) save(true); return !p; }); break;
      case "restart": setModel(store.restart()); setOverlay(null); setMsg(tt("Новая планета. Прежняя площадка в архиве")); break;
      default: open(name as Overlay);
    }
    refresh();
  }, [model, refresh, save, store, vim]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target instanceof HTMLElement ? e.target : null;
      if (e.ctrlKey || e.altKey || e.metaKey || el?.closest("input, textarea, select, [contenteditable=true]")) return;
      const c = e.code;
      const done = () => { e.preventDefault(); e.stopImmediatePropagation(); };
      if (overlay) {
        if (c === "Escape" || c === "F1" || { finds: "KeyQ", plan: "KeyB", gallery: "KeyG", missions: "KeyT", structures: "KeyN" }[overlay as string] === c) { done(); setOverlay(null); return; }
        if (overlay === "structures" && ARROWS[c]) { done(); setPick((p) => (p + (ARROWS[c]![0] + ARROWS[c]![1]) + STRUCTURES.length) % STRUCTURES.length); return; }
        if (overlay === "structures" && (c === "Space" || c === "Enter")) { done(); setMsg(model.build(STRUCTURES[pick]!.key).msg); refresh(); return; }
        if (overlay === "gallery" && ARROWS[c]) { done(); setPick((p) => (p + ARROWS[c]![0] * 3 + ARROWS[c]![1] + 15) % 15); return; }
        if (overlay === "restart" || overlay === "help") return;
      }
      if (paused && !["Escape", "KeyP"].includes(c)) return;
      // Пробел и Enter на кнопке панели — нажатие кнопки
      if ((c === "Space" || c === "Enter") && el?.closest("button") && el.closest(".tf-game")) { if (c === "Enter") return; el.blur(); }
      const go = (x: number, y: number) => { model.commandMove(Math.max(0, Math.min(model.w - 1, x)), Math.max(0, Math.min(model.h - 1, y)), [model.active]); follow(); refresh(); };
      if (vim) {
        const b = vimBuf.current, u = model.active, n = Number(b.n) || 1;
        const reset = () => { b.n = ""; b.g = false; };
        if (/^Digit[1-9]$/.test(c) && !e.shiftKey) { done(); b.n = (b.n + c.slice(5)).slice(0, 3); setMsg(tt("Vim: счёт {0}", b.n)); return; }
        if (c === "Digit0" && b.n) { done(); b.n += "0"; return; }
        if (c === "KeyG") { done(); if (e.shiftKey) { go(u.x, model.h - 1); reset(); } else if (b.g) { go(u.x, 0); reset(); } else b.g = true; return; }
        if (c === "Digit0" || (c === "Digit4" && e.shiftKey)) { done(); go(c === "Digit0" ? 0 : model.w - 1, u.y); reset(); return; }
        const v = VIM[c];
        if (v) { done(); go(u.x + v[0] * n, u.y + v[1] * n); reset(); return; }
        reset();
      }
      if (WASD[c]) { done(); if (model.move(...WASD[c]!)) { follow(); refresh(); } return; }
      if (ARROWS[c]) {
        done();
        const [dx, dy] = ARROWS[c]!;
        for (const u of model.chosen) { const [x, y] = u.path.length ? u.path[u.path.length - 1]! : [u.x, u.y]; model.commandMove(Math.max(0, Math.min(model.w - 1, x + dx)), Math.max(0, Math.min(model.h - 1, y + dy)), [u]); }
        follow();
        refresh();
        return;
      }
      const name = { Space: "dig", KeyE: "place", KeyQ: "finds", KeyB: "plan", KeyG: "gallery", KeyT: "missions", KeyN: "structures", KeyX: "all", KeyM: "mode", Tab: "priority",
        Digit0: "home", Numpad0: "home", Equal: "in", NumpadAdd: "in", Minus: "out", NumpadSubtract: "out", KeyI: "iso", KeyV: "iso", F4: "vim", F1: "help", KeyP: "pause", Escape: "pause" }[c];
      if (!name || (c === "Escape" && document.fullscreenElement) || (c === "Tab" && el?.closest("button"))) return;
      done();
      act(name);
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [act, follow, model, overlay, paused, pick, refresh, vim]);

  // ── мышь и касания ────────────────────────────────────────────────────────
  const drag = useRef<{ x: number; y: number; px: number; py: number; pan: boolean; box: boolean } | null>(null);
  const at = (e: { clientX: number; clientY: number }): Cell => { const r = canvas.current!.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
  const down = (e: RPointer) => {
    const [x, y] = at(e);
    (document.activeElement as HTMLElement | null)?.blur?.();
    canvas.current?.setPointerCapture?.(e.pointerId);
    drag.current = { x, y, px: x, py: y, pan: e.button === 1 || e.pointerType === "touch", box: e.button === 0 && e.pointerType !== "touch" };
    if (e.button === 1) e.preventDefault();
  };
  const unitUnder = (x: number, y: number): Unit | undefined => {
    const sc = scene.current!, none = new Map<string, Cell>();
    return [...model.units].sort((a, b) => b.x + b.y - a.x - a.y).find((u) => { const p = sc.unitPoint(u, 1, none); return Math.abs(x - p.px) < p.h * 0.4 && y < p.py + p.h * 0.12 && y > p.py - p.h * 0.9; });
  };
  const move = (e: RPointer) => {
    const sc = scene.current;
    if (!sc) return;
    const [x, y] = at(e), d = drag.current;
    if (d?.pan) { tail.current = false; sc.pan(x - d.px, y - d.py); d.px = x; d.py = y; edge.current = [0, 0]; }
    else if (d?.box) { sc.drag = Math.hypot(x - d.x, y - d.y) > 5 ? { x0: d.x, y0: d.y, x1: x, y1: y } : null; }
    else {
      const h = sc.pick(x, y), same = h?.[0] === sc.hover?.[0] && h?.[1] === sc.hover?.[1];
      edge.current = e.pointerType === "mouse" && live ? [x < EDGE ? -1 : x > sc.w - EDGE ? 1 : 0, y < EDGE ? -1 : y > sc.h - EDGE ? 1 : 0] : [0, 0];
      sc.hover = h;
      if (same && !edge.current[0] && !edge.current[1]) return;
    }
    wake.current();
  };
  const up = (e: RPointer) => {
    const sc = scene.current, d = drag.current;
    drag.current = null;
    if (!sc || !d) return;
    const [x, y] = at(e), click = Math.hypot(x - d.x, y - d.y) <= 5;
    const box = sc.drag;
    sc.drag = null;
    const order = () => {
      const c = sc.pick(x, y);
      if (!c) return;
      setMsg(model.commandMove(...c) ? tt("Приказ: идти в {0},{1}", ...c) : tt("Путь закрыт: {0},{1}", ...c));
    };
    if (e.button === 2) { if (click) order(); }
    else if (box) {
      const inBox = model.units.filter((u) => { const p = sc.unitPoint(u, 1, new Map()); const cy = p.py - p.h * 0.4; return p.px >= Math.min(box.x0, box.x1) && p.px <= Math.max(box.x0, box.x1) && cy >= Math.min(box.y0, box.y1) && cy <= Math.max(box.y0, box.y1); });
      model.select(inBox);
      setMsg(tt("Выделено терраформеров: {0}", inBox.length));
    } else if (click && e.button !== 1) {
      const u = unitUnder(x, y);
      if (u) { model.select([u]); setMsg(unitName(u)); }
      else if (e.pointerType === "touch") order();
      else model.select([]);
    }
    refresh();
  };
  useEffect(() => {
    const cv = canvas.current;
    if (!cv) return;
    const wheel = (e: WheelEvent) => { e.preventDefault(); const r = cv.getBoundingClientRect(); scene.current?.zoomAt(e.deltaY < 0 ? ZOOM_STEP : 1 / ZOOM_STEP, e.clientX - r.left, e.clientY - r.top); refresh(); };
    cv.addEventListener("wheel", wheel, { passive: false });
    return () => cv.removeEventListener("wheel", wheel);
  }, [refresh]);

  // ── экран ─────────────────────────────────────────────────────────────────
  const u = model.active, st = model.standing, [fn, fall] = model.foundation, adv = model.advice(), goal = model.priority;
  const missionsLeft = MISSIONS.filter((q) => q.level === model.level && !model.done.has(q.id)).length;
  const zoom = scene.current?.cam.zoom ?? 1;
  const btn = (name: string, icon: string, label: string, k: string, hot = false) => (
    <button type="button" className={`tf-act ${overlay === name ? "on" : ""} ${hot ? "hot" : ""}`} data-act={name} onClick={() => act(name)} title={`${label} (${k})`}>
      <span aria-hidden>{icon}</span><b>{label}</b><kbd>{k}</kbd>
    </button>
  );
  return (
    <div ref={full.ref} className={`tf-game ${embedded ? "embedded" : ""}`} data-nav-lock data-own-rmb>
      <header className="tf-bar">
        <button type="button" className="btn" onClick={onBack}>{backLabel || `← ${tt("Отсек")}`}</button>
        <strong className="tf-level">{tt(LEVEL_TITLE[model.level])}</strong>
        <div className="tf-steps" title={tt("{0}% к уровню {1}", st.current.pct, st.nextLevel)}>
          {st.levels.map((l) => <i key={l.level} className={l.unlocked ? (l.level === model.level ? "now" : "open") : ""}><s style={{ width: `${l.unlocked ? l.pct : 0}%` }} /><em>{l.level}</em></i>)}
        </div>
        <span className="tf-credits" title={tt("Доход {0} за такт", model.income)}>◈ {model.credits}</span>
        <span className="tf-bar-gap" />
        <button type="button" className="btn" onClick={() => act("pause")}>{paused ? "▶" : "⏸"} {tt("Пауза")}</button>
        <button type="button" className="btn" onClick={() => setOverlay("restart")}>{tt("Заново")}</button>
        <button type="button" className="btn" onClick={() => void full.toggle()} aria-label={tt("На весь экран")} title={tt("На весь экран")}>⛶</button>
        <button type="button" className="btn" data-testid="terraformer-help" onClick={() => act("help")} aria-label={tt("Справка")}>?</button>
      </header>

      <div className="tf-field">
        <div className="tf-view">
          <canvas ref={canvas} className="tf-canvas" data-testid="terraformer-canvas" onPointerDown={down} onPointerMove={move} onPointerUp={up}
            onPointerCancel={() => { drag.current = null; }} onPointerLeave={() => { edge.current = [0, 0]; if (scene.current) scene.current.hover = null; wake.current(); }}
            onContextMenu={(e) => e.preventDefault()} />
          <div className="tf-msg" role="status">{msg}</div>
          <div className="tf-zoom">
            <button type="button" onClick={() => act("in")} aria-label="+">+</button>
            <span>{Math.round(zoom * 100)}%</span>
            <button type="button" onClick={() => act("out")} aria-label="−">−</button>
            <button type="button" onClick={() => act("home")} title={tt("К отряду (0)")}>⌖</button>
            <button type="button" onClick={() => act("iso")} title={scene.current?.flat ? tt("ИЗОМЕТРИЯ") : tt("ПЛОСКИЙ ВИД")}>◇</button>
          </div>
          {paused && !overlay && <button type="button" className="tf-paused" onClick={() => act("pause")}>▶ {tt("ПАУЗА")}</button>}
          {overlay && <Panel overlay={overlay} model={model} pick={pick} setPick={setPick} onClose={() => setOverlay(null)} act={act}
            onBuild={(i) => { setMsg(model.build(STRUCTURES[i]!.key).msg); refresh(); }} onChange={refresh} />}
        </div>

        <aside className="tf-side">
          <div className="tf-advice"><p><b>{tt("НУЖНО")}</b> {adv.need}</p><p className="can"><b>{tt("МОЖНО")}</b> {adv.can}</p></div>
          <div className="tf-soil" title={tt("Грунт {0}/{1}", u.holds.soil!, HOLD_CAP)}>
            <span>{tt("Грунт")}</span>{Array.from({ length: HOLD_CAP }, (_, i) => <i key={i} className={i < u.holds.soil! ? "on" : ""} />)}
          </div>
          <div className="tf-res">
            {RESOURCES.map((r) => <span key={r} title={tt(RESOURCE_NAME[r]!)}><i style={{ background: RES_COLOR[r] }} />{model.total(r)}</span>)}
            <span title={tt("Специя")}><i style={{ background: "#FFB000" }} />{model.total("spice")}</span>
          </div>
          <div className="tf-line">{tt("Фундамент {0}/{1}", fn, fall)}{goal && <button type="button" onClick={() => act("plan")} style={{ color: RES_COLOR[goal.resource] }}>{tt(RESOURCE_NAME[goal.resource]!)} {progressPct(goal)}%</button>}</div>
          <div className="tf-squad">
            {model.units.map((x) => (
              <button type="button" key={x.uid} className={model.selected.has(x.uid) ? "on" : ""} onClick={(e) => {
                model.select(e.shiftKey ? [...model.units.filter((o) => model.selected.has(o.uid)), x] : [x]);
                tail.current = true;
                scene.current?.home();
                refresh();
              }} title={unitName(x)}>
                <img src={`${import.meta.env.BASE_URL}terraformer/${x.level.toLowerCase().replace(".", "_")}_map.webp`} alt="" loading="lazy" />
                <span>{unitName(x)}</span><s style={{ width: `${x.hp}%` }} />
              </button>
            ))}
          </div>
          <div className="tf-modes" role="group" aria-label={tt("РЕЖИМ:")}>
            {MODES.map(([m, label]) => <button type="button" key={m} className={u.mode === m ? "on" : ""} onClick={() => { model.setMode(model.chosen, m); setMsg(tt("Режим: {0}", tt(label))); refresh(); }}>{tt(label)}</button>)}
          </div>
          {!model.wallsOpen && <button type="button" className="btn tf-form" onClick={() => act("form")}>{tt("СФОРМИРОВАТЬ")}</button>}
          <canvas ref={mini} className="tf-mini" onClick={(e) => {
            const r = e.currentTarget.getBoundingClientRect();
            tail.current = false;
            scene.current?.moveTo(((e.clientX - r.left) / r.width) * model.w, ((e.clientY - r.top) / r.height) * model.h);
            wake.current();
          }} />
        </aside>
      </div>

      <footer className="tf-acts">
        {btn("dig", "⛏", tt("Копать"), "␣", u.holds.soil! < HOLD_CAP)}
        {btn("place", "▣", tt("Блок"), "E", u.holds.soil! >= HOLD_CAP)}
        {btn("finds", "💎", tt("Находки"), "Q")}
        {btn("plan", "▦", tt("План"), "B")}
        {btn("gallery", "◫", tt("Галерея"), "G")}
        {btn("missions", "✓", `${tt("Задания")} ${missionsLeft || ""}`, "T")}
        {btn("structures", "🏠", tt("Стройка"), "N")}
      </footer>
    </div>
  );
}

/** Схема платформы: ● — ресурс, квадраты — блоки. */
function Plan({ res, variant, built }: { res: Resource; variant: number; built?: (dx: number, dy: number) => boolean }) {
  const cells = PLATFORMS[res][variant]!;
  return (
    <svg className="tf-plan" viewBox="-3.6 -2.6 7.2 5.2" aria-hidden>
      {cells.map(([x, y]) => <rect key={`${x},${y}`} x={x - 0.45} y={y - 0.45} width=".9" height=".9" fill={!built || built(x, y) ? RES_COLOR[res] : "none"} stroke={RES_COLOR[res]} strokeWidth=".07" />)}
      <circle r=".28" fill="#fff" stroke={RES_COLOR[res]} strokeWidth=".14" />
    </svg>
  );
}

function Panel({ overlay, model, pick, setPick, onClose, onBuild, onChange, act }: {
  overlay: Exclude<Overlay, null>; model: TrainerModel; pick: number; setPick: (n: number) => void; onClose: () => void; onBuild: (i: number) => void; onChange: () => void; act: (n: string) => void;
}) {
  const idx = model.standing.current.index;
  let title = "", body: ReactNode = null;
  if (overlay === "help") {
    title = tt("ИНСТРУКЦИЯ · ТРЕНАЖЁР ТЕРРАФОРМЕРА");
    body = <><dl className="tf-keys">{HELP.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{tt(v)}</dd></div>)}</dl><ul>{RULES.map((r) => <li key={r}>{tt(r)}</li>)}</ul></>;
  } else if (overlay === "restart") {
    title = tt("Начать новую планету?");
    body = <><p>{tt("Текущая площадка уйдёт в архив.")}</p><div className="tf-row"><button type="button" className="btn primary" onClick={() => act("restart")}>{tt("Заново")}</button><button type="button" className="btn" onClick={onClose}>{tt("Отмена")}</button></div></>;
  } else if (overlay === "finds") {
    title = tt("ОТСЕК «НАХОДКИ»");
    body = <div className="tf-cards">{RESOURCES.map((r) => (
      <article key={r} className={model.counts[r] ? "" : "off"}><h4 style={{ color: RES_COLOR[r] }}>{tt(RESOURCE_NAME[r]!)}</h4>
        {model.counts[r] ? <><p>{tt(RESOURCE_USE[r][0])}</p><p className="muted">{tt("Пригодится на этапе: {0}", tt(RESOURCE_USE[r][1]))}</p><b>{tt("Находки {0}", model.counts[r])} · {tt("Добыто: {0}", model.total(r))}</b></> : <p>{tt("Ещё не найдено")}</p>}
      </article>))}</div>;
  } else if (overlay === "plan") {
    title = tt("План платформы");
    const open = model.platforms.filter((p) => !p.complete), goal = model.priority;
    body = open.length ? <div className="tf-cards">{open.slice(0, 12).map((p) => (
      <article key={p.center.join()} className={p === goal ? "on" : ""}><h4 style={{ color: RES_COLOR[p.resource] }}>{tt(RESOURCE_NAME[p.resource]!)} · {progressPct(p)}%</h4>
        <Plan res={p.resource} variant={p.variant} built={(x, y) => p.built.has(key(p.center[0] + x, p.center[1] + y))} />
        <p className="muted">{tt("Высота {0} · нужен {1}", p.height, levelForHeight(p.height))} · {p.center.join(",")}</p>
        <button type="button" className="btn" disabled={p === goal} onClick={() => { model.setPriority(p); onChange(); }}>{p === goal ? tt("Приоритет") : tt("Строить первой")}</button>
        <button type="button" className="btn" onClick={() => { const c = platformCells(p).find(([x, y]) => !p.built.has(key(x, y))) ?? p.center; model.commandMove(...c); onChange(); }}>{tt("Ехать туда")}</button>
      </article>))}</div> : <p>{tt("Чертежей пока нет. Копайте: находка сама начертит платформу.")}</p>;
  } else if (overlay === "gallery") {
    title = tt("ГАЛЕРЕЯ ПЛАТФОРМ · Уровень языка: {0}", model.level);
    const res = RESOURCES[Math.floor(pick / 3)]!, v = pick % 3, open = model.developer || v < openVariants(idx), h = PLATFORM_HEIGHT[res][v]!;
    body = <>
      <div className="tf-row">{RESOURCES.map((r, i) => <button type="button" key={r} className={`btn ${r === res ? "primary" : ""}`} onClick={() => setPick(i * 3)}>{tt(RESOURCE_NAME[r]!)}</button>)}</div>
      <div className="tf-cards">{[0, 1, 2].map((n) => <article key={n} className={n === v ? "on" : ""} onClick={() => setPick(pick - v + n)}><Plan res={res} variant={n} /><p className="muted">{tt("Вариант {0} из {1}", n + 1, 3)}</p></article>)}</div>
      <p>{tt(VARIANT_DESC[res][v]!)}</p>
      <p><b>{tt("Блоков: {0}", PLATFORMS[res][v]!.length)}</b> · {tt("Высота {0} · нужен {1}", h, levelForHeight(h))} · {tt("Добыча за такт: {0}", Math.floor(YIELD[res] * YIELD_MULT[res][v]!))}</p>
      <p className={open ? "ok" : "lock"}>{open ? tt("Доступно для строительства") : tt("🔒 Нужен уровень языка {0}", LEVELS[v]!)}</p>
      <ul className="tf-tiers">{LEVELS.map((l, i) => <li key={l} className={i <= idx || model.developer ? "ok" : ""}><b>{mapSize(l).join("×")}</b> {tt(TIER_DESC[i]!)}</li>)}</ul>
    </>;
  } else if (overlay === "missions") {
    title = tt("ЗАДАНИЯ {0}/{1}", model.done.size, MISSIONS.length);
    const stats = model.stats();
    body = <><ul className="tf-missions">{MISSIONS.filter((q) => model.done.has(q.id) || q.level === model.level).map((q) => {
      const ok = model.done.has(q.id), n = Math.min(q.target, stats[q.metric] ?? 0);
      return <li key={q.id} className={ok ? "ok" : ""}><b>{ok ? "✓" : "○"} {q.level} · {tt(q.title)}</b><span>{tt(q.hint)}</span><i>{ok ? `◈ ${q.reward}` : `${n}/${q.target}`}</i></li>;
    })}</ul>
    {model.alerts.length > 0 && <><h4>{tt("Сообщения")}</h4><ul className="tf-alerts">{[...model.alerts].slice(-8).reverse().map((a, i) => <li key={i} className={a.kind}><b>{a.title}</b> {a.body}</li>)}</ul></>}</>;
  } else {
    title = tt("СТРОЙКА · кредиты {0}", model.credits);
    body = <div className="tf-cards">{STRUCTURES.map((s, i) => {
      const open = structureOpen(s, model.active.level, model.developer), can = open && model.credits >= s.cost;
      return <article key={s.key} className={`${i === pick ? "on" : ""} ${open ? "" : "off"}`} onClick={() => setPick(i)}><h4>{tt(s.title)}</h4><p>{tt(s.hint)}</p>
        <p className="muted">◈ {s.cost} · {tt("Высота {0} · доход {1}/тик", s.height, s.income)}</p>
        <button type="button" className="btn" disabled={!can} onClick={() => onBuild(i)}>{open ? tt("Построить") : `🔒 ${s.level}`}</button></article>;
    })}</div>;
  }
  return (
    <section className="tf-panel" role="dialog" aria-label={title} data-testid={`terraformer-${overlay}`}>
      <header><h3>{title}</h3><button type="button" className="btn" onClick={onClose} aria-label={tt("Закрыть")}>✕</button></header>
      <div className="tf-panel-body">{body}</div>
    </section>
  );
}
