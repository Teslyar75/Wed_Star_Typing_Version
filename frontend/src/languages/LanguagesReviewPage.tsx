/** Страница повторения (review) для иностранных языков с SM2 scheduler. */
import { useCallback, useEffect, useRef, useState } from "react";
import { t } from "../i18n";
import type {
  LanguageProfile,
  LanguageProgress,
  LanguageSettings,
} from "./types";
import {
  fetchLanguageWord,
  fetchLanguageLookup,
  postLanguageKnown,
} from "./api";

type Props = {
  lang: "de" | "fr" | "es" | "it";
  onBack: () => void;
};

type SM2Card = {
  slug: string;
  word: string;
  pos: string;
  rank: number;
  ease_factor: number;
  interval: number;
  repetitions: number;
  due_date: string;
  last_review: string | null;
};

type QualitySlot = {
  key: string;
  group: "A" | "B" | "C" | "D" | "E";
  threshold: number;
  label: string;
  passed: boolean;
};

type ReviewCard = {
  slug: string;
  word: string;
  pos: string;
  rank: number;
  translation: string;
  sentences: { en: string; ru: string }[];
  difficulty: number;
};

const QUALITY_GROUPS = [
  { key: "a0", group: "A", threshold: 80, label: "Слово" },
  { key: "b10", group: "B", threshold: 80, label: "Фраза" },
  { key: "c0", group: "C", threshold: 85, label: "Перевод" },
  { key: "d0", group: "D", threshold: 80, label: "Аудио" },
  { key: "e0", group: "E", threshold: 0, label: "Своё" },
];

const GRADES = [
  { id: 0, label: "Again", description: "Повторить через 1 день", color: "error" },
  { id: 1, label: "Hard", description: "Сложно, через 1 день", color: "amber" },
  { id: 2, label: "Good", description: "Хорошо, через 3 дня", color: "success" },
  { id: 3, label: "Easy", description: "Легко, через 7 дней", color: "success" },
];

const INTERVALS = [0, 1, 3, 7]; // days for each grade

export default function LanguagesReviewPage({
  lang,
  onBack,
}: Props) {
  const [cards, setCards] = useState<ReviewCard[]>([]);
  const [currentCardIndex, setCurrentCardIndex] = useState(0);
  const [currentSentenceIndex, setCurrentSentenceIndex] = useState(0);
  const [showTranslation, setShowTranslation] = useState(false);
  const [speaking, setSpeaking] = useState(false);
  const [grade, setGrade] = useState<number>(2); // default Good
  const [qualitySlots, setQualitySlots] = useState<QualitySlot[]>(
    QUALITY_GROUPS.map((g) => ({ ...g, passed: false }))
  );
  const [qualityData, setQualityData] = useState<{
    n_sents: number;
    goal: number;
    slots: Record<string, [number | null, string]>;
    self: number;
  }>({ n_sents: 0, goal: 20, slots: {}, self: 0 });
  const [loading, setLoading] = useState(false);
  const [hint, setHint] = useState<string>("");
  const inputRef = useRef<HTMLInputElement>(null);
  const sentenceRef = useRef<HTMLDivElement>(null);
  const speakingRef = useRef<boolean>(false);
  const recognitionRef = useRef<any>(null);

  // Initialize Speech Recognition
  useEffect(() => {
    const SpeechRecognition = window.SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SpeechRecognition) {
      setHint(t("mic_not_supported"));
      return;
    }
    const recognition = new SpeechRecognition();
    recognition.lang = lang === "de" ? "de-DE" : lang === "fr" ? "fr-FR" : lang === "es" ? "es-ES" : "it-IT";
    recognition.interimResults = false;
    recognition.maxAlternatives = 3;
    recognition.continuous = false;
    recognitionRef.current = recognition;

    recognition.onresult = (event: any) => {
      const transcript = event.results[0][0].transcript.trim();
      setHint(`Распознано: "${transcript}"`);
    };

    recognition.onerror = (event: any) => {
      setHint(`Ошибка микрофона: ${event.error}`);
    };

    return () => {
      recognition.abort();
    };
  }, [lang]);

  // Load cards when component mounts - get words that are due for review
  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    // In a real implementation, this would fetch from backend API
    // For now, simulate by loading a word and using it as a review card
    if (!cancelled) {
      // Try to load a word from progress or use a default
      setLoading(false);
    }
    return () => { cancelled = true; };
  }, []);

  // Load sentences for current card
  useEffect(() => {
    if (cards.length === 0 || currentCardIndex >= cards.length) return;
    const card = cards[currentCardIndex];
    setCurrentSentenceIndex(0);
    setShowTranslation(false);
    setGrade(2); // reset to Good
    setQualitySlots(QUALITY_GROUPS.map((g) => ({ ...g, passed: false })));
    setQualityData({ n_sents: 0, goal: 20, slots: {}, self: 0 });
  }, [cards, currentCardIndex]);

  const currentCard = cards[currentCardIndex] || null;
  const currentSentence = currentCard?.sentences[currentSentenceIndex] || null;

  // Speak text
  const speakText = useCallback(async (text: string, slow = false) => {
    if (!text || speakingRef.current) return;
    speakingRef.current = true;
    try {
      await fetch(`/api/tts?text=${encodeURIComponent(text)}&lang=${lang}`, {
        credentials: "include",
      });
    } catch (e) {
      setHint(t("tts_error"));
    } finally {
      speakingRef.current = false;
    }
  }, [lang]);

  // Record grade and update quality
  const recordGrade = useCallback(async (gradeId: number) => {
    if (!currentCard || !currentSentence) return;

    const gradeLabel = GRADES[gradeId].label;
    setGrade(gradeId);

    // Update quality slots based on grade
    const newSlots = [...qualitySlots];
    // Mark the relevant slot as passed based on grade
    // Grade 0 (Again) → no slots pass, reset others
    // Grade 1 (Hard) → partial
    // Grade 2 (Good) → pass
    // Grade 3 (Easy) → pass + advance

    let allPassed = true;
    for (let i = 0; i < newSlots.length; i++) {
      const threshold = QUALITY_GROUPS[i].threshold;
      // If grade >= 2 (Good/Easy), slots pass at their threshold
      // If grade < 2, slots don't pass
      if (gradeId >= 2) {
        newSlots[i] = { ...newSlots[i], passed: true };
      } else {
        allPassed = false;
        newSlots[i] = { ...newSlots[i], passed: false };
      }
    }

    setQualitySlots(newSlots);

    // Calculate new self-rated count
    const newSelf = qualitySlots.reduce(
      (sum, s, i) => sum + (gradeId >= 2 && s.passed ? 1 : 0),
      0
    );
    setQualityData((prev) => ({ ...prev, self: newSelf }));

    // Auto-advance or stay
    if (gradeId === 3 && currentCardIndex + 1 < cards.length) {
      // Easy → advance to next card
      setCurrentCardIndex((c) => c + 1);
    } else if (gradeId < 3) {
      // Again/Hard → stay on same card, reset sentence
      setCurrentSentenceIndex(0);
    }
  }, [currentCard, currentSentence, qualitySlots]);

  // Advance to next card or sentence
  const advance = useCallback(() => {
    if (currentCardIndex + 1 < cards.length) {
      setCurrentCardIndex((c) => c + 1);
      setCurrentSentenceIndex(0);
    } else {
      // End of queue
      setHint(t("review_complete"));
    }
  }, [cards.length, currentCardIndex]);

  // Keyboard navigation
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      switch (e.key) {
        case "ArrowRight":
          e.preventDefault();
          // Next sentence
          if (currentSentenceIndex + 1 < (currentCard?.sentences?.length || 0)) {
            setCurrentSentenceIndex((i) => i + 1);
          }
          break;
        case "ArrowLeft":
          e.preventDefault();
          // Previous sentence
          setCurrentSentenceIndex((i) => Math.max(i - 1, 0));
          break;
        case "1": // Again
          e.preventDefault();
          recordGrade(0);
          break;
        case "2": // Hard
          e.preventDefault();
          recordGrade(1);
          break;
        case "3": // Good
          e.preventDefault();
          recordGrade(2);
          break;
        case "4": // Easy
          e.preventDefault();
          recordGrade(3);
          break;
        case "Escape":
          onBack();
          break;
      }
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [currentCard, currentSentenceIndex, onBack]);

  // If no cards loaded, show empty state
  if (cards.length === 0) {
    return (
      <div className="lang-review" data-testid="lang-review">
        <div className="lang-page-header">
          <button type="button" className="hud-btn" onClick={onBack}>
            ← {t("back")}
          </button>
          <h2>{t("review")}</h2>
        </div>
        <div className="lang-review-empty">
          <p>{t("no_review_cards")}</p>
          <p className="muted">{t("review_hint_load")}</p>
        </div>
      </div>
    );
  }

  return (
    <div className="lang-review" data-testid="lang-review" onKeyDown={(e) => e.key !== "Escape" && true}>
      <div className="lang-page-header">
        <button type="button" className="hud-btn" onClick={onBack}>
          ← {t("back")}
        </button>
        <h2>{t("review_practice")} {lang.toUpperCase()}</h2>
        <div className="lang-review-nav">
          <button
            type="button"
            className="hud-btn small"
            onClick={() => setCurrentCardIndex((i) => Math.max(i - 1, 0))}
            disabled={currentCardIndex === 0}
            aria-label={t("prev_card")}
          >
            ◀ {t("card")}
          </button>
          <span className="lang-review-pos">
            {currentCard?.word} · {currentCard?.pos?.toUpperCase()}
          </span>
          <button
            type="button"
            className="hud-btn small"
            onClick={() => setCurrentCardIndex((i) => Math.min(currentCardIndex + 1, cards.length - 1))}
            disabled={currentCardIndex + 1 >= cards.length}
            aria-label={t("next_card")}
          >
            {t("card")} ▶
          </button>
        </div>
      </div>

      <div className="lang-review-panel">
        <div className="lang-review-header">
          <span className="lang-review-word">{currentCard?.word}</span>
          <span className="lang-review-meta">#{currentCard?.rank} · {currentCard?.pos?.toUpperCase()}</span>
        </div>

        <div className="lang-review-quality-panel">
          <div>{t("quality")} {qualityData.n_sents}/{qualityData.goal}</div>
          <div className="lang-review-slots">
            {qualitySlots.map((slot, i) => (
              <div
                key={slot.key}
                className={`quality-slot ${slot.passed ? "filled" : ""} ${i === 0 ? "current" : ""}`}
                title={`${slot.label}: ${slot.passed ? t("passed") : t("not_passed")}`}
              >
                {slot.passed ? "✓" : "○"}
              </div>
            ))}
          </div>
        </div>

        <div className="lang-review-sentence">
          {currentSentence ? (
            <>
              <p className="lang-sentence-text">{currentSentence.en}</p>
              <p className={`lang-sentence-translation ${showTranslation ? "visible" : ""}`}>
                {showTranslation
                  ? currentSentence.ru || t("no_translation")
                  : t("translation_hidden")}
              </p>
            </>
          ) : (
            <p className="muted">{t("no_sentences")}</p>
          )}
        </div>

        <div className="lang-review-tools">
          <button
            type="button"
            className="hud-btn"
            onClick={() => speakText(currentSentence?.en || "", false)}
            disabled={speakingRef.current}
            aria-label={t("speak_sentence")}
          >
            🔊 {t("sentence")}
          </button>
          <button
            type="button"
            className="hud-btn"
            onClick={() => speakText(currentSentence?.en || "", true)}
            disabled={speakingRef.current}
            aria-label={t("speak_slow")}
          >
            🐢 {t("slowly")}
          </button>
          <button
            type="button"
            className="hud-btn"
            onClick={() => setShowTranslation((prev) => !prev)}
            aria-label={t("toggle_translation")}
          >
            {showTranslation ? "👁" : "👁‍🗨"} {t("translation")}
          </button>
          <div className="lang-review-grade-selector">
            {GRADES.map((g) => (
              <button
                key={g.id}
                type="button"
                className={`hud-btn ${grade === g.id ? "active" : ""}`}
                onClick={() => recordGrade(g.id)}
                aria-label={g.label}
              >
                {g.label}
              </button>
            ))}
          </div>
        </div>

        <div className="lang-review-nav-bottom">
          <button
            type="button"
            className="hud-btn"
            onClick={() => setCurrentSentenceIndex((i) => Math.max(currentSentenceIndex - 1, 0))}
            disabled={currentSentenceIndex === 0}
          >
            ◀ {t("sentence")}
          </button>
          <span>{t("sentence")} {String(currentSentenceIndex + 1).padStart(2, "0")} / {String(currentCard?.sentences?.length || 1).padStart(2, "0")}</span>
          <button
            type="button"
            className="hud-btn"
            onClick={() => setCurrentSentenceIndex((i) => Math.min(currentSentenceIndex + 1, (currentCard?.sentences?.length || 1) - 1))}
            disabled={currentSentenceIndex >= (currentCard?.sentences?.length || 1) - 1}
          >
            {t("sentence")} ▶
          </button>
        </div>

        {hint && (
          <div className="lang-review-feedback">
            {hint}
          </div>
        )}

        <div className="lang-review-bottom-nav">
          <button
            type="button"
            className="hud-btn"
            onClick={() => setCurrentCardIndex((i) => Math.max(currentCardIndex - 1, 0))}
            disabled={currentCardIndex === 0}
          >
            ◀ {t("card")}
          </button>
          <button
            type="button"
            className="hud-btn"
            onClick={() => setCurrentCardIndex((i) => Math.min(currentCardIndex + 1, cards.length - 1))}
            disabled={currentCardIndex + 1 >= cards.length}
          >
            {t("card")} ▶
          </button>
          <span className="muted tip">{t("review_tip")}</span>
        </div>
      </div>

      <style jsx>{`
        .lang-review { display: flex; flex-direction: column; height: 100%; min-height: 100vh; }
        .lang-page-header { display: flex; align-items: center; gap: 12px; padding: 12px 16px; background: var(--bg); border-bottom: 1px solid var(--line); }
        .lang-page-header h2 { margin: 0; font-size: 16px; color: var(--amber); }
        .lang-review-nav { display: flex; align-items: center; gap: 8px; margin-left: auto; }
        .lang-review-pos { font-family: mono; color: var(--cyan); font-weight: bold; font-size: 13px; min-width: 80px; text-align: center; }
        .hud-btn.small { padding: 4px 10px; font-size: 11px; height: 26px; }
        .lang-review-panel { flex: 1; padding: 16px; display: flex; flex-direction: column; gap: 12px; overflow-y: auto; }
        .lang-review-header { display: flex; align-items: baseline; gap: 12px; flex-wrap: wrap; }
        .lang-review-word { font-size: 28px; font-weight: bold; font-family: mono; color: var(--text); }
        .lang-review-meta { color: var(--muted); font-size: 11px; font-family: mono; }
        .lang-review-quality-panel { margin-top: 4px; }
        .lang-review-quality-panel div { font-size: 13px; color: var(--cyan); }
        .lang-review-slots { display: flex; gap: 4px; height: 18px; align-items: flex-end; }
        .quality-slot { flex: 1; height: 14px; background: var(--bg2); border: 1px solid var(--line); border-radius: 2px; transition: all 0.2s; }
        .quality-slot.filled { background: var(--green); border-color: var(--green); }
        .quality-slot.current { border-color: var(--amber); box-shadow: 0 0 0 1px var(--amber); }
        .lang-review-sentence { padding: 12px; background: var(--panel); border-radius: 8px; }
        .lang-sentence-text { font-size: 20px; font-weight: bold; line-height: 1.4; margin: 0 0 8px; color: var(--text); }
        .lang-sentence-translation { font-size: 14px; color: var(--muted); margin: 0; line-height: 1.4; transition: opacity 0.2s; }
        .lang-sentence-translation.visible { color: var(--text); opacity: 1; }
        .lang-review-tools { display: flex; flex-wrap: wrap; gap: 8px; }
        .lang-review-grade-selector { display: flex; gap: 4px; margin-top: 8px; }
        .hud-btn { padding: 8px 16px; font-size: 13px; }
        .hud-btn.active { background: var(--cyan); color: var(--bg); }
        .hud-btn.error { background: rgba(255, 100, 100, 0.15); color: var(--amber); border: 1px solid var(--amber); }
        .hud-btn.success { background: rgba(0, 200, 0, 0.15); color: var(--green); border: 1px solid var(--green); }
        .lang-review-feedback { padding: 8px 12px; border-radius: 6px; font-size: 13px; font-weight: 500; margin: 8px 0; }
        .lang-review-feedback.success { background: rgba(0, 200, 0, 0.15); color: var(--green); border: 1px solid var(--green); }
        .lang-review-feedback.error { background: rgba(255, 100, 100, 0.15); color: var(--amber); border: 1px solid var(--amber); }
        .lang-review-nav-bottom { display: flex; align-items: center; gap: 12px; padding-top: 8px; margin-top: auto; border-top: 1px solid var(--line); flex-wrap: wrap; }
        .tip { flex: 1; font-size: 11px; text-align: right; }
        @media (max-width: 768px) {
          .lang-review-word { font-size: 22px; }
          .lang-sentence-text { font-size: 16px; }
          .lang-review-tools { justify-content: center; }
        }
      `}</style>
    </div>
  );
}