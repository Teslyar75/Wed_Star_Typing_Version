/** Страница чтения вслух для иностранных языков (DE/FR/ES/IT). */
import { useCallback, useEffect, useRef, useState } from "react";
import { t } from "../i18n";
import type { LangCode,
  LanguageProfile,
  LanguageProgress,
  LanguageSettings,
 } from "./types";
import {
  fetchReadingQueue,
  fetchReadingSentences,
  postReadingRecord,
} from "./api";
import { speakText } from "../english/speak";
import { speechRecognitionCtor, type LangRecognition, type LangRecognitionEvent } from "./speech";

type Props = {
  lang: LangCode;
  profile: LanguageProfile;
  progress: LanguageProgress;
  settings: LanguageSettings | null;
  onBack: () => void;
};

type ReadingQueueItem = {
  index: number;
  slug: string;
  word: string;
  pos: string;
  rank: number;
  sentences_total: number;
  quality_filled: number;
  quality_goal: number;
  mark: string;
};

type ReadingSentence = {
  index: number;
  text: string;
  translation: string;
  quality_done: boolean;
};

type ReadingSentencesData = {
  slug: string;
  word: string;
  pos: string;
  rank: number;
  translation: string;
  sentences: ReadingSentence[];
  quality_filled: number;
  quality_goal: number;
  next_unread_sentence?: number;
};

const PASS_THRESHOLD = 80;
const AUTO_ADVANCE_MS = 900;

export default function LanguagesReadingPage({
  lang,
  profile,
  onBack,
}: Props) {
  const [queue, setQueue] = useState<ReadingQueueItem[]>([]);
  const [cardIndex, setCardIndex] = useState(0);
  const [sentenceIndex, setSentenceIndex] = useState(0);
  const [sentencesData, setSentencesData] = useState<ReadingSentencesData | null>(null);
  const [showTranslation, setShowTranslation] = useState(false);
  const [speaking, setSpeaking] = useState(false);
  const [feedback, setFeedback] = useState<{ text: string; type: "success" | "error" | "info" } | null>(null);
  const [qualitySlots, setQualitySlots] = useState<{ filled: number; goal: number }>({ filled: 0, goal: 0 });
  const autoAdvanceRef = useRef<number | null>(null);
  const speechRecognitionRef = useRef<LangRecognition | null>(null);

  // Load reading queue on mount
  useEffect(() => {
    let cancelled = false;
    fetchReadingQueue(lang)
      .then((data) => {
        if (!cancelled) {
          setQueue(data.items);
          if (data.items.length > 0) {
            setCardIndex(data.items.findIndex((c) => c.mark === "·") >= 0
              ? data.items.findIndex((c) => c.mark === "·")
              : 0);
          }
        }
      })
      .catch(console.error);
    return () => { cancelled = true; };
  }, [lang]);

  // Load sentences when card changes
  useEffect(() => {
    if (!queue.length || cardIndex >= queue.length) return;
    const slug = queue[cardIndex].slug;
    setSentenceIndex(0);
    setShowTranslation(false);
    setFeedback(null);
    fetchReadingSentences(lang, slug)
      .then((data) => {
        setSentencesData(data);
        setQualitySlots({ filled: data.quality_filled, goal: data.quality_goal });
        setSentenceIndex(data.next_unread_sentence ?? 0);
      })
      .catch(console.error);
  }, [queue, cardIndex, lang]);

  // Initialize Speech Recognition
  useEffect(() => {
    const SpeechRecognition = speechRecognitionCtor();
    if (!SpeechRecognition) {
      setFeedback({ text: t("mic_not_supported"), type: "error" });
      return;
    }
    const recognition = new SpeechRecognition();
    recognition.lang = { de: "de-DE", fr: "fr-FR", es: "es-ES", it: "it-IT", en: "en-US" }[lang];
    recognition.interimResults = false;
    recognition.maxAlternatives = 3;
    recognition.continuous = false;
    speechRecognitionRef.current = recognition;
    return () => { recognition.abort(); };
  }, [lang]);

  const currentCard = queue[cardIndex] || null;
  const currentSentence = sentencesData?.sentences[sentenceIndex] || null;
  const totalSentences = sentencesData?.sentences.length || 0;

  const cancelAutoAdvance = useCallback(() => {
    if (autoAdvanceRef.current !== null) {
      clearTimeout(autoAdvanceRef.current);
      autoAdvanceRef.current = null;
    }
  }, []);

  const speakSentence = useCallback(async (slow: boolean) => {
    if (!currentSentence) return;
    setSpeaking(true);
    try {
      await speakText(currentSentence.text, lang, slow ? 0.7 : 1.0);
    } catch {
      setFeedback({ text: t("tts_error"), type: "error" });
    } finally {
      setSpeaking(false);
    }
  }, [currentSentence, lang]);

  const startListening = useCallback(() => {
    const recognition = speechRecognitionRef.current;
    if (!recognition || !currentSentence) return;

    cancelAutoAdvance();
    setFeedback({ text: t("listening_active"), type: "info" });
    recognition.start();
  }, [currentSentence, cancelAutoAdvance]);

  const handleSpeechResult = useCallback(async (event: LangRecognitionEvent) => {
    if (!currentSentence || !sentencesData) return;

    const alts: string[] = [];
    for (let i = 0; i < event.results[0].length; i++) {
      alts.push(event.results[0][i].transcript);
    }

    // Simple local estimate (shown while the server scores with the desktop engine).
    const target = currentSentence.text.trim();
    let bestScore = 0;

    for (const heard of alts) {
      const heardWords = heard.toLowerCase().split(/\s+/).filter(Boolean);
      const targetWords = target.toLowerCase().split(/\s+/).filter(Boolean);
      let matches = 0;
      for (const hw of heardWords) {
        if (targetWords.includes(hw)) matches++;
      }
      const score = targetWords.length > 0 ? Math.round((matches / targetWords.length) * 100) : 0;
      if (score > bestScore) bestScore = score;
    }

    // Record the reading attempt; the server re-scores `alternatives` with the
    // same rules as the desktop (stamina.english.textutil.score_sentence).
    try {
      const result = await postReadingRecord(lang, {
        slug: sentencesData.slug,
        score: bestScore,
        sentence_index: sentenceIndex,
        total_sentences: totalSentences,
        self_rated: false,
        alternatives: alts,
      });
      const score = result.score ?? bestScore;
      const accepted = result.result === "ok" || result.result === "self" || result.result === "filled";

      if (!accepted) {
        setFeedback({
          text: `${t("match_score").replace("{0}", String(score)).replace("{1}", String(PASS_THRESHOLD))} — ${t("try_again")}`,
          type: "error",
        });
        return;
      }

      setFeedback({
        text: accepted && result.result === "ok"
          ? `${t("pass_score").replace("{0}", String(score))} · ${t("quality_slot_plus")}`
          : `${t("self_assessment_recorded")} · ${t("quality_slot_plus")}`,
        type: "success",
      });

      // Refresh quality
      const updated = await fetchReadingSentences(lang, sentencesData.slug);
      setSentencesData(updated);
      setQualitySlots({ filled: updated.quality_filled, goal: updated.quality_goal });

      // Update queue item
      setQueue((prev) => prev.map((item, i) =>
        i === cardIndex
          ? { ...item, quality_filled: updated.quality_filled, mark: updated.quality_filled >= updated.quality_goal ? "✓" : "·" }
          : item
      ));

      // Auto-advance: first to the sentence the server names as unread, else next
      // unclosed sentence, else the next card.
      cancelAutoAdvance();
      autoAdvanceRef.current = window.setTimeout(() => {
        autoAdvanceRef.current = null;
        advanceToNext(updated);
      }, AUTO_ADVANCE_MS);
    } catch {
      setFeedback({ text: t("record_error"), type: "error" });
    }
  }, [lang, currentSentence, sentenceIndex, totalSentences, sentencesData, cardIndex, cancelAutoAdvance]);

  const advanceToNext = useCallback((data?: ReadingSentencesData) => {
    const cur = data ?? sentencesData;
    if (!cur) return;
    const filled = data?.quality_filled ?? qualitySlots.filled;
    const goal = data?.quality_goal ?? qualitySlots.goal;

    // Как на десктопе: пока карточка не закрыта — к первой недокрытой фразе.
    if (filled < goal && data?.next_unread_sentence !== undefined) {
      setSentenceIndex(data.next_unread_sentence);
      setShowTranslation(false);
      setFeedback(null);
      return;
    }

    if (cardIndex + 1 < queue.length) {
      setCardIndex(cardIndex + 1);
    }
  }, [sentencesData, qualitySlots, cardIndex, queue.length]);

  const moveCard = useCallback((delta: number) => {
    if (!queue.length) return;
    const newIndex = cardIndex + delta;
    if (newIndex < 0 || newIndex >= queue.length) return;
    cancelAutoAdvance();
    setCardIndex(newIndex);
  }, [queue.length, cardIndex, cancelAutoAdvance]);

  const stepSentence = useCallback((delta: number) => {
    if (!sentencesData) return;
    const newIndex = (sentenceIndex + delta + totalSentences) % totalSentences;
    cancelAutoAdvance();
    setSentenceIndex(newIndex);
    setShowTranslation(false);
    setFeedback(null);
  }, [sentencesData, sentenceIndex, totalSentences, cancelAutoAdvance]);

  const toggleTranslation = useCallback(() => {
    setShowTranslation((prev) => !prev);
  }, []);

  const handleKeyDown = useCallback((e: React.KeyboardEvent) => {
    switch (e.key) {
      case "ArrowLeft":
        e.preventDefault();
        moveCard(-1);
        break;
      case "ArrowRight":
        e.preventDefault();
        moveCard(1);
        break;
      case "ArrowUp":
        e.preventDefault();
        stepSentence(-1);
        break;
      case "ArrowDown":
        e.preventDefault();
        stepSentence(1);
        break;
      case "Escape":
        e.preventDefault();
        onBack();
        break;
      case " ":
        if (e.target === document.body || e.target instanceof HTMLButtonElement === false) {
          e.preventDefault();
          startListening();
        }
        break;
    }
  }, [moveCard, stepSentence, onBack, startListening]);

  // Attach global keydown listener
  useEffect(() => {
    window.addEventListener("keydown", handleKeyDown as unknown as EventListener);
    return () => window.removeEventListener("keydown", handleKeyDown as unknown as EventListener);
  }, [handleKeyDown]);

  // Speech recognition handlers
  useEffect(() => {
    const recognition = speechRecognitionRef.current;
    if (!recognition) return;

    recognition.onresult = handleSpeechResult;
    recognition.onerror = (event) => {
      if (event.error !== "no-speech") {
        setFeedback({ text: `${t("mic_error")}: ${event.error}`, type: "error" });
      }
    };
    recognition.onend = () => {
      // Recognition ended
    };
  }, [handleSpeechResult]);

  if (!queue.length) {
    return (
      <div className="lang-reading" data-testid="lang-reading">
        <div className="lang-page-header">
          <button type="button" className="hud-btn" onClick={onBack}>
            ← {t("back")}
          </button>
          <h2>{t("lang_reading")}</h2>
        </div>
        <div className="lang-reading-empty">
          <p>{t("no_reading_cards")}</p>
          <p className="muted">{t("reading_hint")}</p>
        </div>
      </div>
    );
  }

  return (
    <div className="lang-reading" data-testid="lang-reading" onKeyDown={handleKeyDown}>
      <div className="lang-page-header">
        <button type="button" className="hud-btn" onClick={onBack}>
          ← {t("back")}
        </button>
        <h2>{t("reading_practice")} {profile.flag}</h2>
        <div className="lang-reading-nav">
          <button
            type="button"
            className="hud-btn small"
            onClick={() => moveCard(-1)}
            disabled={cardIndex === 0}
            aria-label={t("prev_card")}
          >
            ◀ {t("card")}
          </button>
          <span className="lang-reading-pos">
            {currentCard?.mark} {cardIndex + 1} / {queue.length}
          </span>
          <button
            type="button"
            className="hud-btn small"
            onClick={() => moveCard(1)}
            disabled={cardIndex + 1 >= queue.length}
            aria-label={t("next_card")}
          >
            {t("card")} ▶
          </button>
        </div>
      </div>

      <div className="lang-reading-panel">
        <div className="lang-reading-header">
          <span className="lang-reading-word">{currentCard?.word}</span>
          <span className="lang-reading-meta">#{currentCard?.rank} · {currentCard?.pos?.toUpperCase()}</span>
          <span className="lang-reading-quality">
            {t("quality")} {qualitySlots.filled}/{qualitySlots.goal}
          </span>
        </div>

        <div className="lang-reading-gloss">
          {sentencesData?.translation || t("no_translation")}
        </div>

        <div className="lang-reading-slots" data-testid="quality-slots">
          {Array.from({ length: qualitySlots.goal }, (_, i) => (
            <div
              key={i}
              className={`quality-slot ${i < qualitySlots.filled ? "filled" : ""} ${i === qualitySlots.filled ? "current" : ""}`}
              title={`${t("slot")} ${i + 1}`}
            />
          ))}
        </div>

        <div className="lang-reading-sentence-nav">
          <span>{t("sentence")} {String(sentenceIndex + 1).padStart(2, "0")} / {String(totalSentences).padStart(2, "0")}</span>
        </div>

        <div className="lang-reading-sentence">
          {currentSentence ? (
            <>
              <p className="lang-sentence-text">{currentSentence.text}</p>
              <p className={`lang-sentence-translation ${showTranslation ? "visible" : ""}`}>
                {showTranslation
                  ? currentSentence.translation || t("no_translation")
                  : t("translation_hidden")}
              </p>
            </>
          ) : (
            <p className="muted">{t("no_sentences")}</p>
          )}
        </div>

        <div className="lang-reading-tools">
          <button
            type="button"
            className="hud-btn"
            onClick={() => speakSentence(false)}
            disabled={speaking}
            aria-label={t("speak_sentence")}
          >
            🔊 {t("sentence")}
          </button>
          <button
            type="button"
            className="hud-btn"
            onClick={() => speakSentence(true)}
            disabled={speaking}
            aria-label={t("speak_slow")}
          >
            🐢 {t("slowly")}
          </button>
          <button
            type="button"
            className="hud-btn"
            onClick={toggleTranslation}
            aria-label={t("toggle_translation")}
          >
            {showTranslation ? "👁" : "👁‍🗨"} {t("translation")}
          </button>
          <button
            type="button"
            className="hud-btn"
            onClick={() => stepSentence(-1)}
            disabled={!sentencesData}
            aria-label={t("prev_sentence")}
          >
            ◀ {t("sentence")}
          </button>
          <button
            type="button"
            className="hud-btn"
            onClick={() => stepSentence(1)}
            disabled={!sentencesData}
            aria-label={t("next_sentence")}
          >
            {t("sentence")} ▶
          </button>
        </div>

        <div className="lang-reading-mic">
          <button
            type="button"
            className={`hud-btn mic-btn ${speaking ? "speaking" : ""}`}
            onClick={startListening}
            disabled={speaking || !currentSentence}
            aria-label={t("start_listening")}
          >
            🎤 {speaking ? t("listening_active") : t("read_aloud")}
          </button>
        </div>

        {feedback && (
          <div className={`lang-reading-feedback ${feedback.type}`}>
            {feedback.text}
          </div>
        )}

        <div className="lang-reading-bottom-nav">
          <button
            type="button"
            className="hud-btn"
            onClick={() => moveCard(-1)}
            disabled={cardIndex === 0}
          >
            ◀ {t("card")}
          </button>
          <button
            type="button"
            className="hud-btn"
            onClick={() => moveCard(1)}
            disabled={cardIndex + 1 >= queue.length}
          >
            {t("card")} ▶
          </button>
          <span className="muted tip">{t("reading_tip")}</span>
        </div>
      </div>

      <style>{`
        .lang-reading { display: flex; flex-direction: column; height: 100%; min-height: 100vh; }
        .lang-page-header { display: flex; align-items: center; gap: 12px; padding: 12px 16px; background: var(--bg); border-bottom: 1px solid var(--line); }
        .lang-page-header h2 { margin: 0; font-size: 16px; color: var(--amber); }
        .lang-reading-nav { display: flex; align-items: center; gap: 8px; margin-left: auto; }
        .lang-reading-pos { font-family: mono; color: var(--cyan); font-weight: bold; font-size: 13px; min-width: 80px; text-align: center; }
        .hud-btn.small { padding: 4px 10px; font-size: 11px; height: 26px; }
        .lang-reading-panel { flex: 1; padding: 16px; display: flex; flex-direction: column; gap: 12px; overflow-y: auto; }
        .lang-reading-header { display: flex; align-items: baseline; gap: 12px; flex-wrap: wrap; }
        .lang-reading-word { font-size: 28px; font-weight: bold; font-family: mono; color: var(--text); }
        .lang-reading-meta { color: var(--muted); font-size: 11px; font-family: mono; }
        .lang-reading-quality { color: var(--cyan); font-size: 13px; font-weight: bold; margin-left: auto; }
        .lang-reading-gloss { font-size: 16px; font-weight: bold; color: var(--amber); }
        .lang-reading-slots { display: flex; gap: 4px; height: 18px; align-items: flex-end; }
        .quality-slot { flex: 1; height: 14px; background: var(--bg2); border: 1px solid var(--line); border-radius: 2px; transition: all 0.2s; }
        .quality-slot.filled { background: var(--green); border-color: var(--green); }
        .quality-slot.current { border-color: var(--amber); box-shadow: 0 0 0 1px var(--amber); }
        .lang-reading-sentence-nav { font-family: mono; color: var(--muted); font-size: 11px; font-weight: bold; }
        .lang-reading-sentence { padding: 12px; background: var(--panel); border-radius: 8px; }
        .lang-sentence-text { font-size: 20px; font-weight: bold; line-height: 1.4; margin: 0 0 8px; color: var(--text); }
        .lang-sentence-translation { font-size: 14px; color: var(--muted); margin: 0; line-height: 1.4; transition: opacity 0.2s; }
        .lang-sentence-translation.visible { color: var(--text); opacity: 1; }
        .lang-reading-tools { display: flex; flex-wrap: wrap; gap: 8px; }
        .lang-reading-mic { margin-top: 8px; }
        .mic-btn { width: 100%; font-size: 14px; font-weight: bold; padding: 12px; background: var(--cyan); color: var(--bg); }
        .mic-btn.speaking { background: var(--green); animation: pulse 1s infinite; }
        @keyframes pulse { 0%, 100% { opacity: 1; } 50% { opacity: 0.7; } }
        .lang-reading-feedback { padding: 8px 12px; border-radius: 6px; font-size: 13px; font-weight: 500; }
        .lang-reading-feedback.success { background: rgba(0, 200, 0, 0.15); color: var(--green); border: 1px solid var(--green); }
        .lang-reading-feedback.error { background: rgba(255, 100, 100, 0.15); color: var(--amber); border: 1px solid var(--amber); }
        .lang-reading-feedback.info { background: rgba(0, 180, 255, 0.15); color: var(--cyan); border: 1px solid var(--cyan); }
        .lang-reading-bottom-nav { display: flex; align-items: center; gap: 12px; padding-top: 8px; margin-top: auto; border-top: 1px solid var(--line); flex-wrap: wrap; }
        .tip { flex: 1; font-size: 11px; text-align: right; }
        .lang-reading-empty { flex: 1; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 12px; padding: 40px; text-align: center; }
        .lang-reading-empty p { font-size: 16px; color: var(--text); margin: 0; }
        .lang-reading-empty .muted { font-size: 13px; color: var(--muted); }
        @media (max-width: 768px) {
          .lang-reading-word { font-size: 22px; }
          .lang-sentence-text { font-size: 16px; }
          .lang-reading-tools { justify-content: center; }
        }
      `}</style>
    </div>
  );
}