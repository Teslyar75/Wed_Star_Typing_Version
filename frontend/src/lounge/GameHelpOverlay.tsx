import type { ReactNode } from "react";
import { t } from "../i18n";
import "./gameHelpOverlay.css";

type Props = {
  open: boolean;
  title: string;
  onClose: () => void;
  children?: ReactNode;
};

export default function GameHelpOverlay({ open, title, onClose, children }: Props) {
  if (!open) return null;

  return (
    <div
      className="game-help-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <section
        className="game-help-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="game-help-title"
        data-testid="game-help-dialog"
      >
        <header className="game-help-head">
          <div>
            <h2 id="game-help-title">{t("lounge_help_title")}</h2>
            <p className="muted">{title}</p>
          </div>
          <button type="button" className="hud-btn" onClick={onClose} aria-label={t("lounge_help_close")}>
            ✕
          </button>
        </header>
        <div className="game-help-content">{children || <p>{t("lounge_help_empty")}</p>}</div>
        <footer className="game-help-foot muted">{t("lounge_help_shortcut")}</footer>
      </section>
    </div>
  );
}
