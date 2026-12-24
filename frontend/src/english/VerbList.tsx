/** ☰ Глаголы карточками, как слова в наборах: разделы «Знаю / Не знаю», фильтры, конец списка. */
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { t } from "../i18n";
import Tr from "../i18n/lazyTr";
import { nearBottom } from "./lazyChunk";
import { SortActions, SortTabs, type SortMark } from "./SortViews";
import { toList } from "./toList";
import type { VerbDeck, VerbItem } from "./useVerbDeck";

const LEVELS = ["A1", "A2", "B1", "B2", "C1", "C2"];
export const STATUSES: [string, string][] = [
  ["not_started", "path_not_started"],
  ["in_progress", "path_in_progress"],
  ["mastered", "path_mastered"],
  ["needs_review", "path_needs_review"],
];

function fill(key: string, ...args: (string | number)[]) {
  return args.reduce<string>((s, a, i) => s.replace(`{${i}}`, String(a)), t(key));
}

type Props = { deck: VerbDeck; lemma: string; onPick: (lemma: string) => void; onMark: (v: VerbItem, m: SortMark) => void };

export default function VerbList({ deck, lemma, onPick, onMark }: Props) {
  const { filters: f, data, set, more } = deck;
  const [q, setQ] = useState("");
  const [open, setOpen] = useState(false);
  const [flipped, setFlipped] = useState<Record<string, boolean>>({});
  const [added, setAdded] = useState("");
  const box = useRef<HTMLDivElement | null>(null);
  /** Куда поставить прокрутку, когда список перерисуется: конец, начало или то же место после «показать выше». */
  const jump = useRef<{ to: "end" | "start" } | { height: number; top: number } | null>(null);

  useEffect(() => {
    if (q === f.q) return;
    const timer = setTimeout(() => set({ q }), 200);
    return () => clearTimeout(timer);
  }, [q, f.q, set]);

  useLayoutEffect(() => {
    const el = box.current;
    const j = jump.current;
    if (!el || !j) return;
    jump.current = null;
    if ("height" in j) el.scrollTop = j.top + el.scrollHeight - j.height;
    else el.scrollTop = j.to === "end" ? el.scrollHeight : 0;
  }, [data.items]);

  useEffect(() => {
    if (box.current) box.current.scrollTop = 0;
  }, [f]);

  // После сортировки карточек могло остаться меньше экрана — прокрутить нечего, догружаем сами.
  useEffect(() => {
    if (data.items.length < 10) more();
  }, [data.items.length, more]);

  const go = (to: "end" | "start") => {
    jump.current = { to };
    void (to === "end" ? deck.toEnd() : deck.toStart());
  };
  const above = () => {
    const el = box.current;
    if (el) jump.current = { height: el.scrollHeight, top: el.scrollTop };
    void deck.above();
  };

  const chips = (key: "kind" | "status" | "level", options: [string, string][]) => (
    <div className="en-verbs-chips">
      {options.map(([id, label]) => (
        <button key={id} type="button" data-filter={`${key}:${id}`} aria-pressed={f[key] === id}
          className={"en-sm-chip" + (f[key] === id ? " on" : "")} onClick={() => deck.set({ [key]: id })}>
          {label}
        </button>
      ))}
    </div>
  );
  const narrowed = !!(f.kind || f.status || f.level);

  return (
    <aside className="en-verbs-list en-sets-split-side" aria-label={t("Список глаголов")}>
      <SortTabs view={f.view} counts={data.counts} onView={(view) => deck.set({ view })} />
      <input className="en-scan-input" type="search" value={q} onChange={(e) => setQ(e.target.value)}
        placeholder={t("Поиск: глагол, форма, перевод")} aria-label={t("Поиск: глагол, форма, перевод")} />
      <div className="en-verbs-tools">
        <button type="button" className={"en-sm-chip" + (open || narrowed ? " on" : "")} aria-expanded={open} data-filters
          onClick={() => setOpen((x) => !x)}>
          {t("ФИЛЬТРЫ ▾")}
        </button>
        <button type="button" className="en-sm-chip" data-to-start onClick={() => go("start")}>⤒</button>
        <button type="button" className="en-sm-chip" data-to-end onClick={() => go("end")}>{t("⤓ В КОНЕЦ")}</button>
      </div>
      {open ? (
        <div className="en-verbs-filters">
          {chips("kind", [
            ["", t("Все глаголы")],
            ["irregular", `${t("Неправильные")} · ${data.kinds.irregular}`],
            ["regular", `${t("Правильные")} · ${data.kinds.regular}`],
          ])}
          {chips("status", [["", t("path_all")], ...STATUSES.map(([id, k]): [string, string] => [id, t(k)])])}
          {chips("level", [["", t("path_all")], ...LEVELS.map((x): [string, string] => [x, x])])}
        </div>
      ) : null}
      <p className="muted en-verbs-total" data-testid="verbs-total">
        {fill("Всего {0} · показано {1} · изучено {2} · {3}%", data.info.total, data.total, data.info.done, Math.floor(data.info.pct))}
      </p>
      <div className="en-sets-split-list" ref={box} data-testid="verbs-scroll"
        onScroll={(e) => nearBottom(e.currentTarget, 300) && more()}>
        {deck.first > 0 ? (
          <button type="button" className="en-sm-chip" data-above onClick={above}>{t("▲ ПОКАЗАТЬ ВЫШЕ")}</button>
        ) : null}
        {deck.failed ? <p className="muted">{t("path_error")}</p> : null}
        {deck.ready && !data.items.length ? <p className="muted">{t("Здесь пока нет глаголов")}</p> : null}
        {data.items.map((v) => (
          <article key={v.lemma} data-verb={v.lemma} className={`en-sm-tile vs-${v.info?.status}${v.lemma === lemma ? " on" : ""}`}>
            <button type="button" className="en-sm-tile-body" onClick={() => onPick(v.lemma)}>
              {v.rank ? <span className="en-sm-rank mono">#{v.rank}</span> : null}
              <span className="en-sm-flip" role="presentation"
                onClick={(e) => {
                  e.stopPropagation();
                  setFlipped((s) => ({ ...s, [v.lemma]: !s[v.lemma] }));
                }}>
                ⟳
              </span>
              {flipped[v.lemma] ? (
                <p className="en-sm-def">{v.ru ? <Tr text={v.ru} /> : "—"}</p>
              ) : (
                <>
                  <strong className="en-sm-word">{v.lemma}</strong>
                  <span className="muted mono en-verbs-forms-line">{[v.lemma, v.v2, v.v3].filter(Boolean).join(" – ")}</span>
                  <span className="en-sm-tags">
                    <span className={`en-sm-tag ${v.irregular ? "irr" : "reg"}`}>{t(v.irregular ? "path_irregular" : "правильный")}</span>
                    {v.level ? <span className="en-sm-tag">{v.level}</span> : null}
                  </span>
                </>
              )}
            </button>
            <div className="en-sm-tile-foot">
              <SortActions view={f.view} className="en-sm-act" onMark={(m) => onMark(v, m)} />
              <button type="button" className="en-sm-act list"
                onClick={() => void toList({ word: v.lemma, pos: "verb", translation: v.ru, ipa: v.ipa })
                  .then((ok) => ok && setAdded(v.lemma)).catch(() => undefined)}>
                {added === v.lemma ? "✓" : t("⊞ В ОТСЕК")}
              </button>
            </div>
          </article>
        ))}
      </div>
    </aside>
  );
}

export { fill };
