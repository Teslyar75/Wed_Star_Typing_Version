/** Наборы и сканер в одном окне: слева слова набора, справа весь сканер. */
import { useCallback, useEffect, useRef, useState } from "react";
import { t } from "../i18n";
import { PROGRESS_EVENT } from "../mobileModule/moduleBridge";
import { CHUNK, nearBottom } from "./lazyChunk";
import ScannerPage from "./ScannerPage";
import type { EnWord } from "./types";
import { EMPTY_COUNTS, movedCounts, SortActions, SortTabs, type SortCounts, type SortMark, type SortView } from "./SortViews";

type SetInfo = { id: string; code: string; name: string; unlocked?: boolean; hint?: string };

type MissionMode = "random" | "speaking" | "reading" | "questions";

type Source = "std" | "cefr";

type Props = {
  source?: Source;
  currentSet?: string;
  initialWord?: string;
  /** слово задано извне (открыто из другой вкладки) — не подменять его первым словом набора */
  pinWord?: boolean;
  onSetChange?: (setId: string) => void;
  onDuck?: (on: boolean) => void;
  ttsRate?: number;
  onBack?: () => void;
  onStartMission?: (mode: MissionMode, word: string) => void;
};

const FALLBACK_LV = ["A1", "A2", "B1.1", "B1.2", "B2.1", "B2.2", "C1", "C2"];

function cefrKey(level: string): string {
  return "cefr-" + level.toLowerCase().replace(".", "-");
}

function levelOf(setId: string): string {
  const raw = (setId || "").toLowerCase();
  if (!raw.startsWith("cefr-")) return "A1";
  const tail = raw.slice(5);
  const parts = tail.split("-");
  if (parts.length === 2 && /^\d+$/.test(parts[1])) return `${parts[0].toUpperCase()}.${parts[1]}`;
  return tail.toUpperCase();
}

const POS_SHORT: Record<string, string> = {
  noun: "NOUN",
  n: "NOUN",
  verb: "VERB",
  v: "VERB",
  adjective: "ADJ",
  adj: "ADJ",
  adverb: "ADVERB",
  adv: "ADVERB",
  pronoun: "PRONOUN",
  preposition: "PREP",
  prep: "PREP",
  conjunction: "CONJ",
  interjection: "INTERJ",
  determiner: "DET",
};

const DIFF_RU: Record<string, string> = {
  easy: "ЛЁГКОЕ",
  medium: "СРЕДНЕЕ",
  tricky: "ТРУДНОЕ",
};

export default function SetsScannerSplit({
  source = "std",
  currentSet = "top-1000",
  initialWord = "",
  pinWord = false,
  onSetChange,
  onDuck,
  ttsRate = 1,
  onBack,
  onStartMission,
}: Props) {
  const chipOf = (id: string) => (source === "cefr" ? levelOf(id) : id);
  const [sets, setSets] = useState<SetInfo[]>([]);
  const [setId, setSetId] = useState(chipOf(currentSet));
  const [q, setQ] = useState("");
  const [query, setQuery] = useState("");
  const [items, setItems] = useState<EnWord[]>([]);
  const [total, setTotal] = useState(0);
  const [word, setWord] = useState(initialWord);
  const [flipped, setFlipped] = useState<Record<string, boolean>>({});
  const [view, setView] = useState<SortView>("main");
  const [counts, setCounts] = useState<SortCounts>(EMPTY_COUNTS);
  const [focus, setFocus] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const offsetRef = useRef(0);
  const listRef = useRef<HTMLDivElement | null>(null);
  const genRef = useRef(0);
  const pickedRef = useRef(pinWord);

  // слово из поиска/другой вкладки пришло, когда экран уже открыт
  useEffect(() => {
    if (!pinWord || !initialWord) return;
    pickedRef.current = true;
    setWord((cur) => (cur === initialWord ? cur : initialWord));
  }, [pinWord, initialWord]);

  useEffect(() => {
    setSetId(chipOf(currentSet));
  }, [currentSet, source]);

  useEffect(() => {
    const ac = new AbortController();
    void (async () => {
      try {
        if (source === "cefr") {
          const r = await fetch("/api/english/cefr/levels", { credentials: "include", signal: ac.signal });
          const j = r.ok ? ((await r.json()) as { levels?: { id: string; title?: string; unlocked?: boolean; hint?: string }[] }) : {};
          const rows: { id: string; title?: string; unlocked?: boolean; hint?: string }[] = j.levels?.length
            ? j.levels
            : FALLBACK_LV.map((id) => ({ id, title: id, unlocked: id === "A1" }));
          if (!ac.signal.aborted) {
            setSets(rows.map((lv) => ({ id: lv.id, code: lv.id, name: lv.title || lv.id, unlocked: lv.unlocked !== false, hint: lv.hint })));
          }
          return;
        }
        const r = await fetch("/api/english/sets", { credentials: "include", signal: ac.signal });
        if (r.ok) setSets(await r.json());
      } catch {
        /* список наборов не обязателен для сканера */
      }
    })();
    return () => ac.abort();
  }, [source]);

  const load = useCallback(
    async (offset: number, replace: boolean) => {
      const my = replace ? ++genRef.current : genRef.current;
      setBusy(true);
      setErr("");
      try {
        const params = new URLSearchParams({
          limit: String(CHUNK),
          offset: String(offset),
          sort: "freq",
          length: "all",
          seed: "1",
          mark: view,
        });
        if (query.trim()) params.set("q", query.trim());
        const path = source === "cefr" ? "cefr" : "set";
        const r = await fetch(`/api/english/${path}/${encodeURIComponent(setId)}?${params}`, {
          credentials: "include",
        });
        if (r.status === 403) {
          const j = (await r.json().catch(() => ({}))) as { detail?: string };
          setErr(typeof j.detail === "string" ? j.detail : "set locked");
          if (replace) {
            setItems([]);
            setTotal(0);
          }
          return;
        }
        if (my !== genRef.current) return;
        if (!r.ok) throw new Error(await r.text());
        const j = (await r.json()) as {
          items?: EnWord[];
          words?: (EnWord & { ru?: string })[];
          total?: number;
          marks?: SortCounts;
          unlocked?: boolean;
          hint?: string;
        };
        if (my !== genRef.current) return;
        if (j.unlocked === false) {
          setErr(j.hint || "");
          if (replace) {
            setItems([]);
            setTotal(0);
            setCounts(EMPTY_COUNTS);
            setWord("");
          }
          return;
        }
        const next: EnWord[] =
          j.items || (j.words || []).map((w) => ({ ...w, translation: w.translation || w.ru || "" }));
        if (j.marks) setCounts(j.marks);
        offsetRef.current = offset + next.length;
        setTotal(j.total || 0);
        setItems((prev) => (replace ? next : prev.concat(next)));
        if (replace) {
          setWord((cur) => {
            if (pickedRef.current && cur) return cur;
            if (cur && next.some((w) => w.word === cur)) return cur;
            return next[0]?.word || initialWord || cur || "";
          });
        }
      } catch (e) {
        if ((e as { name?: string }).name === "AbortError") return;
        setErr(e instanceof Error ? e.message : String(e));
      } finally {
        setBusy(false);
      }
    },
    [setId, query, initialWord, source, view],
  );

  useEffect(() => {
    offsetRef.current = 0;
    void load(0, true);
  }, [load]);

  const onListScroll = () => {
    const el = listRef.current;
    if (!el || busy) return;
    if (items.length >= total) return;
    if (nearBottom(el)) {
      void load(offsetRef.current, false);
    }
  };

  const pickSet = (id: string) => {
    pickedRef.current = false;
    setSetId(id);
    setWord("");
    onSetChange?.(source === "cefr" ? cefrKey(id) : id);
  };

  const wordKey = (w: EnWord) => w.slug || `${w.id}:${w.word}:${w.rank || 0}`;

  const ensureId = async (w: EnWord): Promise<number> => {
    if (w.id) return w.id;
    const r = await fetch("/api/english/ensure-word", {
      method: "POST",
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        word: w.word,
        slug: w.slug || w.word.toLowerCase(),
        pos: w.pos || "",
        translation: w.translation || "",
        definition: w.definition || "",
        ipa: w.ipa || "",
        difficulty: w.difficulty || "",
      }),
    });
    if (!r.ok) return 0;
    const j = (await r.json()) as { id?: number };
    return j.id || 0;
  };

  const pickWord = (next: string) => {
    pickedRef.current = true;
    setWord(next);
  };

  /** Переложить слово в другой раздел: из показанного списка оно уходит, сканер открывает соседнее. */
  const markWord = async (w: EnWord, mark: SortMark) => {
    const id = await ensureId(w);
    if (!id) return;
    const r = await fetch("/api/english/mark", {
      method: "POST",
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ word_id: id, mark }),
    });
    if (!r.ok) return;
    const key = wordKey(w);
    const at = items.findIndex((x) => wordKey(x) === key);
    const rest = items.filter((x) => wordKey(x) !== key);
    setItems((prev) => prev.filter((x) => wordKey(x) !== key));
    offsetRef.current = Math.max(0, offsetRef.current - 1);
    setTotal((n) => Math.max(0, n - 1));
    setCounts((c) => movedCounts(c, view, mark));
    if (word === w.word) pickWord(rest[Math.min(Math.max(0, at), rest.length - 1)]?.word || "");
    if (rest.length < CHUNK / 2 && rest.length < total - 1) void load(offsetRef.current, false);
  };

  // Отметили в сканере или в «Мобильном модуле»: перечитать раздел, слово в сканере оставить.
  const resync = useCallback(() => {
    pickedRef.current = true;
    void load(0, true);
  }, [load]);
  useEffect(() => {
    window.addEventListener(PROGRESS_EVENT, resync);
    return () => window.removeEventListener(PROGRESS_EVENT, resync);
  }, [resync]);

  const toList = async (w: EnWord) => {
    const id = await ensureId(w);
    if (!id) return;
    const lists = await (await fetch("/api/english/lists", { credentials: "include" })).json();
    const fav = Array.isArray(lists) ? lists.find((x: { kind: string }) => x.kind === "favorite") || lists[0] : null;
    if (!fav) return;
    await fetch(`/api/english/lists/${fav.id}/words`, {
      method: "POST",
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ word_id: id }),
    });
  };

  const scanSet = source === "cefr" ? cefrKey(setId) : setId;

  return (
    <section className="en-sets-split" data-testid="sets-scanner-split">
      <aside className="en-sets-split-side">
        <div className="en-sets-split-sets" role="tablist" aria-label={t("en_sets_hub")}>
          {sets.map((s) => (
            <button
              key={s.id}
              type="button"
              className={`hud-btn en-sets-split-set ${setId === s.id ? "amber" : ""}`}
              onClick={() => pickSet(s.id)}
              title={s.unlocked === false ? s.hint || s.name : s.name}
            >
              {s.code || s.id}
            </button>
          ))}
        </div>
        <SortTabs view={view} counts={counts} onView={setView} />
        <form
          className="en-sets-split-search"
          onSubmit={(e) => {
            e.preventDefault();
            setQuery(q);
          }}
        >
          <input
            className="en-scan-input"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder={t("en_search_word")}
            aria-label={t("en_search_word")}
          />
        </form>
        <div className="en-sets-split-list" ref={listRef} onScroll={onListScroll}>
          {err ? <p className="muted en-sets-split-err">{err}</p> : null}
          {items.map((w) => {
            const key = wordKey(w);
            const d = (w.difficulty || "medium").toLowerCase();
            const posLabel = POS_SHORT[(w.pos || "").toLowerCase()] || (w.pos || "?").toUpperCase();
            const diffLabel = DIFF_RU[d] || d;
            const isFlip = !!flipped[key];
            const back = w.translation || w.definition || "—";
            return (
              <article key={key} className={`en-sm-tile${word === w.word ? " on" : ""}`}>
                <button type="button" className="en-sm-tile-body" onClick={() => pickWord(w.word)}>
                  <span className="en-sm-rank mono">#{w.rank || w.id}</span>
                  <span
                    className="en-sm-flip"
                    role="presentation"
                    onClick={(e) => {
                      e.stopPropagation();
                      setFlipped((f) => ({ ...f, [key]: !f[key] }));
                    }}
                  >
                    ⟳
                  </span>
                  {isFlip ? (
                    <p className="en-sm-def">{back}</p>
                  ) : (
                    <>
                      <strong className="en-sm-word">{w.word}</strong>
                      <div className="en-sm-tags">
                        <span className="en-sm-tag">{posLabel}</span>
                        <span className={`en-sm-tag diff-${d}`}>{diffLabel}</span>
                      </div>
                    </>
                  )}
                </button>
                <div className="en-sm-tile-foot">
                  <SortActions view={view} className="en-sm-act" onMark={(m) => void markWord(w, m)} />
                  <button type="button" className="en-sm-act list" onClick={() => void toList(w)}>
                    {t("⊞ В ОТСЕК")}
                  </button>
                </div>
              </article>
            );
          })}
          {busy ? <p className="muted en-sets-split-err">…</p> : null}
        </div>
      </aside>
      <div className="en-sets-split-scan">
        {word ? (
          <ScannerPage
            key={`${scanSet}:${word}`}
            initialQuery={word}
            initialFocus={focus}
            onFocusChange={setFocus}
            currentSet={scanSet}
            onDuck={onDuck}
            ttsRate={ttsRate}
            onBack={onBack}
            onNeighborWord={pickWord}
            onSorted={resync}
            onStartMission={onStartMission}
          />
        ) : (
          <p className="muted en-sets-split-wait">{busy ? "…" : t("en_search_word")}</p>
        )}
      </div>
    </section>
  );
}
