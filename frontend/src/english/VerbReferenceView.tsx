/** СПРАВОЧНИК ГЛАГОЛОВ (F2) — порт stamina/english/pages_reference.py.
 *  12 времён × 5 лиц × Утверждение / Отрицание / Вопрос + озвучка и микрофон.
 */
import { useEffect, useMemo, useState } from "react";
import MicTransmit from "./MicTransmit";
import SpeakButton from "./SpeakButton";

export type ConjTense = { key: string; en: string; ru: string };
export type ConjPerson = { key: string; pronoun: string; label: string };
export type ConjMode = "affirmative" | "negative" | "question";

export type ConjugationData = {
  verb: { lemma: string; ru: string; v2: string; v3: string; s: string; ing: string; ipa: string };
  forms: Record<string, string>;
  irregular: string[];
  tenses: ConjTense[];
  persons: ConjPerson[];
  tables: Record<ConjMode, Record<string, Record<string, string>>>;
};

const MODE_LABELS: { id: ConjMode; label: string }[] = [
  { id: "affirmative", label: "УТВЕРЖДЕНИЕ" },
  { id: "negative", label: "ОТРИЦАНИЕ" },
  { id: "question", label: "ВОПРОС" },
];

function cap(s: string): string {
  return s ? s[0].toUpperCase() + s.slice(1) : s;
}

export function highlightIrregular(text: string, irregular: Set<string>) {
  if (!irregular.size) return text;
  const parts = text.split(/([A-Za-z']+)/);
  return parts.map((part, idx) =>
    irregular.has(part.toLowerCase()) ? (
      <mark key={idx} className="en-verb-irr">
        {part}
      </mark>
    ) : (
      <span key={idx}>{part}</span>
    ),
  );
}

type Props = {
  data: ConjugationData;
  scores: Record<string, number>;
  ttsRate?: number;
  onDuck?: (on: boolean) => void;
  onScore: (lemma: string, tenseKey: string, score: number) => void;
  onClose: () => void;
};

export default function VerbReferenceView({
  data,
  scores,
  ttsRate = 1,
  onDuck,
  onScore,
  onClose,
}: Props) {
  const [mode, setMode] = useState<ConjMode>("affirmative");
  const [tenseIdx, setTenseIdx] = useState(0);
  const [personIdx, setPersonIdx] = useState(0);

  const irr = useMemo(() => new Set((data.irregular || []).map((x) => x.toLowerCase())), [data.irregular]);
  const tense = data.tenses[tenseIdx] || data.tenses[0];
  const person = data.persons[personIdx] || data.persons[0];
  const rawCell = tense && person ? data.tables[mode]?.[tense.key]?.[person.key] || "" : "";
  const activePhrase = cap(rawCell);
  const scoreKey = tense ? `${data.verb.lemma.toLowerCase()}:${tense.key}` : "";
  const best = scores[scoreKey];

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLElement && ["INPUT", "TEXTAREA", "SELECT"].includes(e.target.tagName)) return;
      if (e.key === "Escape" || e.key === "F2") {
        e.preventDefault();
        onClose();
        return;
      }
      if (e.key === "ArrowLeft") {
        e.preventDefault();
        setTenseIdx((i) => (i - 1 + data.tenses.length) % data.tenses.length);
      } else if (e.key === "ArrowRight") {
        e.preventDefault();
        setTenseIdx((i) => (i + 1) % data.tenses.length);
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        setPersonIdx((i) => (i - 1 + data.persons.length) % data.persons.length);
      } else if (e.key === "ArrowDown") {
        e.preventDefault();
        setPersonIdx((i) => (i + 1) % data.persons.length);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [data.persons.length, data.tenses.length, onClose]);

  return (
    <section className="en-verb-ref inst-panel" data-testid="verb-reference">
      <header className="en-verb-ref-head">
        <div>
          <button type="button" className="hud-btn" onClick={onClose}>
            ← К глаголу (Esc)
          </button>{" "}
          <strong>
            СПРАВОЧНИК · {data.verb.lemma} {data.verb.ipa}
          </strong>
          {data.verb.ru && <span className="muted"> · {data.verb.ru}</span>}
          <span className="muted mono">
            {" "}
            · {data.forms.v1} / {data.forms.v2} / {data.forms.v3} / {data.forms.ing}
          </span>
        </div>
        <div className="bridge-actions">
          {MODE_LABELS.map((m) => (
            <button
              key={m.id}
              type="button"
              className={`en-sm-chip${mode === m.id ? " on" : ""}`}
              onClick={() => setMode(m.id)}
            >
              {m.label}
            </button>
          ))}
        </div>
      </header>

      <div className="en-verb-ref-tenses">
        {data.tenses.map((tn, idx) => {
          const sc = scores[`${data.verb.lemma.toLowerCase()}:${tn.key}`];
          return (
            <button
              key={tn.key}
              type="button"
              className={`en-sm-chip${idx === tenseIdx ? " on" : ""}${sc != null && sc >= 80 ? " ok" : ""}`}
              onClick={() => setTenseIdx(idx)}
            >
              {tn.en}
              {sc != null ? ` · ${sc}%` : ""}
            </button>
          );
        })}
      </div>

      {tense && (
        <div className="en-verb-ref-body">
          <div className="en-verb-ref-tense-title">
            <strong>{tense.en}</strong>
            <span className="muted"> · {tense.ru}</span>
            {best != null && (
              <span className={best >= 80 ? "tone-green" : "muted"}> · лучший {best}%</span>
            )}
          </div>
          <div className="en-verb-ref-rows">
            {data.persons.map((pr, idx) => {
              const phrase = cap(data.tables[mode]?.[tense.key]?.[pr.key] || "");
              return (
                <button
                  key={pr.key}
                  type="button"
                  className={`en-verb-ref-row${idx === personIdx ? " on" : ""}`}
                  onClick={() => setPersonIdx(idx)}
                >
                  <span className="muted mono en-verb-ref-person">{pr.label}</span>
                  <span className="en-verb-ref-phrase">{highlightIrregular(phrase, irr)}</span>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {activePhrase && tense && (
        <div className="en-verb-ref-check">
          <div className="bridge-actions">
            <SpeakButton text={activePhrase} lang="en-US" rate={ttsRate} onDuck={onDuck} label="🔊 Фраза" />
            <span className="muted">←/→ время · ↑/↓ лицо · Esc/F2 закрыть</span>
          </div>
          <MicTransmit
            key={`ref:${data.verb.lemma}:${tense.key}:${mode}:${person?.key}`}
            expected={activePhrase}
            targetWord={data.verb.lemma}
            onDuck={onDuck}
            onResult={(sc) => onScore(data.verb.lemma, tense.key, sc)}
          />
        </div>
      )}
    </section>
  );
}
