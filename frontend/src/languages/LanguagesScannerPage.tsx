/** Сканер слова для иностранных языков — пародия на English ScannerPage. */
import { useEffect, useRef, useState } from "react";
import { t } from "../i18n";
import { fetchLanguageLookup, fetchLanguageWord, postLanguageKnown } from "./api";
import type { LanguageWord } from "./types";

type Props = {
  lang: "de" | "fr" | "es" | "it";
  initialQuery: string;
  onDuck: (on: boolean) => void;
  backPage: "overview" | "sets" | "practice" | "reading" | "review" | "warehouse" | "book" | "log" | "settings" | "grammar" | "scanner";
  onBack: () => void;
  onNeighborWord: (word: string) => void;
  onStartMission: (mode: "random" | "speaking" | "reading" | "questions", word: string) => void;
};

const VOICES: Record<string, string> = { de: "de-DE", fr: "fr-FR", es: "es-ES", it: "it-IT" };

// Web Speech API support
const SpeechRecognition = window.SpeechRecognition || (window as any).webkitSpeechRecognition;

export default function LanguagesScannerPage({
  lang,
  initialQuery,
  onDuck,
  backPage,
  onBack,
  onNeighborWord,
  onStartMission,
}: Props) {
  const [query, setQuery] = useState(initialQuery);
  const [word, setWord] = useState<LanguageWord | null>(null);
  const [sentences, setSentences] = useState<LanguageWord["sentences"]>([]);
  const [sentenceIndex, setSentenceIndex] = useState(0);
  const [showTranslation, setShowTranslation] = useState(false);
  const [hint, setHint] = useState("");
  const [match, setMatch] = useState<"exact" | "partial" | "wrong" | null>(null);
  const [loading, setLoading] = useState(false);
  const [focusMode, setFocusMode] = useState(false);
  const [speaking, setSpeaking] = useState(false);
  const [listening, setListening] = useState(false);
  const [recognition, setRecognition] = useState<SpeechRecognition | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const sentenceRef = useRef<HTMLDivElement>(null);
  const debounceRef = useRef<number>();
  const recognitionRef = useRef<SpeechRecognition | null>(null);

  // Загрузка слова
  const loadWord = async (q: string) => {
    const trimmed = q.trim();
    if (!trimmed) return;
    setLoading(true);
    try {
      const data = await fetchLanguageWord(lang, trimmed);
      setWord(data);
      setSentences(data.sentences || []);
      setSentenceIndex(0);
      setMatch(null);
      setHint("");
    } catch {
      // Попробуем поиск
      try {
        const data = await fetchLanguageLookup(lang, trimmed);
        setWord(data);
        setSentences(data.sentences || []);
        setSentenceIndex(0);
        setMatch(null);
        setHint("");
      } catch {
        setWord(null);
        setSentences([]);
        setHint(t("word_not_found"));
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (initialQuery) loadWord(initialQuery);
  }, [initialQuery]);

  // Озвучка
  const speak = async (text: string) => {
    if (!text || speaking) return;
    setSpeaking(true);
    try {
      await fetch(`/api/tts?text=${encodeURIComponent(text)}&lang=${lang}`, { credentials: "include" });
    } catch {
      /* fallback handled by backend */
    } finally {
      setSpeaking(false);
    }
  };

  // Фокус-режим (как в английском сканере)
  const toggleFocus = () => {
    setFocusMode((prev) => !prev);
    if (!focusMode) {
      setTimeout(() => inputRef.current?.focus(), 0);
    }
  };

  // Auto-fit word height on container resize (debounced)
  useEffect(() => {
    if (sentenceRef.current) {
      if (debounceRef.current) clearTimeout(debounceRef.current);
      debounceRef.current = window.setTimeout(() => {
        const container = sentenceRef.current.parentElement?.parentElement;
        if (container && word) {
          const fontSize = parseInt(getComputedStyle(container).fontSize);
          const height = Math.max(1, Math.min(fontSize * 4, container.clientHeight));
          // Apply proportional font scaling
          sentenceRef.current.style.fontSize = `${Math.max(12, height / 4 - 4)}px`;
        }
      }, 150);
    }
  }, [word?.word, sentenceIndex, sentences]);

  // Клавиатура
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (focusMode) {
        // В фокусе: Esc — выход из фокуса (снимает фокус, возвращает в нормальный режим)
        if (e.code === "Escape") {
          e.preventDefault();
          setFocusMode(false);
          inputRef.current?.blur();
          return;
        }
        // В фокусе O (и Cyrillic Щ) — остаться в фокусе, не закрывать
        // (Esc единственный способ выйти — обрабатывается выше)
        return;
      }

      // Глобальные хоткеи (как в английском сканере):
      // O / Ctrl+O — фокус сканера
      if (e.code === "KeyO" || e.code === "Numpad0") {
        if (e.ctrlKey || e.metaKey) {
          e.preventDefault();
          toggleFocus();
          return;
        }
        // Standalone O — если не сCtrl, игнорируем (чтобы не конфликтовала с другими виджетами)
        return;
      }

      // Esc вне фокуса — выход из приложения/назад
      if (e.code === "Escape") {
        onBack();
        return;
      }

      // T — удержание перевода (пока нажата — виден перевод, отпуск — скрыт)
      if (e.code === "KeyT") {
        e.preventDefault();
        setShowTranslation(true);
        // Сброс при отпускании обрабатывается keyup-хендлером
        return;
      }

      // S — озвучить предложение
      if (e.code === "KeyS") {
        e.preventDefault();
        const current = sentences[sentenceIndex];
        if (current) speak(current.text);
        return;
      }

      // Стрелки / PgUp/PgDn — навигация по предложениям
      if (e.code === "ArrowRight" || e.code === "PageDown") {
        e.preventDefault();
        setSentenceIndex((i) => Math.min(i + 1, sentences.length - 1));
      }
      if (e.code === "ArrowLeft" || e.code === "PageUp") {
        e.preventDefault();
        setSentenceIndex((i) => Math.max(i - 1, 0));
      }
    };

    const keyupHandler = (e: KeyboardEvent) => {
      if (e.code === "KeyT") {
        setShowTranslation(false);
      }
    };

    window.addEventListener("keydown", handler);
    window.addEventListener("keyup", keyupHandler);
    return () => {
      window.removeEventListener("keydown", handler);
      window.removeEventListener("keyup", keyupHandler);
    };
  }, [focusMode, sentences, sentenceIndex, onBack]);

// Инициализация Speech Recognition
  useEffect(() => {
    if (!SpeechRecognition) {
      setRecognition(null);
      return;
    }
    const recognition = new SpeechRecognition();
    recognition.lang = lang === "de" ? "de-DE" : lang === "fr" ? "fr-FR" : lang === "es" ? "es-ES" : "it-IT";
    recognition.interimResults = false;
    recognition.maxAlternatives = 3;
    recognition.continuous = false;
    recognitionRef.current = recognition;

    recognition.onresult = (event: SpeechRecognitionEvent) => {
      const transcript = event.results[0][0].transcript.trim();
      // Простое совпадение с текущим словом или предложением
      setListening(false);
      setSpeaking(false);
      // Можно отправить результат на backend или пометить как узнавание
      console.log("Recognized:", transcript);
    };

    recognition.onerror = (event: SpeechRecognitionErrorEvent) => {
      setListening(false);
      setSpeaking(false);
      console.error("Speech recognition error:", event.error);
    };

    recognition.onend = () => {
      setListening(false);
      setSpeaking(false);
    };

    return () => {
      recognition.abort();
      recognitionRef.current = null;
    };
  }, [lang]);

  // Авто-подгонка шрифта (debounced)
  useEffect(() => {
    if (sentenceRef.current) {
      if (debounceRef.current) clearTimeout(debounceRef.current);
      debounceRef.current = window.setTimeout(() => {
        // Можно добавить логику подгонки шрифта под ширину
      }, 100);
    }
    return () => { if (debounceRef.current) clearTimeout(debounceRef.current); };
  }, [sentenceIndex, sentences]);

  const currentSentence = sentences[sentenceIndex];
  const displayWord = word?.word || query;

  const handleKnown = async (known: boolean) => {
    if (!word) return;
    try {
      await postLanguageKnown(lang, word.slug, known);
      setWord((w) => w ? { ...w, known } : null);
    } catch (e) {
      console.error(e);
    }
  };

  if (!word && !loading) {
    return (
      <div className="lang-scanner empty" data-testid="lang-scanner">
        <div className="lang-scanner-header">
          <button type="button" className="hud-btn" onClick={onBack}>← {t("back")}</button>
          <h2>{t("scanner")}</h2>
        </div>
        <div className="lang-scanner-empty">
          <p className="muted">{hint || t("enter_word")}</p>
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && loadWord(e.currentTarget.value)}
            placeholder={t("scan_placeholder")}
            autoFocus
          />
        </div>
      </div>
    );
  }

  return (
    <div className="lang-scanner" data-testid="lang-scanner" data-focus={focusMode}>
      <div className="lang-scanner-header">
        <button type="button" className="hud-btn" onClick={onBack}>← {t("back")}</button>
        <h2>{t("scanner")}</h2>
      <div className="lang-scanner-actions">
        <button
          type="button"
          className={`hud-btn ${focusMode ? "amber" : ""}`}
          onClick={toggleFocus}
          title={t("focus_mode")}
        >
          ⛶ {focusMode ? t("exit_focus") : t("focus")}
        </button>
        <button
          type="button"
          className={`hud-btn ${speaking ? "amber" : ""}`}
          onClick={() => speak(displayWord)}
          disabled={speaking}
        >
          🔊 {t("voice")}
        </button>
        <button
          type="button"
          className={`hud-btn ${listening ? "amber" : ""}`}
          onClick={() => {
            if (recognitionRef.current) {
              setListening(true);
              recognitionRef.current.start();
            }
          }}
          disabled={!SpeechRecognition || speaking}
        >
          🎤 {listening ? t("listening") : t("microphone")}
        </button>
      </div>
      </div>

      {/* Строка поиска в фокус-режиме */}
      {focusMode && (
        <div className="lang-scanner-focus-bar">
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && loadWord(e.currentTarget.value)}
            placeholder={t("scan_placeholder")}
            autoFocus
          />
        </div>
      )}

      <div className="lang-scanner-body">
        {/* Левая колонка: слово + определение */}
        <div className="lang-scanner-main">
          <div className="lang-word-card">
            <div className="lang-word-header">
              <span className="lang-word-flag">{VOICES[lang]?.slice(0, 2).toUpperCase() || lang.toUpperCase()}</span>
              <strong className="lang-word-lemma-large">{displayWord}</strong>
              <span className="muted lang-word-pos">({word?.pos || "—"})</span>
              {word?.ipa && <span className="lang-word-ipa">[{word.ipa}]</span>}
              {word?.respelling && <span className="lang-word-respelling muted">/{word.respelling}/</span>}
              {word?.rank && <span className="muted">#{word.rank}</span>}
            </div>

            <div className="lang-word-translation-block">
              <div className="lang-translation-label">{t("translation")}</div>
              <div className="lang-translation-text">{word?.translation || t("no_translation")}</div>
            </div>

            {showTranslation && currentSentence && (
              <div className="lang-sentence-translation">
                <div className="muted">{t("sentence_translation")}</div>
                <div>{currentSentence.translation || currentSentence.ru}</div>
              </div>
            )}

            {hint && <div className="lang-hint">💡 {hint}</div>}

            <div className="lang-word-actions-row">
              <button type="button" className="hud-btn" onClick={() => speak(displayWord)} disabled={speaking}>
                🔊 {t("voice")}
              </button>
              <button type="button" className="hud-btn" onClick={() => speak(currentSentence?.text || "")} disabled={speaking || !currentSentence}>
                🔊 {t("sentence")}
              </button>
              {word && (
                <button
                  type="button"
                  className={`hud-btn ${word.known ? "green" : ""}`}
                  onClick={() => handleKnown(!word.known)}
                >
                  {word.known ? t("known") : t("mark_known")}
                </button>
              )}
              <button type="button" className="hud-btn" onClick={() => onStartMission("random", displayWord)}>
                ▶ {t("practice")}
              </button>
            </div>
          </div>
        </div>

        {/* Правая колонка: предложения */}
        <div className="lang-scanner-sentences">
          <div className="lang-sentences-header">
            <h3>{t("sentences")} ({sentences.length})</h3>
            {sentences.length > 1 && (
              <div className="lang-sentence-nav">
                <button type="button" className="hud-btn" onClick={() => setSentenceIndex((i) => Math.max(i - 1, 0))} disabled={sentenceIndex === 0}>
                  ←
                </button>
                <span>{sentenceIndex + 1} / {sentences.length}</span>
                <button type="button" className="hud-btn" onClick={() => setSentenceIndex((i) => Math.min(i + 1, sentences.length - 1))} disabled={sentenceIndex >= sentences.length - 1}>
                  →
                </button>
              </div>
            )}
          </div>

          <div ref={sentenceRef} className="lang-sentence-display">
            {currentSentence ? (
              <>
                <div className="lang-sentence-text">{currentSentence.text}</div>
                {showTranslation && (
                  <div className="lang-sentence-translation-inline">{currentSentence.translation || currentSentence.ru}</div>
                )}
              </>
            ) : (
              <div className="muted">{t("no_sentences")}</div>
            )}
          </div>

          {match !== null && (
            <div className={`lang-match-result ${match}`}>
              {match === "exact" && t("match_exact")}
              {match === "partial" && t("match_partial")}
              {match === "wrong" && t("match_wrong")}
            </div>
          )}
        </div>
      </div>

      {/* Подсказка клавиш */}
      <div className="lang-scanner-hints muted">
        <kbd>O</kbd>/<kbd>Ctrl+O</kbd> {t("focus")} · <kbd>Esc</kbd> {t("exit_focus")} · <kbd>M</kbd> {t("microphone")} · <kbd>T</kbd> {t("hold_translate")} · <kbd>S</kbd> {t("speak_sentence")} · <kbd>←/→</kbd>/<kbd>PgUp/PgDn</kbd> {t("nav_sentences")}
      </div>
    </div>
  );
}