/** Страница наборов слов (частотные + CEFR). */
import { useEffect, useState } from "react";
import { t } from "../i18n";
import { speakText } from "../english/speak";
import { useGridNav } from "../english/useGridNav";
import type { LangCode, LanguageProfile, LanguageProgress, LanguageSetSummary  } from "./types";
import { fetchLanguageSetWords, fetchLanguageCefrLevels, fetchLanguageCefrWords, postLanguageKnown } from "./api";

type Tab = "freq" | "cefr";

type Props = {
  lang: LangCode;
  profile: LanguageProfile;
  progress: LanguageProgress;
  settings: LanguageProgress["settings"] | null;
  onOpenScanner: (word: string) => void;
  onStartMission: (setId: string) => void;
  onDuck: (on: boolean) => void;
};

export default function LanguagesSetsPage({ lang, profile, onOpenScanner }: Props) {
  const [activeTab, setActiveTab] = useState<Tab>("freq");
  const [freqData, setFreqData] = useState<LanguageSetSummary[]>([]);
  const [cefrData, setCefrData] = useState<{ total: number; levels: any[] } | null>(null);
  const [selectedSet, setSelectedSet] = useState<LanguageSetSummary | null>(null);
  const [words, setWords] = useState<any[]>([]);
  const [offset, setOffset] = useState(0);
  const [total, setTotal] = useState(0);
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(false);
  const [cefrLevel, setCefrLevel] = useState<string>("");
  const [cefrPage, setCefrPage] = useState(0);
  const [cefrWords, setCefrWords] = useState<any[]>([]);
  const [cefrTotal, setCefrTotal] = useState(0);
  const [cefrPages, setCefrPages] = useState(0);

  const PAGE_SIZE = 24;
  /** Десктоп делит уровень на блоки по 50 слов: `PORTION` в words_page.py. */
  const PORTION = 50;
  const [block, setBlock] = useState(0);

  // Загрузка списка наборов
  useEffect(() => {
    let cancelled = false;
    fetch(`/api/languages/${lang}/sets`, { credentials: "include" })
      .then((r) => r.json())
      .then((data) => {
        if (!cancelled) setFreqData(data);
      })
      .catch(() => {});
    return () => { cancelled = true; };
  }, [lang]);

  // Загрузка CEFR уровней
  useEffect(() => {
    let cancelled = false;
    fetchLanguageCefrLevels(lang)
      .then((data) => {
        if (!cancelled) setCefrData(data);
      })
      .catch(() => {});
    return () => { cancelled = true; };
  }, [lang]);

  // Загрузка слов выбранного частотного набора
  const loadSetWords = async (setId: string, q = "", off = 0) => {
    setLoading(true);
    try {
      const data = await fetchLanguageSetWords(lang, setId, { q, offset: off, limit: PAGE_SIZE });
      setWords(data.items);
      setTotal(data.total);
      setOffset(off);
    } catch (e) {
      console.error(e);
    } finally {
      setLoading(false);
    }
  };

  // Загрузка слов CEFR уровня
  const loadCefrWords = async (level: string, q = "", page = 0) => {
    setLoading(true);
    try {
      const data = await fetchLanguageCefrWords(lang, level, { q, page, page_size: PAGE_SIZE });
      setCefrWords(data.words);
      setCefrTotal(data.total);
      setCefrPages(data.pages);
      setCefrPage(page);
      setCefrLevel(level);
    } catch (e) {
      console.error(e);
    } finally {
      setLoading(false);
    }
  };

  const handleKnown = async (slug: string, known: boolean) => {
    try {
      await postLanguageKnown(lang, slug, known);
      // Обновляем локально
      setWords((prev) => prev.map((w) => (w.slug === slug ? { ...w, known } : w)));
      setCefrWords((prev) => prev.map((w) => (w.slug === slug ? { ...w, known } : w)));
    } catch (e) {
      console.error(e);
    }
  };

  const activeList = selectedSet ? words : cefrWords;
  const { index: navIdx, setIndex: setNavIdx } = useGridNav({
    count: activeList.length,
    cols: 1,
    enabled: activeList.length > 0,
    onActivate: (i) => {
      if (activeList[i]) onOpenScanner(activeList[i].word);
    },
    onPrevPage: () => {
      if (selectedSet && offset > 0) void loadSetWords(selectedSet.id, search, Math.max(0, offset - PAGE_SIZE));
      else if (!selectedSet && cefrLevel && cefrPage > 0) void loadCefrWords(cefrLevel, search, cefrPage - 1);
    },
    onNextPage: () => {
      if (selectedSet && offset + PAGE_SIZE < total) void loadSetWords(selectedSet.id, search, offset + PAGE_SIZE);
      else if (!selectedSet && cefrLevel && cefrPage + 1 < cefrPages) void loadCefrWords(cefrLevel, search, cefrPage + 1);
    },
  });

  const renderWordCard = (word: any, idx: number) => (
    <div key={word.slug} data-grid-nav className={`lang-word-card${idx === navIdx ? " is-kbd-selected" : ""}`} onMouseEnter={() => setNavIdx(idx)}>
      <div className="lang-word-main">
        <div className="lang-word-text">
          <strong className="lang-word-lemma">{word.word}</strong>
          <span className="muted lang-word-pos">{word.pos}</span>
        </div>
        <div className="lang-word-actions">
          <button type="button" className="hud-btn" onClick={() => onOpenScanner(word.word)}>
            {t("scan")}
          </button>
          <button
            type="button"
            className={`hud-btn ${word.known ? "green" : ""}`}
            onClick={() => handleKnown(word.slug, !word.known)}
          >
            {word.known ? t("known") : t("mark_known")}
          </button>
          <button type="button" className="hud-btn" onClick={() => speakText(word.word, lang)}>
            {t("voice")}
          </button>
        </div>
      </div>
      <div className="muted lang-word-translation">{word.translation}</div>
      {word.example && <div className="muted lang-word-example">„{word.example}“</div>}
      {word.ipa && <div className="muted lang-word-ipa">[{word.ipa}]</div>}
    </div>
  );

  return (
    <div className="lang-sets" data-testid="lang-sets">
      <div className="lang-tabs">
        <button
          type="button"
          className={`hud-btn ${activeTab === "freq" ? "amber" : ""}`}
          onClick={() => setActiveTab("freq")}
        >
          {t("frequency_sets")}
        </button>
        {profile.sections.includes("cefr") && (
          <button
            type="button"
            className={`hud-btn ${activeTab === "cefr" ? "amber" : ""}`}
            onClick={() => setActiveTab("cefr")}
          >
            {t("cefr_levels")}
          </button>
        )}
      </div>

      {activeTab === "freq" && (
        <div className="lang-sets-grid">
          {freqData.map((set) => (
            <button
              key={set.id}
              type="button"
              className={`lang-set-card ${selectedSet?.id === set.id ? "selected" : ""}`}
              onClick={() => {
                setSelectedSet(set);
                loadSetWords(set.id);
                setOffset(0);
                setSearch("");
              }}
            >
              <div className="lang-set-header">
                <span className="lang-set-code">{set.id.toUpperCase()}</span>
                <span className="lang-set-pct">{set.pct}%</span>
              </div>
              <div className="lang-set-title">{set.title}</div>
              <div className="lang-set-meta">{set.known} / {set.total} {t("known")}</div>
              <div className="lang-set-bar">
                <div style={{ width: `${set.pct}%` }} />
              </div>
            </button>
          ))}
        </div>
      )}

      {activeTab === "cefr" && cefrData && (
        <div className="lang-cefr-grid">
          {cefrData.levels.map((level) => (
            <button
              key={level.id}
              type="button"
              className={`lang-cefr-card ${cefrLevel === level.id ? "selected" : ""}`}
              onClick={() => {
                loadCefrWords(level.id);
                setCefrPage(0);
                setSearch("");
              }}
            >
              <div className="lang-cefr-title">{level.id}</div>
              <div className="lang-cefr-meta">{level.known} / {level.total} {t("known")}</div>
              <div className="lang-cefr-bar">
                <div style={{ width: `${level.pct}%` }} />
              </div>
            </button>
          ))}
        </div>
      )}

      {/* Список слов */}
      {(selectedSet || cefrLevel) && (
        <div className="lang-words-panel">
          <div className="lang-words-header">
            {cefrLevel && cefrTotal > PORTION && (
              <div className="lang-blocks" data-testid="lang-blocks">
                {Array.from({ length: Math.ceil(cefrTotal / PORTION) }, (_, i) => (
                  <button
                    key={i}
                    type="button"
                    className={`hud-btn lang-block${i === block ? " amber" : ""}`}
                    onClick={() => {
                      setBlock(i);
                      // API принимает номер страницы: блок 50 слов = 50 / PAGE_SIZE страниц.
                      loadCefrWords(cefrLevel, search, Math.floor((i * PORTION) / PAGE_SIZE));
                    }}
                  >
                    {i + 1}
                  </button>
                ))}
              </div>
            )}
            <h3>
              {selectedSet ? selectedSet.title : `${t("cefr_level")} ${cefrLevel}`}
              <span className="muted">
                {" — "}
                {selectedSet
                  ? `${selectedSet.known}/${selectedSet.total}`
                  : cefrTotal > PORTION
                    ? t("lang_block_of")
                        .replace("{0}", String(block + 1))
                        .replace("{1}", String(Math.ceil(cefrTotal / PORTION)))
                        .replace("{2}", String(cefrTotal))
                    : `${cefrTotal} ${t("words")}`}
              </span>
            </h3>
            <div className="lang-words-search">
              <input
                type="text"
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  if (selectedSet) loadSetWords(selectedSet.id, e.target.value, 0);
                  else if (cefrLevel) loadCefrWords(cefrLevel, e.target.value, 0);
                }}
                placeholder={t("search_placeholder")}
              />
            </div>
          </div>

          {loading ? (
            <div className="lang-loading">{t("loading")}…</div>
          ) : (
            <>
              <div className="lang-words-list">
                {(selectedSet ? words : cefrWords).map(renderWordCard)}
              </div>

              <div className="lang-pagination">
                <button
                  type="button"
                  className="hud-btn"
                  disabled={selectedSet ? offset === 0 : cefrPage === 0}
                  onClick={() => {
                    if (selectedSet) loadSetWords(selectedSet.id, search, Math.max(0, offset - PAGE_SIZE));
                    else if (cefrLevel) loadCefrWords(cefrLevel, search, Math.max(0, cefrPage - 1));
                  }}
                >
                  ← {t("prev")}
                </button>
                <span className="lang-page-info">
                  {selectedSet
                    ? `${Math.floor(offset / PAGE_SIZE) + 1} / ${Math.ceil(total / PAGE_SIZE)}`
                    : `${cefrPage + 1} / ${cefrPages}`}
                </span>
                <button
                  type="button"
                  className="hud-btn"
                  disabled={selectedSet ? offset + PAGE_SIZE >= total : cefrPage + 1 >= cefrPages}
                  onClick={() => {
                    if (selectedSet) loadSetWords(selectedSet.id, search, offset + PAGE_SIZE);
                    else if (cefrLevel) loadCefrWords(cefrLevel, search, cefrPage + 1);
                  }}
                >
                  {t("next")} →
                </button>
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
}
