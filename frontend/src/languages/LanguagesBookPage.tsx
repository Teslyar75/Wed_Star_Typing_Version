/** Страница «ИЗ КНИГИ» для иностранных языков (DE/FR/ES/IT) — карточки предложений из прочитанного. */
import BookCardsView from "../english/BookCardsView";
import type { LangCode, LanguageProfile, LanguageProgress } from "./types";

const SPEECH_LANG: Record<LangCode, string> = {
  en: "en-US",
  de: "de-DE",
  fr: "fr-FR",
  es: "es-ES",
  it: "it-IT",
};

type Props = {
  lang: LangCode;
  profile: LanguageProfile;
  progress: LanguageProgress;
  onBack: () => void;
};

export default function LanguagesBookPage({ lang, progress, onBack }: Props) {
  return (
    <BookCardsView
      apiBase={`/api/languages/${lang}`}
      speechLang={SPEECH_LANG[lang] || "en-US"}
      className="lang-book"
      testId="lang-book"
      ttsRate={progress?.settings?.rate ?? 1}
      onBack={onBack}
    />
  );
}
