/** Страница «Журнал» (log) — история изучения. */
import { t } from "../i18n";
import type { LanguageProfile, LanguageProgress } from "./types";

type Props = {
  lang: "de" | "fr" | "es" | "it";
  profile: LanguageProgress;
  progress: LanguageProgress;
  onReviewMistakes: () => void;
  onOpenWord: (w: string) => void;
  onBack: () => void;
};

export default function LanguagesLogPage({ lang, profile, progress, onReviewMistakes, onOpenWord, onBack }: Props) {
  return (
    <div className="lang-log" data-testid="lang-log">
      <div className="lang-page-header">
        <button type="button" className="hud-btn" onClick={onBack}>
          ← {t("back")}
        </button>
        <h2>{t("log")}</h2>
      </div>
      <div className="lang-coming-soon">
        <p>{t("log_coming_soon")}</p>
        <p className="muted">{t("log_hint")}</p>
      </div>
    </div>
  );
}