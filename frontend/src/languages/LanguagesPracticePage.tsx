/** Страница практики (миссии) для иностранных языков. */
import { useEffect, useRef, useState } from "react";
import { t } from "../i18n";
import type { LanguageProfile, LanguageProgress } from "./types";

type Mission = {
  id: number;
  slug: string;
  type: "choice" | "fill" | "reorder" | "transform";
  prompt: string;
  options: string[];
  answer: string[];
  why: string;
};

type Props = {
  lang: "de" | "fr" | "es" | "it";
  profile: LanguageProfile;
  progress: LanguageProgress;
  settings: LanguageProgress["settings"] | null;
  _onDuck: (on: boolean) => void;
  defaultLen: number;
  defaultSet?: string;
  defaultMode?: "random" | "speaking" | "reading" | "questions";
  defaultSource?: string;
  listId?: number;
  single?: string;
  autoStart?: boolean;
  onOpenWord: (word: string) => void;
  onExitHub: () => void;
};

export default function LanguagesPracticePage({
  lang,
  profile,
  progress,
  settings,
  _onDuck,
  defaultLen,
  defaultSet,
  defaultMode,
  defaultSource,
  listId,
  single,
  autoStart,
  onOpenWord,
  onExitHub,
}: Props) {
  const [missions, setMissions] = useState<Mission[]>([]);
  const [currentIndex, setCurrentIndex] = useState(0);
  const [answers, setAnswers] = useState<Record<number, { given: string; correct: boolean }>>({});
  const [source, setSource] = useState(defaultSource || "set");
  const [length, setLength] = useState(defaultLen);
  const [loading, setLoading] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  const loadMissions = async () => {
    setLoading(true);
    try {
      // TODO: реализовать вызов API для генерации миссий
      // Пока используем заглушку
      setMissions([
        {
          id: 1,
          slug: "test-1",
          type: "choice",
          prompt: t("translate_word"),
          options: ["Option 1", "Option 2", "Option 3"],
          answer: ["Option 1"],
          why: "Explanation",
        },
      ]);
    } catch (e) {
      console.error(e);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadMissions();
  }, [source, length, defaultSet, listId, single]);

  const currentMission = missions[currentIndex];
  const currentAnswer = answers[currentIndex];
  const isAnswered = !!currentAnswer;

  const handleAnswer = (given: string) => {
    if (isAnswered) return;
    const correct = currentMission?.answer.some((a) => a.toLowerCase().trim() === given.toLowerCase().trim()) ?? false;
    setAnswers((prev) => ({ ...prev, [currentIndex]: { given, correct } }));
    // TODO: отправить результат на сервер
  };

  const nextMission = () => {
    if (currentIndex < missions.length - 1) {
      setCurrentIndex((i) => i + 1);
    } else {
      // Завершено
      onExitHub();
    }
  };

  const prevMission = () => {
    if (currentIndex > 0) {
      setCurrentIndex((i) => i - 1);
    }
  };

  if (!missions.length && !loading) {
    return (
      <div className="lang-practice empty">
        <button type="button" className="hud-btn" onClick={onExitHub}>
          ← {t("back")}
        </button>
        <p className="muted">{t("no_missions")}</p>
      </div>
    );
  }

  return (
    <div className="lang-practice" data-testid="lang-practice">
      <div className="lang-practice-header">
        <button type="button" className="hud-btn" onClick={onExitHub}>
          ← {t("back")}
        </button>
        <h2>{t("practice")}</h2>
        <div className="lang-practice-controls">
          <select
            value={source}
            onChange={(e) => setSource(e.target.value)}
            className="hud-select"
          >
            <option value="set">{t("source_set")}</option>
            <option value="due">{t("source_due")}</option>
            <option value="mistakes">{t("source_mistakes")}</option>
          </select>
          <select
            value={length}
            onChange={(e) => setLength(Number(e.target.value))}
            className="hud-select"
          >
            {[5, 10, 20].map((n) => (
              <option key={n} value={n}>
                {n} {t("questions")}
              </option>
            ))}
          </select>
          <button type="button" className="hud-btn" onClick={loadMissions}>
            {t("refresh")}
          </button>
        </div>
      </div>

      {loading ? (
        <div className="lang-loading">{t("loading")}…</div>
      ) : (
        <>
          <div className="lang-mission-nav">
            <button type="button" className="hud-btn" onClick={prevMission} disabled={currentIndex === 0}>
              ◀ {t("prev")}
            </button>
            <span className="lang-mission-counter">
              {t("mission_of").replace("{0}", String(currentIndex + 1)).replace("{1}", String(missions.length))}
            </span>
            <button type="button" className="hud-btn" onClick={nextMission} disabled={currentIndex >= missions.length - 1}>
              {t("next")} ▶
            </button>
          </div>

          {currentMission && (
            <div className="lang-mission-card">
              <div className="lang-mission-prompt">{currentMission.prompt}</div>

              {currentMission.type === "choice" && currentMission.options.length > 0 ? (
                <div className="lang-mission-options">
                  {currentMission.options.map((opt, i) => (
                    <button
                      key={i}
                      type="button"
                      className={`hud-btn lang-option ${isAnswered ? (currentAnswer?.given === opt ? (currentAnswer.correct ? "correct" : "wrong") : "") : ""}`}
                      onClick={() => handleAnswer(opt)}
                      disabled={isAnswered}
                    >
                      {opt}
                    </button>
                  ))}
                </div>
              ) : (
                <div className="lang-mission-input">
                  <input
                    ref={inputRef}
                    type="text"
                    onKeyDown={(e) => e.key === "Enter" && handleAnswer(e.currentTarget.value)}
                    placeholder={t("type_answer")}
                    autoFocus
                    disabled={isAnswered}
                  />
                  <button type="button" className="hud-btn" onClick={() => inputRef.current && handleAnswer(inputRef.current.value)} disabled={isAnswered}>
                    {t("check")}
                  </button>
                </div>
              )}

              {isAnswered && (
                <div className={`lang-mission-feedback ${currentAnswer.correct ? "correct" : "wrong"}`}>
                  <div className="lang-feedback-result">
                    {currentAnswer.correct ? t("correct") : t("wrong")}
                  </div>
                  <div className="lang-feedback-given">
                    {t("your_answer").replace("{0}", currentAnswer.given || "—")}
                  </div>
                  {!currentAnswer.correct && currentMission.answer[0] && (
                    <div className="lang-feedback-correct">
                      {t("correct_answer").replace("{0}", currentMission.answer[0])}
                    </div>
                  )}
                  {currentMission.why && (
                    <div className="lang-feedback-why">{currentMission.why}</div>
                  )}
                </div>
              )}

              {isAnswered && (
                <div className="lang-mission-actions">
                  <button type="button" className="hud-btn" onClick={() => onOpenWord(currentMission.slug)}>
                    {t("scan_word")}
                  </button>
                  <button type="button" className="hud-btn" onClick={nextMission} disabled={currentIndex >= missions.length - 1}>
                    {currentIndex >= missions.length - 1 ? t("finish") : t("next")}
                  </button>
                </div>
              )}
            </div>
          )}
        </>
      )}
    </div>
  );
}