/** Страница «Книга» (book) — личные записи/аннотации. */
import { t } from "../i18n";
import type { LanguageProfile, LanguageProgress } from "./types";

type Props = {
  lang: "de" | "fr" | "es" | "it";
  profile: LanguageProfile;
  progress: LanguageProgress;
  onBack: () => void;
};

export default function LanguagesBookPage({ lang, profile, progress, onBack }: Props) {
  return (
    <div className="lang-book" data-testid="lang-book">
      <div className="lang-page-header">
        <button type="button" className="hud-btn" onClick={onBack}>
          ← {t("back")}
        </button>
        <h2>{t("book")}</h2>
      </div>
      <div className="lang-coming-soon">
        <p>{t("book_coming_soon")}</p>
        <p className="muted">{t("book_hint")}</p>
      </div>
    </div>
  );
}