import { useState } from "react";
import { t } from "../i18n";
import FromBookPage from "./FromBookPage";
import SetsScannerSplit from "./SetsScannerSplit";
import VerbsPage from "./VerbsPage";
import WordFormationPage from "./WordFormationPage";

type HubTab = "std" | "cefr" | "verbs" | "word_formation" | "book";

type Props = {
  initialTab?: HubTab;
  currentSet?: string;
  onSetChange?: (setId: string) => void;
  onDuck?: (on: boolean) => void;
  ttsRate?: number;
  onPracticeBook: () => void;
  onWordMission?: (mode: "random" | "speaking" | "reading" | "questions", word: string) => void;
  initialWord?: string;
  /** слово выбрано извне — не заменять его первым словом набора */
  pinWord?: boolean;
  onBack?: () => void;
  /** Класс поверхности: наборы — en-starmaps, сканер — en-scanner. */
  rootClass?: string;
};

const TABS: { id: HubTab; label: string; hint: string }[] = [
  { id: "std", label: "en_sets_std", hint: "en_sets_std_hint" },
  { id: "cefr", label: "en_sets_cefr", hint: "en_sets_cefr_hint" },
  { id: "verbs", label: "en_sets_verbs", hint: "en_sets_verbs_hint" },
  { id: "word_formation", label: "en_word_formation", hint: "en_word_formation_hint" },
  { id: "book", label: "en_sets_book", hint: "en_sets_book_hint" },
];

export default function SetsHubPage({
  initialTab = "std",
  currentSet,
  onSetChange,
  onDuck,
  ttsRate = 1,
  onPracticeBook,
  onWordMission,
  initialWord = "",
  pinWord = false,
  onBack,
  rootClass = "",
}: Props) {
  const [tab, setTab] = useState<HubTab>(initialTab);
  return (
    <section className={rootClass ? `en-setshub ${rootClass}` : "en-setshub"}>
      <div className="en-setshub-tabs">
        {TABS.map((tb) => (
          <button key={tb.id} type="button" className={"en-sm-chip" + (tab === tb.id ? " on" : "")} onClick={() => setTab(tb.id)}>
            {t(tb.label)}
          </button>
        ))}
        <span className="muted en-setshub-hint">{t(TABS.find((x) => x.id === tab)?.hint || "")}</span>
      </div>
      {tab === "std" ? (
        <SetsScannerSplit
          currentSet={currentSet}
          initialWord={initialWord}
          pinWord={pinWord}
          onSetChange={onSetChange}
          onDuck={onDuck}
          ttsRate={ttsRate}
          onStartMission={onWordMission}
          onBack={onBack}
        />
      ) : null}
      {tab === "cefr" ? (
        <SetsScannerSplit
          source="cefr"
          currentSet={currentSet?.startsWith("cefr-") ? currentSet : "cefr-a1"}
          initialWord={initialWord}
          pinWord={pinWord}
          onSetChange={onSetChange}
          onDuck={onDuck}
          ttsRate={ttsRate}
          onStartMission={onWordMission}
          onBack={onBack}
        />
      ) : null}
      {tab === "verbs" ? <VerbsPage onDuck={onDuck} ttsRate={ttsRate} /> : null}
      {tab === "word_formation" ? <WordFormationPage onDuck={onDuck} ttsRate={ttsRate} /> : null}
      {tab === "book" ? <FromBookPage onPractice={onPracticeBook} /> : null}
    </section>
  );
}
