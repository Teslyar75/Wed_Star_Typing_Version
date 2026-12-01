/** Страница «Склад» (warehouse) — слова в ожидании изучения. */
import { t } from "../i18n";
import type { LanguageProfile, LanguageProgress } from "./types";

type Props = {
  lang: "de" | "fr" | "es" | "it";
  profile: LanguageProfile;
  progress: LanguageProgress;
  settings: LanguageProgress["settings"] | null;
  onDuck: (on: boolean) => void;
  onOpenScanner: (word: string) => void;
  onBack: () => void;
};

export default function LanguagesWarehousePage({ lang, profile, progress, settings, onDuck, onOpenScanner, onBack }: Props) {
  return (
    <div className="lang-warehouse" data-testid="lang-warehouse">
      <div className="lang-page-header">
        <button type="button" className="hud-btn" onClick={onBack}>
          ← {t("back")}
        </button>
        <h2>{t("warehouse")}</h2>
      </div>
      <div className="lang-coming-soon">
        <p>{t("warehouse_coming_soon")}</p>
        <p className="muted">{t("warehouse_hint")}</p>
      </div>
    </div>
  );
}