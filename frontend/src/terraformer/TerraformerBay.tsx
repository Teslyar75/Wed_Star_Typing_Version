/** Отсек «Терраформер»: ангар с одним роботом крупно. На экране всегда одна картинка
 *  (10–19 КБ); кадры поворота приезжают, только когда робота начали крутить. */
import { useEffect, useRef, useState, type PointerEvent as RPointer } from "react";
import { usePlace } from "../shell/place";
import { ROBOTS, robotLock, robotsOf, type RobotLine } from "./robots";
import { chooseRobot, loadTerra, localChoice, type TerraState } from "./store";
import { tt, useTerraTexts } from "./terraI18n";

const FRAMES = 16;
const BASE = `${import.meta.env.BASE_URL}terraformer/`;

export function TerraformerBay({ onLaunch }: { onLaunch: () => void }) {
  const texts = useTerraTexts();
  const [st, setSt] = useState<TerraState | null>(null);
  const [line, setLine] = useState<RobotLine>("cefr");
  usePlace("robots", ([id]) => setLine(id as RobotLine));
  const [at, setAt] = useState({ cefr: 0, freq: 0 });
  const [turn, setTurn] = useState(0);
  const [zoom, setZoom] = useState(1);
  const [sheet, setSheet] = useState("");
  const [, repaint] = useState(0);
  const drag = useRef<{ x: number; turn: number } | null>(null);
  const stage = useRef<HTMLDivElement>(null);

  useEffect(() => {
    void loadTerra(true).then((d) => {
      if (d.pilot === null) d.choice = localChoice();
      setAt({ cefr: Math.max(0, robotsOf("cefr").findIndex((r) => r.id === d.choice.cefr)), freq: Math.max(0, robotsOf("freq").findIndex((r) => r.id === d.choice.freq)) });
      setSt(d);
    });
  }, []);
  const list = robotsOf(line), robot = list[at[line]] ?? ROBOTS[0]!;
  const show = (i: number) => { setAt((a) => ({ ...a, [line]: (i + list.length) % list.length })); setTurn(0); setZoom(1); };
  const step = useRef<(d: number) => void>(() => undefined);
  useEffect(() => { step.current = (d) => show(at[line] + d); });
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.altKey || e.metaKey || (e.target instanceof HTMLElement && e.target.closest("input, textarea, select"))) return;
      if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
      e.preventDefault();
      e.stopImmediatePropagation();
      step.current(e.key === "ArrowLeft" ? -1 : 1);
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, []);
  useEffect(() => {
    const el = stage.current;
    if (!el) return;
    const wheel = (e: WheelEvent) => { if (!e.ctrlKey) return; e.preventDefault(); setZoom((z) => Math.max(0.6, Math.min(2.5, z * (e.deltaY < 0 ? 1.12 : 1 / 1.12)))); };
    el.addEventListener("wheel", wheel, { passive: false });
    return () => el.removeEventListener("wheel", wheel);
  }, [st, texts]);

  if (!texts || !st) return <div className="card tf-loading">{tt("Загрузка…")}</div>;
  const lock = robotLock(robot.id, st), chosen = st.choice[line] === robot.id;
  const needSheet = () => {
    if (sheet === robot.id) return;
    const im = new Image();
    im.onload = () => setSheet(robot.id);
    im.src = `${BASE}${robot.id}_turn.webp`;
  };
  const down = (e: RPointer) => { needSheet(); drag.current = { x: e.clientX, turn }; e.currentTarget.setPointerCapture?.(e.pointerId); };
  const move = (e: RPointer) => { const d = drag.current; if (d) setTurn((((d.turn + Math.round((e.clientX - d.x) / 24)) % FRAMES) + FRAMES) % FRAMES); };
  const spinning = turn !== 0 && sheet === robot.id;

  return (
    <div className="tf-bay">
      <div className="tf-tabs" role="tablist">
        {([["cefr", "CEFR"], ["freq", tt("ЧАСТОТНЫЙ КУРС")]] as [RobotLine, string][]).map(([l, label]) => (
          <button type="button" key={l} role="tab" aria-selected={line === l} className={`btn ${line === l ? "primary" : ""}`} onClick={() => { setLine(l); setTurn(0); setZoom(1); }}>{label}</button>
        ))}
        <span className="muted">{tt("{0} из {1}", at[line] + 1, list.length)}</span>
      </div>
      <div className="tf-frame inst-panel">
      <div ref={stage} className={`tf-hangar ${line} ${lock.open ? "" : "locked"}`} onPointerDown={down} onPointerMove={move} onPointerUp={() => { drag.current = null; }}
        onPointerCancel={() => { drag.current = null; }} onDoubleClick={() => { setTurn(0); setZoom(1); }}>
        <div className="tf-pad" aria-hidden />
        <div className="tf-robot" style={{ transform: `scale(${zoom})` }}>
          {spinning
            ? <div className="tf-spin" role="img" aria-label={robot.name} style={{ backgroundImage: `url(${BASE}${robot.id}_turn.webp)`, backgroundPosition: `${((turn % 4) / 3) * 100}% ${(Math.floor(turn / 4) / 3) * 100}%` }} />
            : <img key={robot.id} src={`${BASE}${robot.id}.webp`} alt={robot.name} width={480} height={480} decoding="async" draggable={false} />}
        </div>
        {!lock.open && <div className="tf-lock"><b>{tt("🔒 ЗАКРЫТ")}</b><span>{lock.hint}</span></div>}
      </div>
      <div className="tf-choose">
        <button type="button" className="btn" onClick={() => show(at[line] - 1)} aria-label={tt("Предыдущий")}>◀</button>
        <div className="tf-name"><strong>{robot.name}</strong> · {tt(robot.caption)}
          <small className={chosen ? "ok" : "muted"}>{chosen ? tt("Выбран: {0}", robot.name) : lock.hint || (st.developer ? tt("Капитан — открыты все уровни") : tt("Уровень открыт"))}</small></div>
        <button type="button" className="btn" onClick={() => show(at[line] + 1)} aria-label={tt("Следующий")}>▶</button>
        <button type="button" className="btn" disabled={!lock.open || chosen} onClick={() => { void chooseRobot(line, robot.id, st); repaint((n) => n + 1); }}>{chosen ? tt("ВЫБРАН") : tt("ВЫБРАТЬ")}</button>
        <button type="button" className="btn primary" data-testid="terraformer-launch" onClick={onLaunch}>{tt("Высадка на планету")} →</button>
      </div>
      </div>
      <div className="tf-thumbs">
        {list.map((r, i) => (
          <button type="button" key={r.id} className={`${i === at[line] ? "on" : ""} ${robotLock(r.id, st).open ? "" : "off"}`} onClick={() => show(i)} aria-label={r.name}>
            <img src={`${BASE}${r.id}_map.webp`} alt="" loading="lazy" decoding="async" /><span>{r.name}{st.choice[line] === r.id ? " ✓" : ""}</span>
          </button>
        ))}
      </div>
    </div>
  );
}
