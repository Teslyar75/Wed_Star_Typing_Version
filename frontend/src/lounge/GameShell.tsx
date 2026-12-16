/** Оболочка игры — паритет stamina/lounge/base.py GameShell. */
import { useEffect, useState, type ReactNode } from "react";
import { t } from "../i18n";
import GameHelpOverlay from "./GameHelpOverlay";
import useFullscreenControl from "./useFullscreenControl";
import "./gameShell.css";

type Props = {
  title: string;
  hint: string;
  score: number;
  record: number;
  paused: boolean;
  over: boolean;
  onTogglePause: () => void;
  onRestart: () => void;
  onLobby: () => void;
  className?: string;
  secondaryToolbar?: ReactNode;
  footer?: ReactNode;
  children: ReactNode;
};

export default function GameShell({
  title,
  hint,
  score,
  record,
  paused,
  over,
  onTogglePause,
  onRestart,
  onLobby,
  className,
  secondaryToolbar,
  footer,
  children,
}: Props) {
  // desktop base.py: "ДАЛЬШЕ" if paused else "ПАУЗА"
  const pauseLabel = paused && !over ? t("lounge_continue") : t("lounge_pause");
  const [helpOpen, setHelpOpen] = useState(false);
  const fullscreen = useFullscreenControl();

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "F1") {
        event.preventDefault();
        event.stopPropagation();
        setHelpOpen((open) => !open);
      } else if (event.key === "Escape" && helpOpen) {
        event.preventDefault();
        event.stopPropagation();
        setHelpOpen(false);
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [helpOpen]);

  return (
    <div className={`game-shell${className ? ` ${className}` : ""}`} data-nav-lock ref={fullscreen.ref}>
      <header className="game-shell-top">
        <h2 className="game-shell-title">{title}</h2>
        <div className="game-shell-scores">
          <span className="game-shell-rec">
            {t("lounge_record_lbl")} {record}
          </span>
          <span className="game-shell-score">
            {t("lounge_score_lbl")} {score}
          </span>
        </div>
      </header>

      <div className="game-shell-bar">
        <div className="game-shell-btns" data-nav-group="game-shell-btns">
          <button
            type="button"
            className="hud-btn"
            onClick={onTogglePause}
            disabled={over}
            aria-pressed={paused}
            data-testid="game-pause"
          >
            {pauseLabel}
          </button>
          <button type="button" className="hud-btn amber" onClick={onRestart} data-testid="game-restart">
            {t("lounge_again")}
          </button>
          <button type="button" className="hud-btn" onClick={onLobby} data-testid="game-lobby">
            {t("lounge_back_lobby")}
          </button>
          <button
            type="button"
            className="hud-btn"
            onClick={() => setHelpOpen((open) => !open)}
            aria-label={t("lounge_help_title")}
            aria-expanded={helpOpen}
            data-testid="game-help"
          >
            ?
          </button>
          <button
            type="button"
            className="hud-btn"
            onClick={() => void fullscreen.toggle()}
            aria-label={fullscreen.active ? t("lounge_exit_fullscreen") : t("lounge_fullscreen")}
            aria-pressed={fullscreen.active}
            data-testid="game-zen"
          >
            ⛶
          </button>
        </div>
        <p className="muted game-shell-hint">{hint}</p>
      </div>
      {fullscreen.failed && (
        <p className="game-shell-error" role="status">{t("lounge_fullscreen_failed")}</p>
      )}
      {secondaryToolbar ? <div className="game-shell-subbar">{secondaryToolbar}</div> : null}

      <div className="game-shell-field inst-panel">
        <div className="lab game-shell-field-lab">{t("lounge_field")}</div>
        <div className="game-shell-stage">{children}</div>
      </div>
      {footer ? <div className="game-shell-footer">{footer}</div> : null}
      <GameHelpOverlay open={helpOpen} title={title} onClose={() => setHelpOpen(false)}>
        {hint ? <p>{hint}</p> : undefined}
      </GameHelpOverlay>
    </div>
  );
}
