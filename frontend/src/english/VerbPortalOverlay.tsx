/** ПОРТАЛ СПРЯЖЕНИЯ (O / Щ) — порт stamina/english/verbs_portal.py.
 *  Весь экран: 12 времён × 5 лиц × 3 колонки (ВОПРОС · УТВЕРЖДЕНИЕ · ОТРИЦАНИЕ).
 */
import { useEffect, useMemo, useState } from "react";
import MicTransmit from "./MicTransmit";
import SpeakButton from "./SpeakButton";
import { highlightIrregular, type ConjMode, type ConjugationData } from "./VerbReferenceView";

const COLS: { id: ConjMode; label: string }[] = [
  { id: "question", label: "ВОПРОС" },
  { id: "affirmative", label: "УТВЕРЖДЕНИЕ" },
  { id: "negative", label: "ОТРИЦАНИЕ" },
];

function cap(s: string): string {
  return s ? s[0].toUpperCase() + s.slice(1) : s;
}

export function isPortalKey(e: KeyboardEvent): boolean {
  if (e.altKey || e.metaKey) return false;
  if (e.code === "KeyO") return true;
  const k = e.key.toLowerCase();
  return k === "o" || k === "щ";
}

type Props = {
  data: ConjugationData;
  scores: Record<string, number>;
  ttsRate?: number;
  onDuck?: (on: boolean) => void;
  onScore: (lemma: string, tenseKey: string, score: number) => void;
  onClose: () => void;
};

export default function VerbPortalOverlay({
  data,
  scores,
  ttsRate = 1,
  onDuck,
  onScore,
  onClose,
}: Props) {
  const [sel, setSel] = useState<{ tense: string; mode: ConjMode; person: string }>({
    tense: data.tenses[0]?.key || "present_simple",
    mode: "affirmative",
    person: data.persons[0]?.key || "I",
  });

  const irr = useMemo(() => new Set((data.irregular || []).map((x) => x.toLowerCase())), [data.irregular]);
  const activePhrase = cap(data.tables[sel.mode]?.[sel.tense]?.[sel.person] || "");
  const activeTense = data.tenses.find((x) => x.key === sel.tense);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLElement && ["INPUT", "TEXTAREA", "SELECT"].includes(e.target.tagName)) return;
      if (e.key === "Escape" || isPortalKey(e)) {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const passedCount = data.tenses.filter(
    (tn) => (scores[`${data.verb.lemma.toLowerCase()}:${tn.key}`] ?? 0) >= 80,
  ).length;

  return (
    <div className="en-verb-portal-backdrop" role="dialog" aria-modal="true" data-testid="verb-portal">
      <div className="en-verb-portal">
        <header className="en-verb-portal-head">
          <div>
            <strong>
              ПОРТАЛ 12 ВРЕМЁН · {data.verb.lemma.toUpperCase()} {data.verb.ipa}
            </strong>
            {data.verb.ru && <span className="muted"> · {data.verb.ru}</span>}
            <span className="muted mono">
              {" "}
              · {data.forms.v1} / {data.forms.v2} / {data.forms.v3} · пройдено {passedCount}/12
            </span>
          </div>
          <button type="button" className="hud-btn amber" onClick={onClose}>
            ✕ Закрыть (O / Esc)
          </button>
        </header>

        <div className="en-verb-portal-grid">
          {data.tenses.map((tn) => {
            const sc = scores[`${data.verb.lemma.toLowerCase()}:${tn.key}`];
            const ok = sc != null && sc >= 80;
            return (
              <article
                key={tn.key}
                className={`en-verb-portal-tile${sel.tense === tn.key ? " on" : ""}${ok ? " ok" : ""}`}
              >
                <div className="en-verb-portal-tile-head">
                  <strong>{tn.en}</strong>
                  <span className="muted">{tn.ru}</span>
                  {sc != null && (
                    <span className={`en-verb-score${ok ? " ok" : ""}`}>
                      {ok ? "✓ " : ""}
                      {sc}%
                    </span>
                  )}
                </div>
                <table className="en-verb-portal-table">
                  <thead>
                    <tr>
                      {COLS.map((c) => (
                        <th key={c.id}>{c.label}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {data.persons.map((pr) => (
                      <tr key={pr.key}>
                        {COLS.map((c) => {
                          const phrase = cap(data.tables[c.id]?.[tn.key]?.[pr.key] || "");
                          const isActive =
                            sel.tense === tn.key && sel.mode === c.id && sel.person === pr.key;
                          return (
                            <td key={c.id}>
                              <button
                                type="button"
                                className={`en-verb-portal-cell${isActive ? " on" : ""}`}
                                onClick={() => setSel({ tense: tn.key, mode: c.id, person: pr.key })}
                              >
                                {highlightIrregular(phrase, irr)}
                              </button>
                            </td>
                          );
                        })}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </article>
            );
          })}
        </div>

        <footer className="en-verb-portal-foot">
          <div className="en-verb-portal-active">
            <span className="muted">{activeTense?.en}:</span>{" "}
            <strong>{activePhrase}</strong>
            <SpeakButton text={activePhrase} lang="en-US" rate={ttsRate} onDuck={onDuck} label="🔊" />
          </div>
          <MicTransmit
            key={`portal:${data.verb.lemma}:${sel.tense}:${sel.mode}:${sel.person}`}
            expected={activePhrase}
            targetWord={data.verb.lemma}
            onDuck={onDuck}
            onResult={(sc) => onScore(data.verb.lemma, sel.tense, sc)}
          />
        </footer>
      </div>
    </div>
  );
}
