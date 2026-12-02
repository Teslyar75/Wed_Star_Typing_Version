/** Страница настроек языка. */
import { useState } from "react";
import { t } from "../i18n";
import type { LanguageProfile, LanguageProgress } from "./types";
import { postLanguageSettings } from "./api";

type Props = {
  lang: "de" | "fr" | "es" | "it";
  profile: LanguageProfile;
  progress: LanguageProgress;
  settings: LanguageProgress["settings"] | null;
  onChange: (settings: LanguageProgress["settings"]) => void;
  onBack: () => void;
};

export default function LanguagesSettingsPage({ lang, settings, onChange, onBack }: Props) {
  const [dailyGoal, setDailyGoal] = useState(settings?.daily_goal || 30);
  const [newPerDay, setNewPerDay] = useState(settings?.new_per_day || 20);
  const [reviewsPerDay, setReviewsPerDay] = useState(settings?.reviews_per_day || 50);
  const [autoplay, setAutoplay] = useState(settings?.autoplay === true);
  const [saving, setSaving] = useState(false);

  const handleSave = async () => {
    setSaving(true);
    try {
      const newSettings: LanguageProgress["settings"] = {
        daily_goal: dailyGoal,
        new_per_day: newPerDay,
        reviews_per_day: reviewsPerDay,
        session_len: settings?.session_len ?? 10,
        rate: settings?.rate ?? 0,
        speech_strictness: settings?.speech_strictness ?? "normal",
        gloss_lang: settings?.gloss_lang ?? "ui",
        autoplay: autoplay,
        asr: settings?.asr ?? true,
        self_assess: settings?.self_assess ?? true,
        reverse: settings?.reverse ?? false,
        show_tr: settings?.show_tr ?? false,
        xp_to_rank: settings?.xp_to_rank ?? true,
      };
      try {
        const saved = await postLanguageSettings(lang, newSettings);
        onChange(saved);
      } catch (e) {
        console.error(e);
        onChange(newSettings);
      }
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="lang-settings" data-testid="lang-settings">
      <div className="lang-page-header">
        <button type="button" className="hud-btn" onClick={onBack}>
          ← {t("back")}
        </button>
        <h2>{t("lang_settings")}</h2>
      </div>

      <div className="lang-settings-form">
        <fieldset className="lang-settings-section">
          <legend>{t("daily_limits")}</legend>
          <div className="lang-setting-row">
            <label>{t("daily_goal_xp")}</label>
            <input
              type="number"
              min="1"
              max="500"
              value={dailyGoal}
              onChange={(e) => setDailyGoal(Math.max(1, Math.min(500, Number(e.target.value) || 1)))}
              className="hud-input"
            />
          </div>
          <div className="lang-setting-row">
            <label>{t("new_per_day")}</label>
            <input
              type="number"
              min="0"
              max="200"
              value={newPerDay}
              onChange={(e) => setNewPerDay(Math.max(0, Math.min(200, Number(e.target.value) || 0)))}
              className="hud-input"
            />
          </div>
          <div className="lang-setting-row">
            <label>{t("reviews_per_day")}</label>
            <input
              type="number"
              min="0"
              max="500"
              value={reviewsPerDay}
              onChange={(e) => setReviewsPerDay(Math.max(0, Math.min(500, Number(e.target.value) || 0)))}
              className="hud-input"
            />
          </div>
        </fieldset>

        <fieldset className="lang-settings-section">
          <legend>{t("behavior")}</legend>
          <label className="lang-setting-toggle">
            <input
              type="checkbox"
              checked={autoplay}
              onChange={(e) => setAutoplay(e.target.checked)}
            />
            <span>{t("autoplay")}</span>
          </label>
        </fieldset>

        <div className="lang-settings-actions">
          <button type="button" className="hud-btn amber" onClick={handleSave} disabled={saving}>
            {saving ? t("saving") : t("save")}
          </button>
          <button type="button" className="hud-btn" onClick={onBack}>
            {t("cancel")}
          </button>
        </div>
      </div>
    </div>
  );
}