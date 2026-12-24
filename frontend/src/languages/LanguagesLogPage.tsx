/** Страница «Журнал» (log) — история изучения. */
import { LanguageAchievements } from "../achievements/AchievementGrid";
import { t } from "../i18n";
import StudyLine from "../journal/StudyLine";
import type { LangCode, LanguageProfile, LanguageProgress  } from "./types";

type Props = {
  lang: LangCode;
  profile: LanguageProfile;
  progress: LanguageProgress;
  onReviewMistakes: () => void;
  onOpenWord: (w: string) => void;
  onBack: () => void;
};

export default function LanguagesLogPage({
  lang,
  progress,
  onReviewMistakes,
  onOpenWord,
  onBack,
}: Props) {
  const attempts = progress.attempts || [];

  return (
    <div className="lang-log" data-testid="lang-log">
      <div className="lang-page-header">
        <button type="button" className="hud-btn" onClick={onBack}>
          ← {t("back")}
        </button>
        <h2>{t("lang_log")}</h2>
      </div>

      <div className="lang-page-info">
        <span className="muted">
          {t("en_acc_answers").replace("{0}", String(attempts.length))}
        </span>
      </div>

      <StudyLine lang={lang} />
      <LanguageAchievements lang={lang} />

      <ul className="lang-words-list">
        {attempts.map((a, i) => {
          const d = new Date(a.ts * 1000);
          const when = `${String(d.getDate()).padStart(2, "0")}.${String(d.getMonth() + 1).padStart(2, "0")} ${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
          const ok = !!a.correct;
          return (
            <li key={`${a.ts}-${i}`} className="lang-word-card">
              <div className="lang-word-main">
                <div className="lang-word-text">
                  <strong className="lang-word-lemma">{ok ? "✓" : "✗"}</strong>
                </div>
                <div className="lang-word-actions">
                  <button type="button" className="hud-btn" onClick={() => onOpenWord(a.slug)}>
                    {t("scan")}
                  </button>
                </div>
              </div>
              <div className="muted lang-word-translation">
                {when} · {a.mode} · {a.slug}
              </div>
            </li>
          );
        })}
        {!attempts.length ? <li className="muted">{t("en_log_empty")}</li> : null}
      </ul>

      <button type="button" className="hud-btn amber" onClick={onReviewMistakes}>
        {t("en_repeat_mistakes")}
      </button>
    </div>
  );
}
