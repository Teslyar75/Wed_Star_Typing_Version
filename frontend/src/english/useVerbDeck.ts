/** Список вкладки «Глаголы»: окно [first, first + items) из раздела, остальное догружается прокруткой. */
import { useCallback, useEffect, useRef, useState } from "react";
import { CHUNK } from "./lazyChunk";
import { EMPTY_COUNTS, movedCounts, type SortCounts, type SortMark, type SortView } from "./SortViews";

export type Info = { status: string; pct: number };
export type VerbItem = {
  lemma: string;
  ru: string;
  ipa: string;
  level: string;
  v2: string;
  v3: string;
  irregular: boolean;
  rank: number;
  mark: SortMark;
  returned?: boolean;
  info: Info;
  wordBest?: number;
  steps?: Info[];
};
export type Filters = { view: SortView; kind: string; status: string; level: string; q: string };
type Page = {
  /** Раздел и фильтры, для которых пришли эти карточки: пока грузится новый раздел, видны прежние. */
  section: string;
  items: VerbItem[];
  total: number;
  counts: SortCounts;
  kinds: { irregular: number; regular: number };
  info: { done: number; total: number; pct: number };
};

const PAGE = 200; // столько отдаёт сервер за раз
const EMPTY: Page = { section: "", items: [], total: 0, counts: EMPTY_COUNTS, kinds: { irregular: 0, regular: 0 }, info: { done: 0, total: 0, pct: 0 } };

async function fetchPage(f: Filters, offset: number, limit: number): Promise<Page> {
  const params = new URLSearchParams({ ...f, offset: String(offset), limit: String(Math.min(limit, PAGE)) });
  const r = await fetch(`/api/english/verbs?${params}`, { credentials: "include" });
  if (!r.ok) throw new Error(String(r.status));
  const page = { ...EMPTY, ...((await r.json()) as Partial<Page>), section: [f.view, f.kind, f.status, f.level].join("|") };
  if (limit > PAGE && page.items.length === PAGE) {
    page.items = page.items.concat((await fetchPage(f, offset + PAGE, limit - PAGE)).items);
  }
  return page;
}

export function useVerbDeck() {
  const [filters, setFilters] = useState<Filters>({ view: "main", kind: "", status: "", level: "", q: "" });
  const [data, setData] = useState<Page>(EMPTY);
  const [first, setFirst] = useState(0);
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);
  const live = useRef({ filters, data, first });
  live.current = { filters, data, first };
  const gen = useRef(0);
  const busy = useRef(false);

  const show = useCallback(async (offset: number, limit: number, merge?: (old: VerbItem[], got: VerbItem[]) => VerbItem[]) => {
    const my = ++gen.current;
    busy.current = true;
    try {
      const page = await fetchPage(live.current.filters, offset, limit);
      if (my !== gen.current) return null;
      const items = merge ? merge(live.current.data.items, page.items) : page.items;
      setData({ ...page, items });
      setFirst(merge ? Math.min(offset, live.current.first) : offset);
      setReady(true);
      setFailed(false);
      return page.items;
    } catch {
      if (my === gen.current) setFailed(true);
      return null;
    } finally {
      if (my === gen.current) busy.current = false;
    }
  }, []);

  useEffect(() => {
    void show(0, CHUNK);
  }, [filters, show]);

  const set = useCallback((part: Partial<Filters>) => setFilters((f) => ({ ...f, ...part })), []);

  const more = useCallback(() => {
    const { data: d, first: from } = live.current;
    const next = from + d.items.length;
    if (busy.current || next >= d.total) return;
    void show(next, CHUNK, (old, got) => old.concat(got));
  }, [show]);

  const above = useCallback(() => {
    const { first: from } = live.current;
    if (busy.current || !from) return Promise.resolve(null);
    const at = Math.max(0, from - CHUNK);
    return show(at, from - at, (old, got) => got.concat(old));
  }, [show]);

  const toStart = useCallback(() => show(0, CHUNK), [show]);
  const toEnd = useCallback(() => show(Math.max(0, live.current.data.total - CHUNK), CHUNK), [show]);

  /** Перечитать показанное окно: прогресс изменился на другом экране. */
  const resync = useCallback(
    () => void show(live.current.first, Math.max(CHUNK, live.current.data.items.length)),
    [show],
  );

  /** Глагол ушёл в другой раздел. Ответ — сосед, которого открыть вместо него. */
  const move = useCallback((lemma: string, from: SortView, mark: SortMark): string => {
    const { data: d, filters: f } = live.current;
    const at = d.items.findIndex((x) => x.lemma === lemma);
    const gone = f.view === from && (mark || "main") !== from && at >= 0;
    const rest = gone ? d.items.filter((x) => x.lemma !== lemma) : d.items;
    const next = { ...d, items: rest, total: d.total - (gone ? 1 : 0), counts: movedCounts(d.counts, from, mark) };
    live.current.data = next;
    setData(next);
    return gone ? (rest[at] || rest[at - 1])?.lemma || "" : "";
  }, []);

  /** Свежая карточка глагола: статус на плитке меняется без перечитывания списка. */
  const patch = useCallback((it: VerbItem) => {
    setData((d) => ({ ...d, items: d.items.map((x) => (x.lemma === it.lemma ? { ...x, info: it.info } : x)) }));
  }, []);

  const random = useCallback(async (): Promise<string> => {
    const { data: d, filters: f } = live.current;
    if (!d.total) return "";
    try {
      return (await fetchPage(f, Math.floor(Math.random() * d.total), 1)).items[0]?.lemma || "";
    } catch {
      return "";
    }
  }, []);

  return { filters, set, data, first, ready, failed, more, above, toStart, toEnd, resync, move, patch, random };
}

export type VerbDeck = ReturnType<typeof useVerbDeck>;
