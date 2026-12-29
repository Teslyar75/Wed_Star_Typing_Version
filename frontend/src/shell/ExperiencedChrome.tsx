/**
 * Оболочка «Опытный пилот» (десктоп — stamina/ui/experienced.py и timeline.py).
 *
 * Пустой вид: фотографии мира и две ленты чёрточек. Одно правило стрелок на всё приложение:
 *   ← →  сверху — разделы; ↓ — к содержимому раздела справа;
 *   ↑ ↓  справа — пункты, рядом виден список пункта; ↑ с первого или → возвращают наверх;
 *   ←    войти в список, и дальше влево — в список строки; → — выйти на уровень;
 *   Enter открывает выбранное на любом уровне, Esc — шаг назад.
 */
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { getLang, t } from "../i18n";
import { ot } from "../orion/orionI18n";
import { homeLeaves, leaves, type NavNode } from "./navTree";
import type { Tab } from "./tabs";
import { ZONE_ORDER, zoneOf, type ZoneId } from "./zones";
import { xt } from "./xpI18n";
import { slidesFor } from "./xpSlides";
import "./experienced.css";

const SLIDE_INTERVAL_MS = 25000;
type Stop = "home" | ZoneId;
const STOPS: Stop[] = ["home", ...ZONE_ORDER];
const BLOCKERS = ".help-modal, .help-drawer.open, .cmd-palette-overlay, .crew-overlay-host, .guide-dlg, [aria-modal='true']";

type Props = {
  skinId: string;
  activeTab: Tab;
  workOpen: boolean;
  onOpen: (node: NavNode) => void;
  onOpenZone: (zone: ZoneId) => void;
  onCloseWork: () => void;
};

/** Где стоит курсор. path — выбранные строки списков: пусто — на самой чёрточке. */
type Place = { ribbon: "top" | "side"; stop: Stop; side: number; path: number[]; by: "keys" | "mouse" | null };

const zoneLabel = (s: Stop) => (s === "home" ? `⌂ ${xt("home")}` : s === "orion" ? ot("zone") : t(s));

/** Списки, уже полученные от сервера: второй раз в тот же список входим сразу. */
const loaded = new Map<string, NavNode[]>();
const rowsKey = (n: NavNode) => `${getLang()}|${n.id}`;
export function forgetLists(): void {
  loaded.clear();
}

function useRows() {
  const [failed, setFailed] = useState<Record<string, boolean>>({});
  const [, repaint] = useState(0);
  const waiting = useRef(new Set<string>());
  /** null — ещё грузится, [] — не загрузилось. */
  const rows = useCallback((n: NavNode): NavNode[] | null => {
    if (!n.kids) return [];
    const key = rowsKey(n);
    const have = loaded.get(key);
    if (have) return have;
    if (failed[key]) return [];
    const got = n.kids();
    if (Array.isArray(got)) return got;
    if (!waiting.current.has(key)) {
      waiting.current.add(key);
      got.then((list) => loaded.set(key, list), () => setFailed((f) => ({ ...f, [key]: true })))
        .finally(() => {
          waiting.current.delete(key);
          repaint((x) => x + 1);
        });
    }
    return null;
  }, [failed]);
  return { rows, retry: () => setFailed({}) };
}

export default function ExperiencedChrome({ skinId, activeTab, workOpen, onOpen, onOpenZone, onCloseWork }: Props) {
  const slides = useMemo(() => slidesFor(skinId), [skinId]);
  const [slide, setSlide] = useState(0);
  const [at, setAt] = useState<Place>(() => ({ ribbon: "top", stop: zoneOf(activeTab), side: 0, path: [], by: null }));
  const { rows, retry } = useRows();
  const activeZone = zoneOf(activeTab);
  const closing = useRef(0);

  useEffect(() => setSlide(0), [skinId]);
  useEffect(() => {
    if (workOpen) return;                       // под открытым разделом фотографий не видно
    const id = setInterval(() => setSlide((i) => (i + 1) % slides.length), SLIDE_INTERVAL_MS);
    return () => clearInterval(id);
  }, [slides.length, workOpen]);

  /* раздел сменили изнутри или закрыли — ленты стоят на нём */
  useEffect(() => {
    setAt((p) => {
      const side = Math.max(0, leaves(activeZone).findIndex((n) => n.tab === activeTab));
      /* вернулись на пустой экран — курсор снова на разделах, а не где-то в глубине */
      return { ribbon: "top", stop: activeZone, side: p.stop === activeZone && activeZone !== "bridge" ? p.side : side, path: [], by: null };
    });
  }, [activeTab, activeZone, workOpen]);

  const items = at.stop === "home" ? homeLeaves() : leaves(at.stop);
  const item = items[Math.min(at.side, items.length - 1)]!;

  /** Списки от чёрточки влево: в открытые уже вошли, последний показан заранее. */
  const cols: { owner: NavNode; rows: NavNode[] | null; sel: number }[] = [];
  if (at.ribbon === "side" && at.by) {
    let owner: NavNode | undefined = item;
    for (let d = 0; owner?.kids; d++) {
      const list = rows(owner);
      const sel = at.path[d] ?? -1;
      cols.push({ owner, rows: list, sel });
      owner = sel >= 0 ? list?.[sel] : undefined;
    }
  }
  const depth = at.path.length;
  const chosen = depth ? cols[depth - 1]?.rows?.[at.path[depth - 1]!] : item;

  const hide = useCallback(() => setAt((p) => ({ ...p, by: null, path: [] })), []);
  const run = (node: NavNode | undefined) => {
    if (!node) return;
    hide();
    onOpen(node);
  };

  const onKey = (e: KeyboardEvent): boolean => {
    if (workOpen || e.ctrlKey || e.altKey || e.metaKey || document.querySelector(BLOCKERS)) return false;
    const target = e.target as HTMLElement | null;
    if (target?.closest?.("input, textarea, select, [contenteditable='true']")) return false;
    const onRibbon = !!target?.closest?.(".xp-top-ribbon, .xp-side-ribbon, .xp-col, .xp-top-menu");
    const down = e.key === "ArrowDown" ? 1 : e.key === "ArrowUp" ? -1 : 0;
    const right = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
    const go = (next: Partial<Place>) => setAt((p) => ({ ...p, by: "keys", ...next }));

    if (e.key === "Enter" || e.key === " ") {
      if (!onRibbon && target?.closest?.("button, a")) return false;   // «ЭКРАН» и плеер нажимаются сами
      if (at.ribbon === "side") run(chosen);
      else if (at.stop !== "home") {
        hide();
        onOpenZone(at.stop);
      }
      return true;
    }
    if (e.key === "Escape") {
      if (at.ribbon === "side") go(depth ? { path: at.path.slice(0, -1) } : { ribbon: "top" });
      else if (at.by) hide();
      else return false;
      return true;
    }
    if (!down && !right) return false;
    retry();
    if (at.ribbon === "top") {
      if (right) {
        const n = Math.max(0, Math.min(STOPS.length - 1, STOPS.indexOf(at.stop) + right));
        go({ stop: STOPS[n]!, side: 0, path: [] });
      } else if (down > 0) go({ ribbon: "side", path: [] });
      return true;
    }
    if (right < 0) {
      if (cols[depth]?.rows?.length) go({ path: [...at.path, 0] });
      else go({});
    } else if (right > 0) go(depth ? { path: at.path.slice(0, -1) } : { ribbon: "top" });
    else if (depth) {
      const size = cols[depth - 1]?.rows?.length ?? 1;
      go({ path: [...at.path.slice(0, -1), Math.max(0, Math.min(size - 1, at.path[depth - 1]! + down))] });
    } else if (down < 0 && at.side === 0) go({ ribbon: "top" });
    else go({ side: Math.max(0, Math.min(items.length - 1, at.side + down)) });
    return true;
  };
  const keyRef = useRef(onKey);
  keyRef.current = onKey;
  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      if (!keyRef.current(e)) return;
      e.preventDefault();
      e.stopImmediatePropagation();
    };
    window.addEventListener("keydown", on, true);
    return () => window.removeEventListener("keydown", on, true);
  }, []);

  /* Мышь: список живёт, пока курсор идёт от чёрточки к строкам. */
  const stay = () => window.clearTimeout(closing.current);
  const leave = () => {
    stay();
    closing.current = window.setTimeout(() => setAt((p) => (p.by === "mouse" ? { ...p, by: null, path: [], ...(workOpen ? { stop: activeZone } : {}) } : p)), 260);
  };
  useEffect(() => stay, []);
  const point = (next: Partial<Place>) => {
    stay();
    setAt((p) => ({ ...p, path: [], by: "mouse", ...next }));
  };
  /** Палец: первое касание показывает список, второе — открывает. */
  const touch = useRef(false);
  const press = (e: { pointerType?: string }) => {
    touch.current = e.pointerType === "touch";
  };

  const activeSide = (n: NavNode) => workOpen && at.stop === activeZone && n.tab === activeTab && (activeZone === "bridge" || items.length === 1);

  return (
    <>
      <div className="xp-bg" aria-hidden data-testid="xp-slideshow">
        {slides.map((url, i) => (
          <div key={url} className={`xp-bg-slide ${i === slide ? "on" : ""}`}
            style={i === slide || i === (slide + 1) % slides.length || i === (slide + slides.length - 1) % slides.length ? { backgroundImage: `url(${url})` } : undefined} />
        ))}
      </div>

      <nav className="xp-top-ribbon" aria-label={xt("sections")} data-testid="xp-top-ribbon" onMouseLeave={leave} onPointerDown={press}>
        {STOPS.map((s) => {
          const here = at.stop === s;
          const shown = here && at.ribbon === "top" && at.by !== null;
          return (
            <span key={s} className="xp-stop">
              <button
                type="button" tabIndex={-1} data-xp-zone={s} aria-label={zoneLabel(s)} aria-current={here ? "true" : undefined}
                className={`xp-dash-btn ${(workOpen ? activeZone === s : here) ? "active" : ""} ${shown ? "preview" : ""}`}
                onMouseMove={() => {
                  if (!touch.current && !(shown && at.by === "mouse")) point({ ribbon: "top", stop: s, side: 0 });
                }}
                onClick={() => {
                  if (touch.current && !shown) point({ ribbon: "top", stop: s, side: 0 });
                  else if (s === "home") {
                    hide();
                    onCloseWork();
                  } else {
                    hide();
                    onOpenZone(s);
                  }
                }}
              >
                <span className="xp-dash-bar" />
              </button>
              {shown ? <TopMenu label={zoneLabel(s)} rows={at.by === "mouse" ? (s === "home" ? homeLeaves() : leaves(s)) : []} onEnter={stay} onRun={run} /> : null}
            </span>
          );
        })}
      </nav>

      <nav className="xp-side-ribbon" aria-label={xt("contents")} data-testid="xp-side-ribbon" onMouseLeave={leave} onPointerDown={press}
        style={{ "--xp-n": items.length } as React.CSSProperties}>
        {items.map((n, i) => {
          const here = at.ribbon === "side" && at.by !== null && at.side === i;
          return (
            <button
              key={n.id} type="button" tabIndex={-1} data-xp-side={n.id} aria-label={n.label}
              className={`xp-side-btn ${activeSide(n) || (!workOpen && at.side === i) ? "active" : ""} ${here ? "preview" : ""}`}
              onMouseMove={() => {
                if (!touch.current && !(here && at.by === "mouse")) point({ ribbon: "side", side: i });
              }}
              onClick={() => {
                if (touch.current && !here) point({ ribbon: "side", side: i });
                else run(n);
              }}
            >
              <span className="xp-side-bar" />
            </button>
          );
        })}
      </nav>

      {at.ribbon === "side" && at.by ? (
        <Columns item={item} cols={cols} side={at.side} onEnter={stay} onLeave={leave} onRun={run}
          onPick={(d, i) => {
            if (at.path[d] !== i || at.path.length !== d + 1 || at.by !== "mouse") point({ path: [...at.path.slice(0, d), i] });
          }} />
      ) : null}

      {!workOpen ? <div className="xp-home-hint" aria-hidden>{xt("hint")}</div> : null}
    </>
  );
}

function TopMenu({ label, rows, onEnter, onRun }: { label: string; rows: NavNode[]; onEnter: () => void; onRun: (n: NavNode) => void }) {
  const ref = useRef<HTMLDivElement>(null);
  /* у края окна меню сдвигается, а не обрезается */
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.translate = "";
    const r = el.getBoundingClientRect();
    const dx = Math.max(4 - r.left, Math.min(0, window.innerWidth - 4 - r.right));
    if (dx) el.style.translate = `calc(-50% + ${dx}px) 0`;
  });
  return (
    <div ref={ref} className="xp-top-menu" onMouseMove={onEnter} onMouseEnter={onEnter}>
      <div className="xp-col-title">{label}</div>
      {rows.length > 1 ? rows.map((n) => (
        <button key={n.id} type="button" tabIndex={-1} className="xp-row" data-xp-row={n.id} onClick={() => onRun(n)}>{n.label}</button>
      )) : null}
    </div>
  );
}

type ColumnsProps = {
  item: NavNode;
  cols: { owner: NavNode; rows: NavNode[] | null; sel: number }[];
  side: number;
  onEnter: () => void;
  onLeave: () => void;
  onRun: (n: NavNode) => void;
  onPick: (depth: number, row: number) => void;
};

/** Списки ступенькой влево: каждый — у выбранной строки предыдущего. */
function Columns({ item, cols, side, onEnter, onLeave, onRun, onPick }: ColumnsProps) {
  const box = useRef<HTMLDivElement>(null);
  const list = cols.length ? cols : [{ owner: item, rows: [], sel: -1 }];
  useLayoutEffect(() => {
    const els = [...(box.current?.children ?? [])] as HTMLElement[];
    const dash = document.querySelectorAll(".xp-side-btn")[side]?.getBoundingClientRect();
    let right = (dash ? window.innerWidth - dash.left : 40) + 4;
    let y = dash ? dash.top + dash.height / 2 : window.innerHeight / 2;
    els.forEach((el, d) => {
      el.querySelector(".xp-row.on")?.scrollIntoView?.({ block: "nearest" });
      const h = el.offsetHeight;
      const top = Math.max(46, Math.min(d ? y - 34 : y - h / 2, window.innerHeight - h - 6));
      el.style.top = `${top}px`;
      el.style.right = `${Math.max(0, Math.min(right, window.innerWidth - el.offsetWidth - 4))}px`;
      right += el.offsetWidth + 6;
      const on = el.querySelector(".xp-row.on")?.getBoundingClientRect();
      if (on) y = on.top + on.height / 2;
    });
  });
  return (
    <div ref={box} className="xp-cols" onMouseMove={onEnter} onMouseLeave={onLeave}>
      {list.map(({ owner, rows, sel }, d) => (
        <div key={owner.id} className="xp-col" role="menu" aria-label={owner.label} data-xp-col={owner.id}>
          <div className="xp-col-title" onClick={() => onRun(owner)}>{owner.label}</div>
          {owner.kids && !rows?.length ? <div className="xp-row-note">{xt(rows ? "load_error" : "loading")}</div> : null}
          {rows?.map((n, i) => (
            <button key={n.id} type="button" tabIndex={-1} role="menuitem" data-xp-row={n.id}
              className={`xp-row ${i === sel ? "on" : ""}`} aria-haspopup={n.kids ? "menu" : undefined}
              onMouseMove={() => onPick(d, i)} onClick={() => onRun(n)}>
              <i aria-hidden>{n.kids ? "◂" : ""}</i>
              <span>{n.label}</span>
            </button>
          ))}
        </div>
      ))}
    </div>
  );
}
