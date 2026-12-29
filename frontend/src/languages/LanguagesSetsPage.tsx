/** Наборы слов (частотные + CEFR) и сканер на одном экране — тот же макет, что у английского SetsScannerSplit.
 *  Десктоп — эталон: список карточек строится порциями по CHUNK=30, уровень CEFR делится на блоки по 50 слов. */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { usePlace } from "../shell/place";
import { t } from "../i18n";
import { CHUNK, nearBottom } from "../english/lazyChunk";
import { speakText } from "../english/speak";
import { useGridNav } from "../english/useGridNav";
import type {
  LangCode,
  LanguageCefrLevelsResponse,
  LanguageProfile,
  LanguageSetSummary,
  LanguageWord,
} from "./types";
import {
  fetchLanguageSetWords,
  fetchLanguageCefrLevels,
  fetchLanguageCefrWords,
  postLanguageMark,
} from "./api";
import { PROGRESS_EVENT } from "../mobileModule/moduleBridge";
import LanguagesScannerPage from "./LanguagesScannerPage";
import { EMPTY_COUNTS, movedCounts, SortActions, SortTabs, type SortCounts, type SortMark, type SortView } from "../english/SortViews";

type Tab = "freq" | "cefr";

type Props = {
  lang: LangCode;
  profile: LanguageProfile;
  /** Начальная вкладка (из «Уроков»: CEFR или частотные наборы). */
  initialTab?: Tab;
  onWordMission?: (mode: "random" | "speaking" | "reading" | "questions", word: string) => void;
  onStartMission: (setId: string) => void;
  onLearnCards: (setId: string) => void;
  onDuck: (on: boolean) => void;
  /** слово, открытое извне (поиск в шапке, Лог, Склад…) */
  initialWord?: string;
  /** слово задано извне — не подменять его первым словом набора */
  pinWord?: boolean;
  /** «Назад» на вкладку, откуда открыли слово (если пришли не из самих наборов) */
  onBack?: () => void;
};

/** Блок уровня CEFR — как на десктопе. */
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
  initialTab = "freq",
  onStartMission,
  onLearnCards,
  onDuck,
  onWordMission,
  initialWord = "",
  pinWord = false,
  onBack,
}: Props) {
  const [activeTab, setActiveTab] = useState<Tab>(initialTab);
  usePlace("sets", ([id]) => setActiveTab(id as Tab));
  const [freqData, setFreqData] = useState<LanguageSetSummary[]>([]);
  const [cefrData, setCefrData] = useState<LanguageCefrLevelsResponse | null>(null);
  const [selectedSet, setSelectedSet] = useState<LanguageSetSummary | null>(null);
  const [cefrLevel, setCefrLevel] = useState<string>("");
  const [words, setWords] = useState<LanguageWord[]>([]);
  const [total, setTotal] = useState(0);
  /** сколько слов уже выдано на экран из загруженного блока CEFR (порциями по CHUNK) */
  const [shown, setShown] = useState(CHUNK);
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(false);
  const [more, setMore] = useState(false);
  const [block, setBlock] = useState(0);
  const [blocks, setBlocks] = useState(1);
  const [view, setView] = useState<SortView>("main");
  const [counts, setCounts] = useState<SortCounts>(EMPTY_COUNTS);
  const [flipped, setFlipped] = useState<Record<string, boolean>>({});
  const [scanWord, setScanWord] = useState(initialWord);
  const [focus, setFocus] = useState(false);
  const gridRef = useRef<HTMLDivElement | null>(null);
  const genRef = useRef(0);
  const fetchedRef = useRef(0);
  const pinRef = useRef(pinWord);

  // слово пришло извне, когда экран уже открыт
  useEffect(() => {
    if (!pinWord || !initialWord) return;
    pinRef.current = true;
    setScanWord(initialWord);
  }, [pinWord, initialWord]);

  // Загрузка списка наборов
  useEffect(() => {
    let cancelled = false;
    fetch(`/api/languages/${lang}/sets`, { credentials: "include" })
      .then((r) => r.json())
      .then((data) => {
        if (!cancelled && Array.isArray(data)) setFreqData(data);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [lang]);

  // Загрузка CEFR уровней
  useEffect(() => {
    let cancelled = false;
    fetchLanguageCefrLevels(lang)
      .then((data) => {
        if (!cancelled) setCefrData(data);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [lang]);

  /** Частотный набор: порция CHUNK с сервера; append — дозагрузка при прокрутке вниз. */
  const loadSetWords = useCallback(
    async (setId: string, q = "", offset = 0, append = false) => {
      const my = append ? genRef.current : ++genRef.current;
      if (append) setMore(true);
      else setLoading(true);
      try {
        const data = await fetchLanguageSetWords(lang, setId, { q, offset, limit: CHUNK, mark: view });
        if (my !== genRef.current) return;
        const items = data.items || [];
        fetchedRef.current = offset + items.length;
        setWords((prev) => (append ? prev.concat(items) : items));
        if (data.marks) setCounts(data.marks);
        setTotal(data.total ?? 0);
      } catch (e) {
        console.error(e);
      } finally {
        if (my === genRef.current) {
          setLoading(false);
          setMore(false);
        }
      }
    },
    [lang],
  );

  /** Блок CEFR (50 слов, как на десктопе) целиком; на экран он выдаётся порциями по CHUNK. */
  const loadCefrBlock = useCallback(
    async (level: string, q = "", b = 0) => {
      const my = ++genRef.current;
      setLoading(true);
      try {
        const data = await fetchLanguageCefrWords(lang, level, { q, page: b, page_size: PORTION, mark: view });
        if (my !== genRef.current) return;
        setWords(data.words || []);
        if (data.marks) setCounts(data.marks);
        setTotal(data.total ?? 0);
        setCefrLevel(level);
        setBlock(b);
        setBlocks(Math.max(1, Math.ceil((data.total || 0) / PORTION)));
        setShown(CHUNK);
      } catch (e) {
        console.error(e);
      } finally {
        if (my === genRef.current) setLoading(false);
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
    const first = cefrData.levels.find((lv) => lv.unlocked !== false) || cefrData.levels[0];
    if (first?.id) void loadCefrBlock(first.id);
  }, [activeTab, cefrLevel, cefrData, loadCefrBlock]);

  const handleMark = async (slug: string, mark: SortMark) => {
    try {
      await postLanguageMark(lang, slug, mark);
      setWords((prev) => prev.filter((w) => w.slug !== slug));
      fetchedRef.current = Math.max(0, fetchedRef.current - 1);
      setTotal((n) => Math.max(0, n - 1));
      setCounts((c) => movedCounts(c, view, mark));
    } catch (e) {
      console.error(e);
    }
  };

  const isFreq = !!selectedSet;
  const hasMore = isFreq ? fetchedRef.current < total : shown < words.length;

  const activeList = useMemo(
    () => (isFreq ? words : words.slice(0, shown)),
    [isFreq, words, shown],
  );

  useEffect(() => {
    if (!activeList.length) return;
    if (pinRef.current && scanWord) return;
    if (!activeList.some((w) => w.word === scanWord)) setScanWord(String(activeList[0].word || ""));
  }, [activeList, scanWord]);

  const pickWord = (w: string) => {
    pinRef.current = false;
    setScanWord(w);
  };

  const loadMore = () => {
    if (loading || more || !hasMore) return;
    if (isFreq && selectedSet) void loadSetWords(selectedSet.id, search, fetchedRef.current, true);
    else setShown((n) => n + CHUNK);
  };

  const onListScroll = () => {
    const el = gridRef.current;
    if (el && nearBottom(el)) loadMore();
  };

  const stepBlock = (dir: number) => {
    if (isFreq || !cefrLevel) return;
    const next = block + dir;
    if (next < 0 || next >= blocks) return;
    void loadCefrBlock(cefrLevel, search, next);
  };

  const { index: navIdx, setIndex: setNavIdx } = useGridNav({
    count: activeList.length,
    cols: 1,
    enabled: activeList.length > 0,
    onActivate: (i) => {
      if (activeList[i]) pickWord(activeList[i].word);
    },
    onPrevPage: () => stepBlock(-1),
    onNextPage: () => (isFreq ? loadMore() : stepBlock(1)),
  });

  const curSet = selectedSet;
  const curCefr = cefrData?.levels.find((l) => l.id === cefrLevel);
  const knownN = curSet?.known ?? curCefr?.known ?? 0;
  const totalN = curSet?.total ?? curCefr?.total ?? 0;
  const pct = Math.round((knownN / Math.max(1, totalN)) * 100);
  const title = curSet?.title ?? curCefr?.id ?? cefrLevel ?? t("frequency_sets");
  const levelKey = cefrLevel ? "cefr-" + cefrLevel.toLowerCase().replace(".", "-") : "";

  const reload = (q: string) => {
    if (selectedSet) void loadSetWords(selectedSet.id, q, 0);
    else if (cefrLevel) void loadCefrBlock(cefrLevel, q, 0);
  };

  // Сменили раздел — перечитать открытый набор или уровень.
  const shownView = useRef(view);
  useEffect(() => {
    if (shownView.current === view) return;
    shownView.current = view;
    pinRef.current = false;
    reload(search);
  });

  // Отметили в сканере или в «Мобильном модуле»: перечитать раздел, слово в сканере оставить.
  const reloadRef = useRef(() => undefined as void);
  reloadRef.current = () => {
    pinRef.current = true;
    reload(search);
  };
  useEffect(() => {
    const on = () => reloadRef.current();
    window.addEventListener(PROGRESS_EVENT, on);
    return () => window.removeEventListener(PROGRESS_EVENT, on);
  }, []);

  const renderWordCard = (word: LanguageWord, idx: number) => {
    const d = (word.difficulty || "medium").toLowerCase();
    const posLabel = POS_SHORT[(word.pos || "").toLowerCase()] || (word.pos || "?").toUpperCase();
    const diffLabel = DIFF_RU[d] || d;
    const isFlip = !!flipped[word.slug];
    const back = (word.translation || word.ru || "") + (word.definition ? " — " + word.definition : "") || "—";
    return (
      <article
        key={word.slug}
        data-grid-nav
        className={`lang-sm-tile${word.word === scanWord ? " on" : ""}${word.known ? " known" : ""}${idx === navIdx ? " is-kbd-selected" : ""}`}
        onMouseEnter={() => setNavIdx(idx)}
      >
        <button type="button" className="lang-sm-tile-body" onClick={() => pickWord(word.word)}>
          <span className="lang-sm-rank mono">#{word.rank ?? word.id ?? idx + 1}</span>
          <span
            className="lang-sm-flip"
            role="presentation"
            onClick={(e) => {
              e.stopPropagation();
              setFlipped((f) => ({ ...f, [word.slug]: !f[word.slug] }));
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
          <SortActions view={view} className="lang-sm-act" onMark={(m) => void handleMark(word.slug, m)} />
          <button type="button" className="lang-sm-act list" onClick={() => void speakText(word.word, lang)}>
            ⋱
          </button>
        </div>
      </article>
    );
  };

  return (
    <section className="lang-sets en-sets-split" data-testid="lang-sets">
      <aside className="en-sets-split-side">
        <div className="lang-tabs">
          <button
            type="button"
            className={`lang-sm-chip ${activeTab === "freq" ? "on" : ""}`}
            onClick={() => {
              pinRef.current = false;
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
                pinRef.current = false;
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
                    pinRef.current = false;
                    setSelectedSet(s);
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
                    pinRef.current = false;
                    setCefrLevel(lv.id);
                    setSearch("");
                    void loadCefrBlock(lv.id);
                  }}
                >
                  {lv.id}
                </button>
              ))}
        </div>
        <SortTabs view={view} counts={counts} onView={setView} />
        <form className="en-sets-split-search" onSubmit={(e) => e.preventDefault()}>
          <input
            className="en-scan-input"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              reload(e.target.value);
            }}
            aria-label={t("search_word")}
            placeholder={t("search_word")}
          />
        </form>
        {!isFreq && cefrLevel && blocks > 1 && (
          <div className="lang-blocks" data-testid="lang-blocks">
            {Array.from({ length: blocks }, (_, i) => (
              <button
                key={i}
                type="button"
                className={`hud-btn lang-block${i === block ? " amber" : ""}`}
                onClick={() => void loadCefrBlock(cefrLevel, search, i)}
              >
                {i + 1}
              </button>
            ))}
            <span className="muted">
              {t("lang_block_of")
                .replace("{0}", String(block + 1))
                .replace("{1}", String(blocks))
                .replace("{2}", String(total))}
            </span>
          </div>
        )}
        {!loading && (
          <div ref={gridRef} className="en-sets-split-list" data-testid="lang-sm-grid" onScroll={onListScroll}>
            {activeList.map((w, idx) => renderWordCard(w, idx))}
            {more ? <p className="muted en-sets-split-err">…</p> : null}
          </div>
        )}
        {!loading && activeList.length > 0 && (selectedSet || levelKey) && (
          <footer className="lang-sm-foot">
            <div className="lang-sm-cta">
              <button
                type="button"
                className="lang-sm-chip"
                onClick={() => onLearnCards(selectedSet ? selectedSet.id : levelKey)}
              >
                {t("learn_cards")}
              </button>
              <button
                type="button"
                className="lang-sm-chip"
                onClick={() => onStartMission(selectedSet ? selectedSet.id : levelKey)}
              >
                {t("mission_set")}
              </button>
            </div>
          </footer>
        )}
      </aside>
      <div className="en-sets-split-scan">
        <LanguagesScannerPage
          key={lang}
          lang={lang}
          initialQuery={scanWord}
          initialFocus={focus}
          onFocusChange={setFocus}
          _onDuck={onDuck}
          onBack={onBack}
          _onNeighborWord={pickWord}
          neighbors={activeList.map((w) => String(w.word || ""))}
          onStartMission={(mode, word) => onWordMission?.(mode, word)}
        />
      </div>
    </section>
  );
}
