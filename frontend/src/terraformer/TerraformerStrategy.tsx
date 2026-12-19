/** Изометрическая стратегия Терраформера на HTML5 Canvas 60 FPS. */
import { useCallback, useEffect, useRef, useState } from "react";
import { t } from "../i18n";
import GameHelpOverlay from "../lounge/GameHelpOverlay";
import useFullscreenControl from "../lounge/useFullscreenControl";
import {
  BUILDINGS,
  buildOnTile,
  createPlanet,
  digTileNow,
  exploredPercent,
  greenPercent,
  loadStrategy,
  orderUnit,
  saveStrategy,
  stepTick,
  tileAt,
  type BuildingKind,
  type StrategyState,
  type Terrain,
} from "./isoEngine";
import { markDeepPlatformUnlocked, robotById } from "./robots";

const TILE_W = 54;
const TILE_H = 27;
const ELEV_H = 11;

const TERRAIN_TOP: Record<Terrain, string> = {
  sand: "#c79a58",
  rock: "#6b6e78",
  iron: "#7a8da6",
  quartz: "#79c8e8",
  spice: "#e67e22",
  water: "#1f6f9f",
  green: "#4f9a44",
};

const TERRAIN_SIDE_L: Record<Terrain, string> = {
  sand: "#9a723c",
  rock: "#4c4f58",
  iron: "#516278",
  quartz: "#4b8ea8",
  spice: "#b55c14",
  water: "#165275",
  green: "#397331",
};

const TERRAIN_SIDE_R: Record<Terrain, string> = {
  sand: "#7d5b2d",
  rock: "#3b3d44",
  iron: "#3d4b5d",
  quartz: "#3a7087",
  spice: "#91470c",
  water: "#103f5c",
  green: "#2b5924",
};

export function TerraformerStrategy({
  robotId,
  onBackToBay,
  backLabel,
  embedded = false,
}: {
  robotId: string;
  onBackToBay: () => void;
  backLabel?: string;
  embedded?: boolean;
}) {
  const robot = robotById(robotId);
  const [state, setState] = useState<StrategyState>(() => loadStrategy() ?? createPlanet(undefined, robot.sight));
  const [selectedTile, setSelectedTile] = useState<{ x: number; y: number } | null>(null);
  const [selectedUnitId, setSelectedUnitId] = useState<number>(1);
  const [buildMode, setBuildMode] = useState<BuildingKind | null>(null);
  const [showQuests, setShowQuests] = useState(true);
  const [paused, setPaused] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [statusMsg, setStatusMsg] = useState("ЛКМ — выбрать клетку/стройка · ПКМ — приказ отряду · Space — бурить");
  const fullscreen = useFullscreenControl();

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const camRef = useRef({ x: 0, y: 0, zoom: 1.0 });
  const dragRef = useRef<{ active: boolean; sx: number; sy: number; cx: number; cy: number }>({
    active: false,
    sx: 0,
    sy: 0,
    cx: 0,
    cy: 0,
  });

  const centerOnUnit = useCallback((st: StrategyState, unitId: number) => {
    const u = st.units.find((a) => a.id === unitId) ?? st.units[0];
    if (!u) return;
    const isoX = (u.x - u.y) * (TILE_W / 2);
    const isoY = (u.x + u.y) * (TILE_H / 2);
    camRef.current.x = -isoX;
    camRef.current.y = -isoY;
  }, []);

  useEffect(() => {
    centerOnUnit(state, selectedUnitId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Игровой цикл симуляции (раз в 550 мс)
  useEffect(() => {
    if (paused) return;
    const id = window.setInterval(() => {
      setState((prev) => {
        const next: StrategyState = {
          ...prev,
          tiles: prev.tiles.map((t) => ({ ...t })),
          units: prev.units.map((u) => ({ ...u })),
          resources: { ...prev.resources },
          worm: { ...prev.worm, trail: [...prev.worm.trail] },
          quests: prev.quests.map((q) => ({ ...q })),
          log: [...prev.log],
        };
        stepTick(next, robot.sight, robot.work);
        if (next.platformsBuilt > 0) markDeepPlatformUnlocked();
        saveStrategy(next);
        return next;
      });
    }, 550);
    return () => window.clearInterval(id);
  }, [paused, robot.sight, robot.work]);

  // Горячие клавиши стратегии
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      if (e.key === "F1") {
        e.preventDefault();
        setHelpOpen((open) => !open);
        return;
      }
      if (helpOpen) {
        if (e.key === "Escape") {
          e.preventDefault();
          setHelpOpen(false);
        }
        return;
      }
      const step = 36 / camRef.current.zoom;
      if (e.code === "KeyW" || e.key === "ArrowUp") {
        camRef.current.y += step;
        e.preventDefault();
      } else if (e.code === "KeyS" || e.key === "ArrowDown") {
        camRef.current.y -= step;
        e.preventDefault();
      } else if (e.code === "KeyA" || e.key === "ArrowLeft") {
        camRef.current.x += step;
        e.preventDefault();
      } else if (e.code === "KeyD" || e.key === "ArrowRight") {
        camRef.current.x -= step;
        e.preventDefault();
      } else if (e.key === "+" || e.key === "=") {
        camRef.current.zoom = Math.min(2.0, camRef.current.zoom + 0.12);
      } else if (e.key === "-") {
        camRef.current.zoom = Math.max(0.55, camRef.current.zoom - 0.12);
      } else if (e.code === "KeyX") {
        centerOnUnit(state, selectedUnitId);
      } else if (e.code === "KeyT") {
        setShowQuests((v) => !v);
      } else if (e.code === "KeyB") {
        setBuildMode((m) => (m ? null : "foundation"));
      } else if (e.key === "1") {
        setBuildMode("foundation");
      } else if (e.key === "2") {
        setBuildMode("radar");
      } else if (e.key === "3") {
        setBuildMode("refinery");
      } else if (e.key === "4") {
        setBuildMode("greenhouse");
      } else if (e.code === "Space") {
        e.preventDefault();
        setState((prev) => {
          const next: StrategyState = {
            ...prev,
            tiles: prev.tiles.map((t) => ({ ...t })),
            units: prev.units.map((u) => ({ ...u })),
            resources: { ...prev.resources },
            worm: { ...prev.worm, trail: [...prev.worm.trail] },
            quests: prev.quests.map((q) => ({ ...q })),
            log: [...prev.log],
          };
          const u = next.units.find((a) => a.id === selectedUnitId) ?? next.units[0];
          if (u) {
            const gain = digTileNow(next, u.x, u.y, robot.work);
            setStatusMsg(gain > 0 ? `Добыто +${gain} ед. ресурса!` : "Под выбранным юнитом нет жилы — отправьте его на руду (ПКМ).");
          }
          saveStrategy(next);
          return next;
        });
      } else if (e.key === "Escape") {
        if (buildMode) {
          setBuildMode(null);
          e.preventDefault();
        }
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [buildMode, centerOnUnit, helpOpen, robot.work, selectedUnitId, state]);

  // Преобразование координат экрана -> тайл карты
  const pickTile = (clientX: number, clientY: number): { x: number; y: number } | null => {
    const cv = canvasRef.current;
    if (!cv) return null;
    const rect = cv.getBoundingClientRect();
    const sx = (clientX - rect.left - rect.width / 2) / camRef.current.zoom - camRef.current.x;
    const sy = (clientY - rect.top - rect.height / 2) / camRef.current.zoom - camRef.current.y;
    const gx = Math.floor((sx / (TILE_W / 2) + sy / (TILE_H / 2)) / 2);
    const gy = Math.floor((sy / (TILE_H / 2) - sx / (TILE_W / 2)) / 2);
    if (gx < 0 || gy < 0 || gx >= state.width || gy >= state.height) return null;
    return { x: gx, y: gy };
  };

  // Отрисовка изометрического холста
  useEffect(() => {
    const cv = canvasRef.current;
    if (!cv) return;
    const ctx = cv.getContext("2d");
    if (!ctx) return;

    let raf = 0;
    const render = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const cssW = cv.clientWidth || 780;
      const cssH = cv.clientHeight || 480;
      if (cv.width !== Math.round(cssW * dpr) || cv.height !== Math.round(cssH * dpr)) {
        cv.width = Math.round(cssW * dpr);
        cv.height = Math.round(cssH * dpr);
      }

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.fillStyle = "#070c16";
      ctx.fillRect(0, 0, cssW, cssH);

      ctx.save();
      ctx.translate(cssW / 2, cssH / 2);
      ctx.scale(camRef.current.zoom, camRef.current.zoom);
      ctx.translate(camRef.current.x, camRef.current.y);

      const pulse = 0.65 + 0.35 * Math.sin(Date.now() / 360);

      for (let y = 0; y < state.height; y++) {
        for (let x = 0; x < state.width; x++) {
          const tile = tileAt(state, x, y);
          if (!tile) continue;
          const ix = (x - y) * (TILE_W / 2);
          const iy = (x + y) * (TILE_H / 2) - tile.height * ELEV_H;

          if (tile.fog === 0) {
            ctx.beginPath();
            ctx.moveTo(ix, iy);
            ctx.lineTo(ix + TILE_W / 2, iy + TILE_H / 2);
            ctx.lineTo(ix, iy + TILE_H);
            ctx.lineTo(ix - TILE_W / 2, iy + TILE_H / 2);
            ctx.closePath();
            ctx.fillStyle = "#0e1624";
            ctx.strokeStyle = "rgba(80,120,160,0.14)";
            ctx.fill();
            ctx.stroke();
            continue;
          }

          const depth = 6 + tile.height * ELEV_H;
          // Левая грань
          ctx.beginPath();
          ctx.moveTo(ix - TILE_W / 2, iy + TILE_H / 2);
          ctx.lineTo(ix, iy + TILE_H);
          ctx.lineTo(ix, iy + TILE_H + depth);
          ctx.lineTo(ix - TILE_W / 2, iy + TILE_H / 2 + depth);
          ctx.closePath();
          ctx.fillStyle = TERRAIN_SIDE_L[tile.terrain];
          ctx.fill();

          // Правая грань
          ctx.beginPath();
          ctx.moveTo(ix + TILE_W / 2, iy + TILE_H / 2);
          ctx.lineTo(ix, iy + TILE_H);
          ctx.lineTo(ix, iy + TILE_H + depth);
          ctx.lineTo(ix + TILE_W / 2, iy + TILE_H / 2 + depth);
          ctx.closePath();
          ctx.fillStyle = TERRAIN_SIDE_R[tile.terrain];
          ctx.fill();

          // Верхняя грань
          ctx.beginPath();
          ctx.moveTo(ix, iy);
          ctx.lineTo(ix + TILE_W / 2, iy + TILE_H / 2);
          ctx.lineTo(ix, iy + TILE_H);
          ctx.lineTo(ix - TILE_W / 2, iy + TILE_H / 2);
          ctx.closePath();
          ctx.fillStyle = TERRAIN_TOP[tile.terrain];
          ctx.fill();
          ctx.strokeStyle =
            selectedTile && selectedTile.x === x && selectedTile.y === y
              ? "#ffe066"
              : "rgba(0,0,0,0.28)";
          ctx.lineWidth = selectedTile && selectedTile.x === x && selectedTile.y === y ? 2 : 1;
          ctx.stroke();

          // Мерцание специи/ресурсов
          if (tile.terrain === "spice" && tile.amount > 0) {
            ctx.fillStyle = `rgba(255, 195, 75, ${pulse})`;
            ctx.beginPath();
            ctx.arc(ix, iy + TILE_H / 2, 5, 0, Math.PI * 2);
            ctx.fill();
          } else if (tile.terrain === "quartz" && tile.amount > 0) {
            ctx.fillStyle = "#c5f6fa";
            ctx.fillRect(ix - 3, iy + 5, 6, 10);
          }

          // Постройки
          if (tile.building === "foundation") {
            ctx.fillStyle = "#5c6773";
            ctx.strokeStyle = "#adb5bd";
            ctx.fillRect(ix - 14, iy + 6, 28, 12);
            ctx.strokeRect(ix - 14, iy + 6, 28, 12);
          } else if (tile.building === "base") {
            ctx.fillStyle = "#2b4c7e";
            ctx.strokeStyle = "#5fe6ff";
            ctx.fillRect(ix - 14, iy - 10, 28, 22);
            ctx.strokeRect(ix - 14, iy - 10, 28, 22);
          } else if (tile.building === "radar") {
            ctx.strokeStyle = "#5fe6ff";
            ctx.lineWidth = 2;
            ctx.beginPath();
            ctx.moveTo(ix, iy + 12);
            ctx.lineTo(ix, iy - 14);
            ctx.stroke();
            ctx.beginPath();
            ctx.arc(ix, iy - 16, 6 * pulse, 0, Math.PI * 2);
            ctx.stroke();
          } else if (tile.building === "refinery") {
            ctx.fillStyle = "#d97706";
            ctx.fillRect(ix - 11, iy - 4, 22, 16);
          } else if (tile.building === "greenhouse") {
            ctx.fillStyle = "rgba(81, 207, 102, 0.72)";
            ctx.strokeStyle = "#b2f2bb";
            ctx.beginPath();
            ctx.arc(ix, iy + 8, 12, Math.PI, 0);
            ctx.fill();
            ctx.stroke();
          }

          // Приглушение тумана для уже исследованных, но вне прямого обзора
          if (tile.fog === 1) {
            ctx.beginPath();
            ctx.moveTo(ix, iy);
            ctx.lineTo(ix + TILE_W / 2, iy + TILE_H / 2);
            ctx.lineTo(ix, iy + TILE_H);
            ctx.lineTo(ix - TILE_W / 2, iy + TILE_H / 2);
            ctx.closePath();
            ctx.fillStyle = "rgba(7, 12, 22, 0.48)";
            ctx.fill();
          }
        }
      }

      // След и голова Песчаного червя
      if (state.worm.active) {
        for (const p of state.worm.trail) {
          const ix = (p.x - p.y) * (TILE_W / 2);
          const iy = (p.x + p.y) * (TILE_H / 2) + TILE_H / 2;
          ctx.fillStyle = "rgba(255, 107, 107, 0.45)";
          ctx.beginPath();
          ctx.arc(ix, iy, 7, 0, Math.PI * 2);
          ctx.fill();
        }
        const wx = (state.worm.x - state.worm.y) * (TILE_W / 2);
        const wy = (state.worm.x + state.worm.y) * (TILE_H / 2) + TILE_H / 2;
        ctx.fillStyle = "#ff595e";
        ctx.strokeStyle = "#ffd166";
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(wx, wy, 11, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }

      // Юниты отряда
      for (const u of state.units) {
        const tile = tileAt(state, u.x, u.y);
        const h = tile ? tile.height * ELEV_H : 0;
        const ux = (u.x - u.y) * (TILE_W / 2);
        const uy = (u.x + u.y) * (TILE_H / 2) - h + 6;
        const active = u.id === selectedUnitId;
        ctx.fillStyle = active ? robot.core : robot.accent;
        ctx.strokeStyle = active ? "#ffffff" : "#102030";
        ctx.lineWidth = active ? 2.5 : 1.5;
        ctx.beginPath();
        ctx.arc(ux, uy, 8, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();

        // Полоска HP
        ctx.fillStyle = "#102030";
        ctx.fillRect(ux - 11, uy - 15, 22, 4);
        ctx.fillStyle = u.hp > 50 ? "#51cf66" : "#ff6b6b";
        ctx.fillRect(ux - 11, uy - 15, Math.round((22 * u.hp) / u.maxHp), 4);
      }

      ctx.restore();
      raf = window.requestAnimationFrame(render);
    };
    raf = window.requestAnimationFrame(render);
    return () => window.cancelAnimationFrame(raf);
  }, [robot.accent, robot.core, selectedTile, selectedUnitId, state]);

  const handleCanvasClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const picked = pickTile(e.clientX, e.clientY);
    if (!picked) return;
    setSelectedTile(picked);

    if (buildMode) {
      setState((prev) => {
        const next: StrategyState = {
          ...prev,
          tiles: prev.tiles.map((t) => ({ ...t })),
          units: prev.units.map((u) => ({ ...u })),
          resources: { ...prev.resources },
          worm: { ...prev.worm, trail: [...prev.worm.trail] },
          quests: prev.quests.map((q) => ({ ...q })),
          log: [...prev.log],
        };
        const res = buildOnTile(next, buildMode, picked.x, picked.y, robot.sight);
        if (res.ok) {
          if (buildMode === "foundation") markDeepPlatformUnlocked();
          setStatusMsg(`Постройка завершена на (${picked.x}, ${picked.y})!`);
          setBuildMode(null);
          saveStrategy(next);
          return next;
        }
        setStatusMsg(`Стройка невозможна: ${res.reason}`);
        return prev;
      });
      return;
    }

    const hitUnit = state.units.find((u) => u.x === picked.x && u.y === picked.y);
    if (hitUnit) {
      setSelectedUnitId(hitUnit.id);
      setStatusMsg(`Выбран ${hitUnit.name} (HP ${hitUnit.hp}/${hitUnit.maxHp})`);
      return;
    }

    const t = tileAt(state, picked.x, picked.y);
    if (t) {
      setStatusMsg(
        `Клетка (${picked.x}, ${picked.y}) · ${t.terrain}${t.amount > 0 ? ` · запас ${t.amount}` : ""}${
          t.building ? ` · ${t.building}` : ""
        }`,
      );
    }
  };

  const handleContextMenu = (e: React.MouseEvent<HTMLCanvasElement>) => {
    e.preventDefault();
    const picked = pickTile(e.clientX, e.clientY);
    if (!picked) return;
    setState((prev) => {
      const next: StrategyState = {
        ...prev,
        units: prev.units.map((u) => ({ ...u })),
      };
      orderUnit(next, selectedUnitId, picked.x, picked.y);
      saveStrategy(next);
      return next;
    });
    setStatusMsg(`Юнит-${selectedUnitId} направлен в (${picked.x}, ${picked.y})`);
  };

  const handleResetPlanet = () => {
    const fresh = createPlanet(undefined, robot.sight);
    setState(fresh);
    saveStrategy(fresh);
    centerOnUnit(fresh, 1);
    setStatusMsg("Высадка на новую планету выполнена.");
  };

  return (
    <div className={`tf-shell${embedded ? " tf-lounge-game" : ""}`} data-nav-lock="1" ref={fullscreen.ref}>
      <div className="card tf-strat-hud">
        <div className="tf-res-row">
          <span>Робот: <strong>{robot.name}</strong></span>
          <span>Железо: <strong>{state.resources.iron}</strong></span>
          <span>Кварц: <strong>{state.resources.quartz}</strong></span>
          <span>Специя: <strong>{state.resources.spice}</strong></span>
          <span>Энергия: <strong>{state.resources.energy}</strong></span>
          <span>Разведка: <strong>{exploredPercent(state)}%</strong></span>
          <span>Зелень: <strong>{greenPercent(state)}%</strong></span>
          <span>XP: <strong>{state.xpEarned}</strong></span>
        </div>
        <div className="tf-head-actions">
          <button type="button" className="btn" onClick={() => setPaused((p) => !p)}>
            {paused ? "▶ Продолжить" : "⏸ Пауза"}
          </button>
          <button type="button" className="btn" onClick={handleResetPlanet}>
            ↻ Новая планета
          </button>
          <button type="button" className="btn primary" onClick={onBackToBay}>
            {backLabel ?? "← Ангар"}
          </button>
          <button
            type="button"
            className="hud-btn"
            onClick={() => setHelpOpen((open) => !open)}
            aria-label={t("lounge_help_title")}
            aria-expanded={helpOpen}
            data-testid="terraformer-help"
          >
            ?
          </button>
          <button
            type="button"
            className="hud-btn"
            onClick={() => void fullscreen.toggle()}
            aria-label={fullscreen.active ? t("lounge_exit_fullscreen") : t("lounge_fullscreen")}
            aria-pressed={fullscreen.active}
            data-testid="terraformer-zen"
          >
            ⛶
          </button>
          <button type="button" className="btn" onClick={() => centerOnUnit(state, selectedUnitId)}>
            ⌖ Отряд (X)
          </button>
        </div>
      </div>

      {fullscreen.failed && (
        <p className="game-shell-error" role="status">{t("lounge_fullscreen_failed")}</p>
      )}
      {state.worm.warning && <div className="tf-worm-alert">{state.worm.warning}</div>}

      <div className="tf-strat-body">
        <div className="tf-canvas-wrap">
          <canvas
            ref={canvasRef}
            className="tf-canvas"
            onClick={handleCanvasClick}
            onContextMenu={handleContextMenu}
            onMouseDown={(e) => {
              if (e.button === 1 || (e.button === 0 && e.shiftKey)) {
                dragRef.current = {
                  active: true,
                  sx: e.clientX,
                  sy: e.clientY,
                  cx: camRef.current.x,
                  cy: camRef.current.y,
                };
              }
            }}
            onMouseMove={(e) => {
              if (!dragRef.current.active) return;
              camRef.current.x = dragRef.current.cx + (e.clientX - dragRef.current.sx) / camRef.current.zoom;
              camRef.current.y = dragRef.current.cy + (e.clientY - dragRef.current.sy) / camRef.current.zoom;
            }}
            onMouseUp={() => {
              dragRef.current.active = false;
            }}
            onWheel={(e) => {
              const delta = e.deltaY < 0 ? 0.1 : -0.1;
              camRef.current.zoom = Math.max(0.55, Math.min(2.0, camRef.current.zoom + delta));
            }}
          />
          <div style={{ padding: "0.4rem 0.65rem", fontSize: "0.78rem", color: "var(--st-muted)" }}>
            {statusMsg}
          </div>
        </div>

        <aside className="tf-side">
          <div className="card tf-box">
            <h4>Отряд</h4>
            <div style={{ display: "flex", gap: "0.35rem", flexWrap: "wrap" }}>
              {state.units.map((u) => (
                <button
                  key={u.id}
                  type="button"
                  className={`btn ${u.id === selectedUnitId ? "primary" : ""}`}
                  onClick={() => {
                    setSelectedUnitId(u.id);
                    centerOnUnit(state, u.id);
                  }}
                >
                  {u.name} · {u.hp}%
                </button>
              ))}
            </div>
          </div>

          <div className="card tf-box">
            <h4>Стройка (B / 1–4)</h4>
            {BUILDINGS.map((b) => (
              <button
                key={b.kind}
                type="button"
                className={`tf-build-btn ${buildMode === b.kind ? "on" : ""}`}
                onClick={() => setBuildMode((m) => (m === b.kind ? null : b.kind))}
              >
                <strong>[{b.hotkey}] {b.name}</strong>
                <span className="muted">
                  Fe {b.iron} · Q {b.quartz} · Sp {b.spice}
                </span>
              </button>
            ))}
          </div>

          {showQuests && (
            <div className="card tf-box">
              <h4>Задания-тревоги (T)</h4>
              {state.quests.map((q) => (
                <div key={q.id} className={`tf-quest-item ${q.done ? "done" : ""}`}>
                  <strong>{q.done ? "✓ " : "○ "}{q.title}</strong> (+{q.xp} XP)
                  <div className="muted">{q.desc}</div>
                </div>
              ))}
            </div>
          )}

          <div className="card tf-box">
            <h4>Бортжурнал высадки</h4>
            <div className="tf-log">
              {state.log.map((line, i) => (
                <div key={i}>{line}</div>
              ))}
            </div>
          </div>
        </aside>
      </div>
      <GameHelpOverlay
        open={helpOpen}
        title={t("terraformer_trainer")}
        onClose={() => setHelpOpen(false)}
      >
        <p>{statusMsg}</p>
      </GameHelpOverlay>
    </div>
  );
}
