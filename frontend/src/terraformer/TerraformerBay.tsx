/** Ангар Терраформера: 12 роботов (8 CEFR + 4 частотных), шкала освоения, голограмма. */
import { useEffect, useState } from "react";
import {
  ROBOTS,
  hasDeepPlatformUnlocked,
  isRobotUnlocked,
  robotById,
  type RobotLine,
  type RobotSpec,
} from "./robots";

type CefrLevelItem = {
  code?: string;
  level?: string;
  pct?: number;
  known?: number;
  total?: number;
};

function RobotHologram({ robot, yaw }: { robot: RobotSpec; yaw: number }) {
  const skew = Math.sin((yaw * Math.PI) / 180) * 14;
  const scaleX = 0.86 + Math.cos((yaw * Math.PI) / 180) * 0.14;
  return (
    <svg
      viewBox="0 0 240 175"
      width="240"
      height="175"
      role="img"
      aria-label={`Модель робота ${robot.name}`}
    >
      {/* Платформа-пьедестал */}
      <ellipse cx="120" cy="148" rx="76" ry="16" fill="none" stroke={robot.accent} strokeOpacity="0.45" strokeWidth="1.5" />
      <ellipse cx="120" cy="148" rx="54" ry="10" fill={robot.accent} fillOpacity="0.12" />

      <g transform={`translate(${120 + skew}, 92) scale(${scaleX}, 1)`}>
        {/* Ходовая часть по классу шасси */}
        {robot.chassis === "rover" && (
          <g>
            <circle cx="-30" cy="40" r="11" fill="#2f353d" stroke={robot.accent} strokeWidth="2" />
            <circle cx="0" cy="43" r="11" fill="#2f353d" stroke={robot.accent} strokeWidth="2" />
            <circle cx="30" cy="40" r="11" fill="#2f353d" stroke={robot.accent} strokeWidth="2" />
          </g>
        )}
        {(robot.chassis === "tracked" || robot.chassis === "heavy" || robot.chassis === "mega") && (
          <g>
            <rect x="-46" y="30" width="92" height="18" rx="9" fill="#2f353d" stroke={robot.accent} strokeWidth="2" />
            <circle cx="-32" cy="39" r="5" fill={robot.core} />
            <circle cx="0" cy="39" r="5" fill={robot.core} />
            <circle cx="32" cy="39" r="5" fill={robot.core} />
          </g>
        )}
        {(robot.chassis === "walker" || robot.chassis === "quad" || robot.chassis === "spider") && (
          <g stroke={robot.accent} strokeWidth="4" strokeLinecap="round">
            <line x1="-22" y1="18" x2="-42" y2="46" />
            <line x1="22" y1="18" x2="42" y2="46" />
            {(robot.chassis === "quad" || robot.chassis === "spider") && (
              <>
                <line x1="-10" y1="20" x2="-22" y2="50" />
                <line x1="10" y1="20" x2="22" y2="50" />
              </>
            )}
          </g>
        )}
        {(robot.chassis === "drone" || robot.chassis === "crane" || robot.chassis === "station") && (
          <g>
            <ellipse cx="0" cy="38" rx="36" ry="6" fill={robot.core} fillOpacity="0.35" />
            <line x1="-42" y1="-10" x2="-62" y2="-22" stroke={robot.accent} strokeWidth="3" />
            <line x1="42" y1="-10" x2="62" y2="-22" stroke={robot.accent} strokeWidth="3" />
          </g>
        )}

        {/* Основной корпус */}
        <polygon
          points="-36,-16 0,-34 36,-16 32,24 -32,24"
          fill={robot.body}
          stroke={robot.accent}
          strokeWidth="2"
        />
        {/* Ядро / оптика */}
        <rect x="-18" y="-12" width="36" height="14" rx="5" fill="#14202b" stroke={robot.core} strokeWidth="1.5" />
        <circle cx="-6" cy="-5" r="3.5" fill={robot.core} />
        <circle cx="6" cy="-5" r="3.5" fill={robot.core} />

        {/* Антенна / биокупол для старших уровней */}
        {robot.level >= 4 && (
          <path d="M -22 -24 Q 0 -54 22 -24" fill={robot.core} fillOpacity="0.25" stroke={robot.core} strokeWidth="1.5" />
        )}
        <line x1="0" y1="-34" x2="0" y2="-52" stroke={robot.accent} strokeWidth="2" />
        <circle cx="0" cy="-55" r="4" fill={robot.core} />
      </g>
    </svg>
  );
}

export function TerraformerBay({
  selectedId,
  onSelectRobot,
  onLaunchStrategy,
}: {
  selectedId: string;
  onSelectRobot: (id: string) => void;
  onLaunchStrategy: () => void;
}) {
  const [line, setLine] = useState<RobotLine>(() => robotById(selectedId).line);
  const [cefrPct, setCefrPct] = useState<Record<string, number>>({});
  const [yaw, setYaw] = useState(20);
  const deepPlatform = hasDeepPlatformUnlocked();

  useEffect(() => {
    fetch("/api/english/cefr/levels", { credentials: "include" })
      .then((r) => (r.ok ? r.json() : { levels: [] }))
      .then((res: { levels?: CefrLevelItem[] }) => {
        const map: Record<string, number> = {};
        for (const lv of res.levels ?? []) {
          const key = (lv.code || lv.level || "").toUpperCase();
          if (!key) continue;
          const pct =
            typeof lv.pct === "number"
              ? Math.round(lv.pct)
              : lv.total
                ? Math.round(((lv.known ?? 0) / lv.total) * 100)
                : 0;
          map[key] = pct;
        }
        setCefrPct(map);
      })
      .catch(() => {
        /* офлайн/неавторизованный режим: A1 и S-1000 всегда открыты */
      });
  }, []);

  const lineRobots = ROBOTS.filter((r) => r.line === line);
  const current = robotById(selectedId);
  const unlocked = isRobotUnlocked(current, cefrPct, deepPlatform);

  return (
    <div className="tf-bay-grid">
      <div className="card tf-bay-list">
        <div className="tf-line-tabs">
          <button
            type="button"
            className={`btn ${line === "cefr" ? "primary" : ""}`}
            onClick={() => setLine("cefr")}
          >
            Линейка CEFR (8)
          </button>
          <button
            type="button"
            className={`btn ${line === "freq" ? "primary" : ""}`}
            onClick={() => setLine("freq")}
          >
            Частотные S-серии (4)
          </button>
        </div>

        <div className="tf-cefr-bar" aria-label="Прогресс CEFR">
          {["A1", "A2", "B1", "B2", "C1", "C2"].map((code) => {
            const p = cefrPct[code] ?? 0;
            return (
              <div key={code} className={`tf-cefr-seg ${p >= 60 ? "ok" : ""}`}>
                <span>{code}</span>
                <strong>{p}%</strong>
              </div>
            );
          })}
        </div>

        <div className="tf-robot-cards">
          {lineRobots.map((r) => {
            const ok = isRobotUnlocked(r, cefrPct, deepPlatform);
            const active = r.id === selectedId;
            return (
              <button
                key={r.id}
                type="button"
                className={`tf-robot-card ${active ? "active" : ""} ${ok ? "" : "locked"}`}
                onClick={() => onSelectRobot(r.id)}
              >
                <div className="tf-robot-card-top">
                  <span>{r.name}</span>
                  <span>{ok ? "✓" : "🔒"}</span>
                </div>
                <span className="tf-robot-caption">{r.caption}</span>
              </button>
            );
          })}
        </div>
      </div>

      <div className="card tf-bay-stage">
        <div className="tf-hologram">
          <RobotHologram robot={current} yaw={yaw} />
          <label className="muted" style={{ fontSize: "0.78rem", display: "flex", gap: "0.5rem", alignItems: "center" }}>
            Осмотр модели:
            <input
              type="range"
              min={-80}
              max={80}
              value={yaw}
              onChange={(e) => setYaw(Number(e.target.value))}
              aria-label="Поворот голограммы робота"
            />
          </label>
        </div>

        <div>
          <h3 style={{ margin: "0 0 0.2rem" }}>
            Робот {current.name} {unlocked ? "· готов к высадке" : "· заблокирован"}
          </h3>
          <p className="muted" style={{ margin: 0, fontSize: "0.86rem" }}>
            {current.caption}
          </p>
        </div>

        <div className="tf-stats">
          <div className="tf-stat">
            <span>Обзор</span>
            <strong>{current.sight} кл.</strong>
          </div>
          <div className="tf-stat">
            <span>Скорость</span>
            <strong>×{current.speed.toFixed(2)}</strong>
          </div>
          <div className="tf-stat">
            <span>Бурение</span>
            <strong>×{current.work.toFixed(2)}</strong>
          </div>
          <div className="tf-stat">
            <span>Трюм</span>
            <strong>{current.holdCap} ед.</strong>
          </div>
        </div>

        {!unlocked && (
          <p className="muted" style={{ margin: 0, fontSize: "0.8rem" }}>
            {current.id === "a2"
              ? "Откроется при 60% уровня A1 в Английском или сразу после постройки первой Железной платформы в Стратегии."
              : "Откроется по мере освоения предыдущего уровня в отсеке Английский (60%+). В Стратегию можно высадиться любым открытым роботом."}
          </p>
        )}

        <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap", marginTop: "auto" }}>
          <button type="button" className="btn primary" onClick={onLaunchStrategy}>
            ▶ Высадка на планету (Стратегия)
          </button>
          {!unlocked && (
            <button type="button" className="btn" onClick={() => onSelectRobot("a1")}>
              Выбрать A1
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
