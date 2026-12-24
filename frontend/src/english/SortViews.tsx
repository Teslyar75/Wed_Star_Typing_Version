/** Разделы быстрой сортировки «Основной список / Знаю / Не знаю» — те же, что в «Мобильном модуле» и на десктопе. */
import { t } from "../i18n";

export type SortView = "main" | "known" | "unknown";
export type SortMark = "" | "known" | "unknown";
export type SortCounts = Record<SortView, number>;

export const EMPTY_COUNTS: SortCounts = { main: 0, known: 0, unknown: 0 };
const VIEWS: [SortView, string][] = [
  ["main", "Основной список"],
  ["known", "Знаю"],
  ["unknown", "Не знаю"],
];

/** Счётчики после того, как слово ушло из раздела `view` в раздел отметки. */
export function movedCounts(c: SortCounts, view: SortView, mark: SortMark): SortCounts {
  const to: SortView = mark || "main";
  if (to === view) return c;
  return { ...c, [view]: Math.max(0, c[view] - 1), [to]: c[to] + 1 };
}

export function SortTabs({ view, counts, onView }: { view: SortView; counts: SortCounts; onView: (v: SortView) => void }) {
  return (
    <>
      <div className="sort-views" role="tablist">
        {VIEWS.map(([id, label]) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={view === id}
            data-view={id}
            className={`sort-view ${id}${view === id ? " on" : ""}`}
            onClick={() => onView(id)}
          >
            <span>{t(label)}</span>
            <strong className="mono">{counts[id]}</strong>
          </button>
        ))}
      </div>
      <p className="muted sort-hint">
        {t(view === "main" ? "«✓» — в «Знаю», «✕» — в «Не знаю»" : "«↩ В ОСНОВНОЙ» вернёт слово в конец основного списка")}
      </p>
    </>
  );
}

/** Кнопки плитки: из основного списка — в раздел, из раздела — обратно. */
export function SortActions({ view, className, onMark }: { view: SortView; className: string; onMark: (m: SortMark) => void }) {
  if (view !== "main") {
    return (
      <button type="button" className={className} data-mark="" onClick={() => onMark("")}>
        {t("↩ В ОСНОВНОЙ")}
      </button>
    );
  }
  return (
    <>
      <button type="button" className={`${className} ok`} data-mark="known" onClick={() => onMark("known")}>
        {t("✓ ЗНАЮ")}
      </button>
      <button type="button" className={`${className} no`} data-mark="unknown" onClick={() => onMark("unknown")}>
        {t("✕ НЕ ЗНАЮ")}
      </button>
    </>
  );
}
