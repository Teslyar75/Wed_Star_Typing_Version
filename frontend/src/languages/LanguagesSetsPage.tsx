/** Страница наборов слов (частотные + CEFR) — разметка как у английской StarsMaps/Cefr. */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { t } from "../i18n";
import { speakText } from "../english/speak";
import { useGridNav } from "../english/useGridNav";
import type { LangCode, LanguageProfile, LanguageProgress, LanguageSetSummary } from "./types";
import {
  fetchLanguageSetWords,
  fetchLanguageCefrLevels,
  fetchLanguageCefrWords,
  postLanguageKnown,
} from "./api";
import LanguagesScannerPage from "./LanguagesScannerPage";

type Tab = "freq" | "cefr";

type Props = {
  lang: LangCode;
  profile: LanguageProfile;
  progress: LanguageProgress;
  settings: LanguageProgress["settings"] | null;
  onOpenScanner: (word: string) => void;
  onWordMission?: (mode: "random" | "speaking" | "reading" | "questions", word: string) => void;
  onStartMission: (setId: string) => void;
  onLearnCards: (setId: string) => void;
  onDuck: (on: boolean) => void;
};

const PAGE_SIZE = 24; // 6×4
const PORTION = 50;

const POS_SHORT: Record<string, string> = {
  noun: "NOUN",
  verb: "VERB",
  adjective: "ADJ",
  adverb: "ADVERB",
  pronoun: "PRONOUN",
  preposition: "PREP",
  conjunction: "CONJ",
  interjection: "INTERJ",
  determiner: "DET",
  numeral: "NUM",
  particle: "PART",
};

const DIFF_RU: Record<string, string> = {
  easy: "лёгкое",
  medium: "среднее",
  tricky: "трудное",
};

export default function LanguagesSetsPage({
  lang,
  profile,
  progress,
  settings,
  onStartMission,
  onLearnCards,
  onDuck,
  onWordMission,
}: Props) {
  const [activeTab, setActiveTab] = useState<Tab>("freq");
  const [freqData, setFreqData] = useState<LanguageSetSummary[]>([]);
  const [cefrData, setCefrData] = useState<{ total: number; levels: any[] } | null>(null);
  const [selectedSet, setSelectedSet] = useState<LanguageSetSummary | null>(null);
  const [cefrLevel, setCefrLevel] = useState<string>("");
  const [words, setWords] = useState<any[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(0);
  const [pages, setPages] = useState(1);
  const [search, setSearch] = useState("");
  [PORTION];
  const [loading, setLoading] = useState(false);
  const [block, setBlock] = useState(0);
  const [blocks, setBlocks] = useState(1);
  const [flipped, setFlipped] = useState<Record<string, boolean>>({});
  const [scanWord, setScanWord] = useState("");
  const gridRef = useRef<HTMLDivElement | null>(null);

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
  const loadSetWords = useCallback(
    async (setId: string, q = "", p = 0) => {
      setLoading(true);
      try {
        const data = await fetchLanguageSetWords(lang, setId, { q, offset: p * PAGE_SIZE, limit: PAGE_SIZE });
        setWords(data.items);
        setTotal(data.total);
        setPages(Math.max(1, Math.ceil((data.total ?? 0) / PAGE_SIZE)));
        setPage(p);
      } catch (e) {
        console.error(e);
      } finally {
        setLoading(false);
      }
    },
    [lang],
  );

  // Загрузка слов CEFR уровня
  const loadCefrWords = useCallback(
    async (level: string, q = "", b = 0, p = 0) => {
      setLoading(true);
      try {
        const data = await fetchLanguageCefrWords(lang, level, { q, page: p, page_size: PAGE_SIZE });
        setWords(data.words);
        setTotal(data.total);
        setPages(data.pages ?? 1);
        setPage(data.page ?? 0);
        setCefrLevel(level);
        const portionCount = Math.max(1, Math.ceil((data.total || 0) / PORTION));
        setBlock(typeof data.block === "number" ? data.block : b);
        setBlocks(typeof data.blocks === "number" ? data.blocks : portionCount);
      } catch (e) {
        console.error(e);
      } finally {
        setLoading(false);
      }
    },
    [lang],
  );

  useEffect(() => {
    if (activeTab !== "freq" || selectedSet || freqData.length === 0) return;
    const first = freqData[0];
    setSelectedSet(first);
    void loadSetWords(first.id);
  }, [activeTab, selectedSet, freqData, loadSetWords]);

  useEffect(() => {
    if (activeTab !== "cefr" || cefrLevel || !cefrData?.levels?.length) return;
    const first = cefrData.levels.find((lv: { unlocked?: boolean; id: string }) => lv.unlocked !== false) || cefrData.levels[0];
    if (first?.id) void loadCefrWords(first.id);
  }, [activeTab, cefrLevel, cefrData, loadCefrWords]);

  const handleKnown = async (slug: string, known: boolean) => {
    try {
      await postLanguageKnown(lang, slug, known);
      setWords((prev) =>
        known
          ? prev.filter((w) => (w.slug ?? w.id) !== slug)
          : prev.map((w) => ((w.slug ?? w.id) === slug ? { ...w, known } : w)),
      );
    } catch (e) {
      console.error(e);
    }
  };

  const activeList = words.filter((w) => !w.known);
  useEffect(() => {
    const list = words.filter((w) => !w.known);
    if (!list.length) return;
    if (!list.some((w) => w.word === scanWord)) setScanWord(String(list[0].word || ""));
  }, [words, scanWord]);
  const { index: navIdx, setIndex: setNavIdx } = useGridNav({
    count: activeList.length,
    cols: 1,
    enabled: activeList.length > 0,
    onActivate: (i) => {
      if (activeList[i]) setScanWord(activeList[i].word);
    },
    onPrevPage: () => {
      if (selectedSet && page > 0) void loadSetWords(selectedSet.id, search, page - 1);
      else if (!selectedSet && cefrLevel && page > 0) void loadCefrWords(cefrLevel, search, block, page - 1);
      else if (!selectedSet && cefrLevel && block > 0) void loadCefrWords(cefrLevel, search, block - 1, 0);
    },
    onNextPage: () => {
      if (selectedSet && page + 1 < pages) void loadSetWords(selectedSet.id, search, page + 1);
      else if (!selectedSet && cefrLevel && page + 1 < pages) void loadCefrWords(cefrLevel, search, block, page + 1);
      else if (!selectedSet && cefrLevel && block + 1 < blocks) void loadCefrWords(cefrLevel, search, block + 1, 0);
    },
  });

  const curSet = selectedSet;
  const curCefr = cefrData?.levels.find((l) => l.id === cefrLevel);
  const knownN = curSet?.known ?? curCefr?.known ?? 0;
  const totalN = curSet?.total ?? curCefr?.total ?? 0;
  const pct = Math.round((knownN / Math.max(1, totalN)) * 100);
  const title = curSet?.title ?? curCefr?.id ?? cefrLevel ?? t("frequency_sets");

  const renderWordCard = useCallback(
    (word: any, idx: number) => {
      const d = (word.difficulty || "medium").toLowerCase();
      const posLabel = POS_SHORT[(word.pos || "").toLowerCase()] || (word.pos || "?").toUpperCase();
      const diffLabel = DIFF_RU[d] || d;
      const isFlip = !!flipped[word.slug ?? word.id];
      const back = (word.translation || word.ru || "") + (word.definition ? " — " + word.definition : "") || "—";
      return (
        <article
          key={word.slug ?? word.id}
          data-grid-nav
          className={`lang-sm-tile${word.word === scanWord ? " on" : ""}${word.known ? " known" : ""}${idx === navIdx ? " is-kbd-selected" : ""}`}
          onMouseEnter={() => setNavIdx(idx)}
        >
          <button type="button" className="lang-sm-tile-body" onClick={() => setScanWord(word.word)}>
            <span className="lang-sm-rank mono">#{word.rank ?? word.id ?? idx + 1}</span>
            <span
              className="lang-sm-flip"
              role="presentation"
              onClick={(e) => {
                e.stopPropagation();
                setFlipped((f) => ({ ...f, [word.slug ?? word.id]: !f[word.slug ?? word.id] }));
              }}
            >
              ⟳
            </span>
            {isFlip ? (
              <p className="lang-sm-def">{back}</p>
            ) : (
              <>
                <strong className="lang-sm-word">{word.word}</strong>
                <div className="lang-sm-tags">
                  <span className="lang-sm-tag">{posLabel}</span>
                  <span className={`lang-sm-tag diff-${d}`}>{diffLabel}</span>
                </div>
              </>
            )}
          </button>
          <div className="lang-sm-tile-foot">
            <button
              type="button"
              className={`lang-sm-act ${word.known ? "ok" : ""}`}
              onClick={() => void handleKnown(word.slug ?? word.id, !word.known)}
            >
              {word.known ? "✓ ЗНАЮ" : "✓ знаю"}
            </button>
            <button type="button" className="lang-sm-act list" onClick={() => void speakText(word.word, lang)}>
              ⋱
            </button>
          </div>
        </article>
      );
    },
    [flipped, navIdx, setNavIdx, lang, scanWord],
  );

  return (
    <section className="lang-sets en-sets-split" data-testid="lang-sets">
      <aside className="en-sets-split-side">
        <div className="lang-tabs">
          <button
            type="button"
            className={`lang-sm-chip ${activeTab === "freq" ? "on" : ""}`}
            onClick={() => {
              setActiveTab("freq");
              setSelectedSet(null);
              setCefrLevel("");
            }}
          >
            {t("frequency_sets")}
          </button>
          {profile.sections.includes("cefr") && (
            <button
              type="button"
              className={`lang-sm-chip ${activeTab === "cefr" ? "on" : ""}`}
              onClick={() => {
                setActiveTab("cefr");
                setSelectedSet(null);
              }}
            >
              {t("cefr_levels")}
            </button>
          )}
        </div>
        <p className="en-sets-split-wait">
          {title} · {knownN} / {totalN} · {pct}%
        </p>
        <div className="en-sets-split-sets">
          {activeTab === "freq"
            ? freqData.map((s) => (
                <button
                  key={s.id}
                  type="button"
                  className={`hud-btn en-sets-split-set ${selectedSet?.id === s.id ? "amber" : ""}`}
                  onClick={() => {
                    setSelectedSet(s);
                    setPage(0);
                    setSearch("");
                    void loadSetWords(s.id);
                  }}
                >
                  {s.id.toUpperCase()}
                </button>
              ))
            : cefrData?.levels.map((lv) => (
                <button
                  key={lv.id}
                  type="button"
                  className={`hud-btn en-sets-split-set ${cefrLevel === lv.id ? "amber" : ""}`}
                  disabled={!lv.unlocked}
                  onClick={() => {
                    setCefrLevel(lv.id);
                    setPage(0);
                    setSearch("");
                    void loadCefrWords(lv.id);
                  }}
                >
                  {lv.id}
                </button>
              ))}
        </div>
        <form className="en-sets-split-search" onSubmit={(e) => e.preventDefault()}>
          <input
            className="en-scan-input"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(0);
              if (selectedSet) void loadSetWords(selectedSet.id, e.target.value, 0);
              else if (cefrLevel) void loadCefrWords(cefrLevel, e.target.value, 0, 0);
            }}
            aria-label={t("search_word")}
            placeholder={t("search_word")}
          />
        </form>
        {cefrLevel && totalN > PORTION && (
          <div className="lang-blocks" data-testid="lang-blocks">
            {Array.from({ length: Math.ceil(totalN / PORTION) }, (_, i) => (
              <button
                key={i}
                type="button"
                className={`hud-btn lang-block${i === block ? " amber" : ""}`}
                onClick={() => {
                  void loadCefrWords(cefrLevel, search, i, Math.floor((i * PORTION) / PAGE_SIZE));
                }}
              >
                {i + 1}
              </button>
            ))}
            <span className="muted">
              {t("lang_block_of")
                .replace("{0}", String(block + 1))
                .replace("{1}", String(Math.ceil(totalN / PORTION)))
                .replace("{2}", String(totalN))}
            </span>
          </div>
        )}
        {!loading && (
          <div ref={gridRef} className="en-sets-split-list" data-testid="lang-sm-grid">
            {activeList.map((w, idx) => renderWordCard(w, idx))}
          </div>
        )}
        {!loading && activeList.length > 0 && (
          <footer className="lang-sm-foot">
            <div className="lang-sm-pager">
              <button
                type="button"
                className="lang-sm-chip"
                disabled={selectedSet ? page <= 0 : page <= 0 && block <= 0}
                onClick={() => {
                  if (selectedSet && page > 0) void loadSetWords(selectedSet.id, search, page - 1);
                  else if (!selectedSet && cefrLevel && page > 0) void loadCefrWords(cefrLevel, search, block, page - 1);
                  else if (!selectedSet && cefrLevel && block > 0) void loadCefrWords(cefrLevel, search, block - 1, 0);
                }}
              >
                ◀
              </button>
              <span className="mono">
                {t("page").replace("{0}", String(page + 1)).replace("{1}", String(pages))}
              </span>
              <button
                type="button"
                className="lang-sm-chip"
                disabled={selectedSet ? page + 1 >= pages : page + 1 >= pages && block + 1 >= blocks}
                onClick={() => {
                  if (selectedSet && page + 1 < pages) void loadSetWords(selectedSet.id, search, page + 1);
                  else if (!selectedSet && cefrLevel && page + 1 < pages)
                    void loadCefrWords(cefrLevel, search, block, page + 1);
                  else if (!selectedSet && cefrLevel && block + 1 < blocks)
                    void loadCefrWords(cefrLevel, search, block + 1, 0);
                }}
              >
                ▶
              </button>
            </div>
            <div className="lang-sm-cta">
              <button
                type="button"
                className="lang-sm-chip"
                onClick={() => {
                  if (selectedSet) onLearnCards(selectedSet.id);
                  else if (cefrLevel) onLearnCards("cefr-" + cefrLevel.toLowerCase().replace(".", "-"));
                }}
              >
                {t("learn_cards")}
              </button>
              <button
                type="button"
                className="lang-sm-chip"
                onClick={() => {
                  if (selectedSet) onStartMission(selectedSet.id);
                  else if (cefrLevel) onStartMission("cefr-" + cefrLevel.toLowerCase().replace(".", "-"));
                }}
              >
                {t("mission_set")}
              </button>
            </div>
          </footer>
        )}
      </aside>
      <div className="en-sets-split-scan">
        <LanguagesScannerPage
          key={`${lang}:${scanWord}`}
          lang={lang}
          initialQuery={scanWord}
          _onDuck={onDuck}
          backPage="sets"
          onBack={() => undefined}
          _onNeighborWord={(w) => setScanWord(w)}
          neighbors={activeList.map((w) => String(w.word || ""))}
          onStartMission={(mode, word) => onWordMission?.(mode, word)}
          embedded
        />
      </div>
    </section>
  );
}
