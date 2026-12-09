/** Сканер слова для иностранных языков — пародия на English ScannerPage. */
import { useEffect, useRef, useState } from "react";
import { t } from "../i18n";
import MicTransmit from "../english/MicTransmit";
import SpeakButton from "../english/SpeakButton";
import { addLanguageListWord, createLanguageList, fetchLanguageLists, fetchLanguageLookup, fetchLanguageWord, postLanguageKnown } from "./api";
import type { LangCode, LanguageListRow, LanguageWord } from "./types";
import { speechRecognitionCtor, type LangRecognition } from "./speech";

type Props = {
  lang: LangCode;
  initialQuery: string;
  _onDuck: (on: boolean) => void;
  backPage: "overview" | "sets" | "practice" | "reading" | "review" | "warehouse" | "book" | "log" | "settings" | "grammar" | "scanner";
  onBack: () => void;
  _onNeighborWord: (word: string) => void;
  onStartMission: (mode: "random" | "speaking" | "reading" | "questions", word: string) => void;
  embedded?: boolean;
  neighbors?: string[];
};

const VOICES: Record<string, string> = { de: "de-DE", fr: "fr-FR", es: "es-ES", it: "it-IT" };

// Web Speech API support
const SpeechRecognition = speechRecognitionCtor();

const MODES = [
  { id: "random" as const, icon: "⤢", key: "en_m_rnd" },
  { id: "speaking" as const, icon: "🎤", key: "en_m_spk" },
  { id: "reading" as const, icon: "▤", key: "en_m_rdg" },
  { id: "questions" as const, icon: "?", key: "en_m_qst" },
];

const POS_SHORT: Record<string, string> = {
  noun: "NOUN", verb: "VERB", adjective: "ADJ", adverb: "ADVERB",
  pronoun: "PRONOUN", preposition: "PREP", conjunction: "CONJ",
  determiner: "DET", interjection: "INTERJ",
};

const DIFF_RU: Record<string, string> = { easy: "ЛЁГКОЕ", medium: "СРЕДНЕЕ", tricky: "ТРУДНОЕ" };

function highlightWord(sentence: string, word: string) {
  if (!sentence || !word) return sentence;
  const re = new RegExp("(" + word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + ")", "gi");
  const parts = sentence.split(re);
  return parts.map((part, i) =>
    part.toLowerCase() === word.toLowerCase()
      ? <mark key={i} className="en-sc-hl">{part}</mark>
      : <span key={i}>{part}</span>,
  );
}

export default function LanguagesScannerPage({
  lang,
  initialQuery,
  _onDuck: onDuck,
  onBack,
  _onNeighborWord: onNeighborWord,
  onStartMission,
  embedded = false,
  neighbors = [],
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
  const [recognition, setRecognition] = useState<LangRecognition | null>(null);
  const [ptab, setPtab] = useState<"ipa" | "syl" | "guide" | "notes">("ipa");
  const [showHint, setShowHint] = useState(false);
  const [lists, setLists] = useState<LanguageListRow[]>([]);
  const inputRef = useRef<HTMLInputElement>(null);
  const sentenceRef = useRef<HTMLDivElement>(null);
  const debounceRef = useRef<number | undefined>(undefined);
  const recognitionRef = useRef<LangRecognition | null>(null);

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
    const el = sentenceRef.current;
    if (!el) return;
    if (debounceRef.current) clearTimeout(debounceRef.current);
    debounceRef.current = window.setTimeout(() => {
      const container = el.parentElement?.parentElement;
      if (container && word) {
        const fontSize = parseInt(getComputedStyle(container).fontSize);
        const height = Math.max(1, Math.min(fontSize * 4, container.clientHeight));
        // Apply proportional font scaling
        el.style.fontSize = `${Math.max(12, height / 4 - 4)}px`;
      }
    }, 150);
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
    recognition.lang = { de: "de-DE", fr: "fr-FR", es: "es-ES", it: "it-IT", en: "en-US" }[lang];
    recognition.interimResults = false;
    recognition.maxAlternatives = 3;
    recognition.continuous = false;
    recognitionRef.current = recognition;

    recognition.onresult = (event) => {
      const transcript = event.results[0][0].transcript.trim();
      // Простое совпадение с текущим словом или предложением
      setListening(false);
      setSpeaking(false);
      // Можно отправить результат на backend или пометить как узнавание
      console.log("Recognized:", transcript);
    };

    recognition.onerror = (event) => {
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

  useEffect(() => {
    document.body.classList.toggle("en-sc-focus", focusMode);
    return () => document.body.classList.remove("en-sc-focus");
  }, [focusMode]);

  useEffect(() => {
    let cancelled = false;
    fetchLanguageLists(lang)
      .then((rows) => { if (!cancelled) setLists(Array.isArray(rows) ? rows : []); })
      .catch(() => { if (!cancelled) setLists([]); });
    return () => { cancelled = true; };
  }, [lang]);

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

  const stepWord = (dir: number) => {
    const here = neighbors.findIndex((w) => w === word?.word);
    const next = neighbors[here + dir];
    if (next) onNeighborWord(next);
  };

  const toList = async () => {
    if (!word?.slug) return;
    try {
      let list = lists.find((row) => row.kind === "favorite") || lists[0];
      if (!list) {
        list = await createLanguageList(lang, "Избранное");
        setLists([list]);
      }
      await addLanguageListWord(lang, list.id, word.slug);
    } catch (e) {
      console.error(e);
    }
  };

  const voiceLang = VOICES[lang] || "en-US";
  const sentText = currentSentence?.text || currentSentence?.en || "";
  const sentRu = currentSentence?.ru || currentSentence?.translation || "";
  const sentTotal = Math.max(1, sentences.length || 1);
  const sentNum = String((sentences.length ? sentenceIndex + 1 : 0)).padStart(2, "0");
  const sentNumFmt = sentNum + " / " + String(sentTotal).padStart(2, "0");
  const posLabel = POS_SHORT[(word?.pos || "").toLowerCase()] || (word?.pos || "").toUpperCase();
  const diff = (word?.difficulty || "").toLowerCase();
  const diffLabel = DIFF_RU[diff] || word?.cefr || "";
  const ptext = ptab === "ipa"
    ? (word?.ipa || "—")
    : ptab === "syl"
      ? (word?.respelling || "—")
      : ptab === "guide"
        ? (word?.guide || "—")
        : ((word?.notes || []).filter(Boolean).join("\n") || "—");

  const headerNav = (
    <div className="en-sc-nav">
      <button type="button" className="en-sm-chip en-sc-arrow" onClick={() => stepWord(-1)} disabled={!word || neighbors.findIndex((item) => item === word.word) <= 0} title={t("en_prev")} aria-label={t("en_prev")}>◀</button>
      <button type="button" className="en-sm-chip en-sc-arrow" onClick={() => stepWord(1)} disabled={!word || neighbors.findIndex((item) => item === word.word) < 0 || neighbors.findIndex((item) => item === word.word) >= neighbors.length - 1} title={t("en_next")} aria-label={t("en_next")}>▶</button>
      {word && MODES.map((m) => (
        <button key={m.id} type="button" className="en-sm-chip en-sc-mode" onClick={() => onStartMission(m.id, word.word)}>
          {m.icon} {t(m.key)}
        </button>
      ))}
      <button type="button" className={"en-sm-chip en-sc-focus-btn" + (focusMode ? " on" : "")} onClick={toggleFocus} aria-pressed={focusMode} title={focusMode ? "Esc" : "O"}>
        {focusMode ? "✕ ФОКУС Esc" : "⛶ ФОКУС O"}
      </button>
    </div>
  );

  if (!word) {
    return (
      <section className="en-scanner en-sc" data-testid="lang-scanner">
        <header className="en-sc-strip">
          <div className="en-sc-strip-bar" aria-hidden />
          <div className="en-sc-strip-main">
            <h2 className="en-sc-title">{t("en_scan_object")}</h2>
          </div>
          {!embedded ? <button type="button" className="en-sm-chip en-sc-arrow" onClick={onBack} aria-label={t("en_back")}>←</button> : null}
        </header>
        <form className="en-sc-empty" onSubmit={(e) => { e.preventDefault(); void loadWord(query); }}>
          <p className="muted">{loading ? "…" : (hint || t("enter_word"))}</p>
          <input className="en-sm-search en-sc-empty-input" value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t("scan_placeholder")} />
        </form>
      </section>
    );
  }

  return (
    <section className={"en-scanner en-sc" + (focusMode ? " is-focus" : "")} data-testid="lang-scanner">
      <header className="en-sc-strip">
        <div className="en-sc-strip-bar" aria-hidden />
        <div className="en-sc-strip-main">
          <h2 className="en-sc-title">{t("en_scan_object")} · {word.word.toUpperCase()}</h2>
          <p className="en-sc-hint">{lang.toUpperCase()} · #{word.rank || "—"}</p>
        </div>
        {headerNav}
      </header>
      <div className="en-sc-body">
        <div className="en-sc-upper">
          <div className="en-sc-panel en-sc-window">
            <div className="en-sc-freq">{t("en_freq")} #{word.rank || "—"}</div>
            <div className="en-sc-word-wrap"><div className="en-sc-word">{word.word}</div></div>
            <div className="en-sc-meta">
              {posLabel ? <span className="en-sm-tag">{posLabel}</span> : null}
              {diffLabel ? <span className={"en-sm-tag diff-" + (diff || "medium")}>{diffLabel}</span> : null}
            </div>
            <div className="en-sc-voice">
              <SpeakButton text={word.word} lang={voiceLang} onDuck={onDuck} className="en-sm-chip" label={"🔊 " + t("voice")} />
              <SpeakButton text={word.word} lang={voiceLang} rate={0.7} onDuck={onDuck} className="en-sm-chip" label={"🐢 " + t("en_slow")} />
            </div>
          </div>
          <div className="en-sc-panel en-sc-pron">
            <div className="en-sc-panel-lab">{t("en_scan_pron")}</div>
            <p className="en-sc-respell">{word.respelling ? "[ " + word.respelling.toUpperCase() + " ]" : word.ipa ? (word.ipa.trim().startsWith("/") ? word.ipa.trim() : "/" + word.ipa.trim() + "/") : "—"}</p>
            <div className="en-sc-ptabs">
              {([["ipa", "IPA"], ["syl", t("en_syl")], ["guide", t("en_how")], ["notes", t("en_notes")]] as const).map(([k, label]) => (
                <button key={k} type="button" className={"en-sm-chip" + (ptab === k ? " on" : "")} onClick={() => setPtab(k)}>{label}</button>
              ))}
            </div>
            <pre className="en-sc-ptext">{ptext}</pre>
          </div>
          <div className="en-sc-panel en-sc-panel-data">
            <div className="en-sc-panel-lab">{t("en_scan_data")}</div>
            <div className="en-sc-data-scroll">
              <p className="en-sc-def">{word.definition || word.translation || word.ru || "—"}</p>
              {word.example ? <p className="en-sc-ex">{highlightWord(word.example, word.word)}</p> : null}
            </div>
            <label className="en-sc-tr">
              <span>{t("en_my_tr")}</span>
              <input readOnly value={word.translation || word.ru || ""} />
            </label>
            <div className="en-sc-acts">
              <button type="button" className={"en-sm-chip" + (word.known ? " ok-chip" : "")} onClick={() => void handleKnown(!word.known)}>
                {word.known ? t("en_know_btn") : t("en_unknown_btn")}
              </button>
              <button type="button" className="en-sm-chip" onClick={() => void toList()}>{t("en_to_list_short")}</button>
            </div>
          </div>
        </div>
        <div className="en-sc-panel en-sc-channel">
          <div className="en-sc-chan-grid">
            <div className="en-sc-chan-left">
              <div className="en-sc-snum">{t("en_sent_card").replace("{0}", sentNumFmt)}</div>
              <p className="en-sc-sent">{sentText ? highlightWord(sentText, word.word) : t("no_sentences")}</p>
              {showTranslation && sentRu ? <p className="en-sc-sent-ru">{sentRu}</p> : null}
              {showHint ? <p className="en-sc-hint-word">{word.word}</p> : null}
              <div className="en-sc-chan-btns">
                <button type="button" className="en-sm-chip" onClick={() => setSentenceIndex((i) => Math.max(0, i - 1))}>◀</button>
                <button type="button" className="en-sm-chip" onClick={() => setSentenceIndex((i) => Math.min(sentences.length - 1, i + 1))}>▶</button>
                <SpeakButton text={sentText} lang={voiceLang} onDuck={onDuck} className="en-sm-chip" label={"🔊 " + t("voice")} />
                <SpeakButton text={sentText} lang={voiceLang} rate={0.7} onDuck={onDuck} className="en-sm-chip" label={"🐢 " + t("en_slow")} />
                <button type="button" className="en-sm-chip" onClick={() => setShowTranslation((v) => !v)}>{t("en_tr_btn")}</button>
                <button type="button" className="en-sm-chip on" onClick={() => setShowHint((v) => !v)}>{t("en_hint_btn")}</button>
              </div>
            </div>
            <div className="en-sc-mic">
              <MicTransmit expected={sentText || word.word} targetWord={word.word} onDuck={onDuck} hideMatch />
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
