/** Страница «Склад» (warehouse) — слова в ожидании изучения. */
import { useEffect, useState } from "react";
import { t } from "../i18n";
import type { LanguageProfile, LanguageProgress } from "./types";
import { fetchLanguageWarehouse, postLanguageKnown } from "./api";
import type { LangWordRow } from "./api";

type Props = {
  lang: "de" | "fr" | "es" | "it";
  profile: LanguageProfile;
  progress: LanguageProgress;
  settings: LanguageProgress["settings"] | null;
  onDuck: (on: boolean) => void;
  onOpenScanner: (word: string) => void;
  onBack: () => void;
};

export default function LanguagesWarehousePage({ lang, onOpenScanner, onBack }: Props) {
  const [rows, setRows] = useState<LangWordRow[]>([]);
  const [q, setQ] = useState("");
  const [loading, setLoading] = useState(false);

  const load = async (query?: string) => {
    setLoading(true);
    try {
      const data = await fetchLanguageWarehouse(lang, { q: query });
      setRows(data);
    } catch (e) {
      console.error(e);
      setRows([]);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    fetchLanguageWarehouse(lang, { q: "" })
      .then((data) => {
        if (!cancelled) setRows(data);
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [lang]);

  const markKnown = async (row: LangWordRow, known: boolean) => {
    try {
      await postLanguageKnown(lang, row.slug, known);
      setRows((prev) => prev.map((r) => (r.slug === row.slug ? { ...r, known } : r)));
    } catch (e) {
      console.error(e);
    }
  };

  return (
    <div className="lang-warehouse" data-testid="lang-warehouse">
      <div className="lang-page-header">
        <button type="button" className="hud-btn" onClick={onBack}>
          ← {t("back")}
        </button>
        <h2>{t("lang_warehouse")}</h2>
      </div>

      <form
        className="lang-scan-form"
        onSubmit={(e) => {
          e.preventDefault();
          void load(q);
        }}
      >
        <input
          className="lang-scan-input"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder={t("search_placeholder")}
        />
        <button type="submit" className="hud-btn">
          {t("docs_search")}
        </button>
      </form>

      {loading ? (
        <div className="lang-loading">{t("loading")}…</div>
      ) : (
        <ul className="lang-words-list">
          {rows.map((r) => (
            <li key={r.slug} className="lang-word-card">
              <div className="lang-word-main">
                <div className="lang-word-text">
                  <strong className="lang-word-lemma">{r.word}</strong>
                  <span className="muted lang-word-pos">{(r.pos || "").toUpperCase()}</span>
                </div>
                <div className="lang-word-actions">
                  <button type="button" className="hud-btn" onClick={() => onOpenScanner(r.word)}>
                    {t("scan")}
                  </button>
                  <button
                    type="button"
                    className={`hud-btn ${r.known ? "green" : ""}`}
                    onClick={() => void markKnown(r, !r.known)}
                  >
                    {r.known ? t("known") : t("mark_known")}
                  </button>
                </div>
              </div>
              <div className="muted lang-word-translation">{r.translation}</div>
              {r.example ? <div className="muted lang-word-example">„{r.example}“</div> : null}
              {r.ipa ? <div className="muted lang-word-ipa">[{r.ipa}]</div> : null}
            </li>
          ))}
          {!rows.length ? <li className="muted">{t("en_wh_empty")}</li> : null}
        </ul>
      )}
    </div>
  );
}
