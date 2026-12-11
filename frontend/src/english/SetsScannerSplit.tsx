/** Наборы и сканер в одном окне: слева слова набора, справа весь сканер. */
import { useCallback, useEffect, useRef, useState } from "react";
import { t } from "../i18n";
import ScannerPage from "./ScannerPage";
import type { EnWord } from "./types";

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

/** Как CHUNK = 30 в десктопном SetsScannerSplit: список строится порциями по 30 карточек. */
const CHUNK = 30;
/** Сервер отдаёт страницу CEFR не больше 24 слов — добираем в буфер и выдаём порциями по CHUNK. */
const CEFR_PAGE = 24;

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
  const cefrCursor = useRef({ block: 0, page: 0, done: false });
  const cefrBuf = useRef<EnWord[]>([]);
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
        if (source === "cefr") {
          if (replace) {
            cefrCursor.current = { block: 0, page: 0, done: false };
            cefrBuf.current = [];
          }
          const needle = query.trim().toLowerCase();
          let totalN = 0;
          let guard = 0;
          while (cefrBuf.current.length < CHUNK && !cefrCursor.current.done && guard < 8) {
            guard += 1;
            const { block, page } = cefrCursor.current;
            const r = await fetch(
              `/api/english/cefr/${encodeURIComponent(setId)}?block=${block}&page=${page}&page_size=${CEFR_PAGE}`,
              { credentials: "include" },
            );
            if (my !== genRef.current) return;
            if (!r.ok) throw new Error(await r.text());
            const j = (await r.json()) as {
              unlocked?: boolean;
              hint?: string;
              words?: (EnWord & { known?: boolean; ru?: string })[];
              total?: number;
              block?: number;
              blocks?: number;
              page?: number;
              pages?: number;
            };
            if (j.unlocked === false) {
              setErr(j.hint || "");
              cefrCursor.current.done = true;
              if (replace) {
                setItems([]);
                setTotal(0);
                setWord("");
              }
              return;
            }
            totalN = j.total || totalN;
            const chunk = (j.words || [])
              .filter((w) => !w.known)
              .filter((w) => {
                if (!needle) return true;
                const bag = `${w.word} ${w.translation || ""} ${w.ru || ""}`.toLowerCase();
                return bag.includes(needle);
              })
              .map((w) => ({ ...w, translation: w.translation || w.ru || "" }));
            cefrBuf.current.push(...chunk);
            const pages = Math.max(1, j.pages || 1);
            const blocks = Math.max(1, j.blocks || 1);
            let nb = j.block || 0;
            let np = (j.page || 0) + 1;
            if (np >= pages) {
              nb += 1;
              np = 0;
            }
            if (nb >= blocks) cefrCursor.current = { block: nb, page: 0, done: true };
            else cefrCursor.current = { block: nb, page: np, done: false };
          }
          if (my !== genRef.current) return;
          const acc = cefrBuf.current.splice(0, CHUNK);
          setTotal(totalN);
          setItems((prev) => (replace ? acc : prev.concat(acc)));
          if (replace) {
            setWord((cur) => {
              if (pickedRef.current && cur) return cur;
              if (cur && acc.some((w) => w.word === cur)) return cur;
              return acc[0]?.word || initialWord || cur || "";
            });
          }
          return;
        }
        const params = new URLSearchParams({
          limit: String(CHUNK),
          offset: String(offset),
          sort: "freq",
          status: "unknown",
          length: "all",
          seed: "1",
        });
        if (query.trim()) params.set("q", query.trim());
        const r = await fetch(`/api/english/set/${encodeURIComponent(setId)}?${params}`, {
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
        const j = (await r.json()) as { items: EnWord[]; total: number };
        if (my !== genRef.current) return;
        const next = j.items || [];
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
    [setId, query, initialWord, source],
  );

  useEffect(() => {
    offsetRef.current = 0;
    void load(0, true);
  }, [load]);

  const onListScroll = () => {
    const el = listRef.current;
    if (!el || busy) return;
    if (source === "cefr") {
      if (cefrCursor.current.done && cefrBuf.current.length === 0) return;
    } else if (items.length >= total) {
      return;
    }
    if (el.scrollTop + el.clientHeight >= el.scrollHeight - 48) {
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

  const markKnown = async (w: EnWord) => {
    const id = await ensureId(w);
    if (!id) return;
    const r = await fetch("/api/english/known", {
      method: "POST",
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ word_id: id, known: true }),
    });
    if (!r.ok) return;
    const key = wordKey(w);
    const rest = items.filter((x) => wordKey(x) !== key);
    setItems(rest);
    setTotal((n) => Math.max(0, n - 1));
    if (word === w.word) pickWord(rest[0]?.word || "");
  };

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
                  <button type="button" className="en-sm-act" onClick={() => void markKnown(w)}>
                    ✓ знаю
                  </button>
                  <button type="button" className="en-sm-act list" onClick={() => void toList(w)}>
                    ⊞ в отсек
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
            onStartMission={onStartMission}
          />
        ) : (
          <p className="muted en-sets-split-wait">{busy ? "…" : t("en_search_word")}</p>
        )}
      </div>
    </section>
  );
}
