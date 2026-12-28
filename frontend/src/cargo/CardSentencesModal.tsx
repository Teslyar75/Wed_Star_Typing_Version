/** Окно «Предложения из карточек слов» — порт stamina/english/typing_cards_dialog.py. */
import { useEffect, useState } from "react";
import { t } from "../i18n";
import Overlay from "../shell/Overlay";
import Tr from "../i18n/lazyTr";
import {
  CARD_LANGS,
  fetchCardSentences,
  joinCards,
  PER_WORD,
  rememberCards,
  TOTALS,
  type CardPage,
} from "./cardSentences";

type Props = { onClose: () => void; onText: (text: string, append: boolean) => void };

const LANG_TITLE: Record<string, string> = {
  en: "АНГЛИЙСКИЙ",
  de: "НЕМЕЦКИЙ",
  fr: "ФРАНЦУЗСКИЙ",
  es: "ИСПАНСКИЙ",
  it: "ИТАЛЬЯНСКИЙ",
};
const SOURCE_TITLE: Record<string, string> = {
  study: "ИЗУЧАЕМЫЕ",
  unknown: "Не знаю",
  review: "ПРОВЕРКА СИСТЕМ",
  warehouse: "СКЛАД КАРТОЧЕК",
  known: "Знаю",
};
const LS = "st_cargo_cards_opts";
type Opts = { lang: string; source: string; perWord: number; total: number };

function loadOpts(): Opts {
  const def: Opts = { lang: "en", source: "lesson", perWord: 1, total: 20 };
  try {
    return { ...def, ...(JSON.parse(localStorage.getItem(LS) || "{}") as Partial<Opts>), source: "lesson" }; // всегда с текущего урока
  } catch {
    return def;
  }
}

export default function CardSentencesModal({ onClose, onText }: Props) {
  const [opts, setOpts] = useState<Opts>(loadOpts);
  const [offset, setOffset] = useState(0);
  const [page, setPage] = useState<CardPage | null>(null);
  const [off, setOff] = useState<Set<string>>(new Set());
  const [msg, setMsg] = useState("");

  const change = (p: Partial<Opts>) => {
    setOffset(0);
    setOpts((o) => ({ ...o, ...p }));
  };

  useEffect(() => {
    localStorage.setItem(LS, JSON.stringify(opts));
    let live = true;
    setPage((p) => (p?.lang === opts.lang ? p : null));
    setMsg(t("ЗАГРУЗКА СЛОВАРЯ…"));
    fetchCardSentences(opts.lang, { source: opts.source, perWord: opts.perWord, offset, limit: opts.total })
      .then((p) => {
        if (!live) return;
        setPage(p);
        setOff(new Set());
        setMsg("");
      })
      .catch(() => live && setMsg(t("Не удалось загрузить предложения")));
    return () => {
      live = false;
    };
  }, [opts, offset]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.stopPropagation();
      onClose();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [onClose]);

  const items = page?.items ?? [];
  const chosen = items.filter((i) => !off.has(i.en));
  const apply = (append: boolean) => {
    if (!chosen.length) {
      setMsg(t("Отметьте хотя бы одно предложение"));
      return;
    }
    rememberCards(page!.lang, chosen);
    onText(joinCards(chosen), append);
  };
  const toggle = (en: string) =>
    setOff((s) => {
      const n = new Set(s);
      if (!n.delete(en)) n.add(en);
      return n;
    });
  const info =
    msg ||
    (items.length
      ? t("Предложения {0}–{1} из {2}")
          .replace("{0}", String(offset + 1))
          .replace("{1}", String(offset + items.length))
          .replace("{2}", String(page!.total))
      : t("Здесь пока нет слов с предложениями"));

  const pick = (on: boolean, label: string, onClick: () => void, key: string) => (
    <button key={key} type="button" className={`hud-btn ${on ? "amber" : ""}`} aria-pressed={on} onClick={onClick}>
      {label}
    </button>
  );

  return (
    <Overlay className="gut-overlay" aria-label={t("ПРЕДЛОЖЕНИЯ ИЗ КАРТОЧЕК СЛОВ")}>
      <div className="gut-modal inst-panel card-sents">
        <h2 className="route-title gut-title">{t("ПРЕДЛОЖЕНИЯ ИЗ КАРТОЧЕК СЛОВ")}</h2>
        <p className="muted card-sents-hint">
          {t(
            "Выберите язык и слова, отметьте предложения — они попадут в поле текста. Под набором будет перевод из карточки. Нет нужной раскладки — включите «Без умлаутов» в обработке.",
          )}
        </p>
        <div className="card-sents-row" data-row="lang">
          {CARD_LANGS.map((c) => pick(opts.lang === c, t(LANG_TITLE[c]!), () => change({ lang: c, source: "lesson" }), c))}
        </div>
        <div className="card-sents-row" data-row="source">
          {page?.lesson
            ? pick(
                page.source === "lesson",
                `${t("ТЕКУЩИЙ УРОК")} ${page.lesson.level} · ${page.lesson.index} · ${page.lesson.count}`,
                () => change({ source: "lesson" }),
                "lesson",
              )
            : null}
          {(page?.sources ?? []).map((s) =>
            pick(
              page!.source === s.id,
              `${s.name || t(SOURCE_TITLE[s.id] ?? s.id)} · ${s.count}`,
              () => change({ source: s.id }),
              s.id,
            ),
          )}
        </div>
        <div className="card-sents-row">
          <span className="muted">{t("ПРЕДЛОЖЕНИЙ НА СЛОВО")}</span>
          {PER_WORD.map((n) => pick(opts.perWord === n, String(n), () => change({ perWord: n }), `p${n}`))}
          <span className="muted">{t("ВСЕГО")}</span>
          {TOTALS.map((n) => pick(opts.total === n, String(n), () => change({ total: n }), `t${n}`))}
        </div>
        <div className="card-sents-row">
          <strong className="card-sents-info" role="status">
            {!msg && page?.source === "lesson" && page.lesson ? (
              <>
                <Tr text={page.lesson.topic.ru} /> ·{" "}
              </>
            ) : null}
            {info}
          </strong>
          <button type="button" className="hud-btn" aria-label="◀" disabled={offset <= 0} onClick={() => setOffset(Math.max(0, offset - opts.total))}>
            ◀
          </button>
          <button
            type="button"
            className="hud-btn"
            aria-label="▶"
            disabled={!page || offset + items.length >= page.total}
            onClick={() => setOffset(offset + opts.total)}
          >
            ▶
          </button>
        </div>
        <ul className="card-sents-list">
          {items.map((i) => (
            <li key={i.en}>
              <label>
                <input type="checkbox" checked={!off.has(i.en)} onChange={() => toggle(i.en)} />
                <strong>{i.word}</strong>
                <span>
                  {i.en}
                  <small className="muted">{i.ru}</small>
                </span>
              </label>
            </li>
          ))}
        </ul>
        <div className="card-sents-row card-sents-foot">
          <button type="button" className="hud-btn ok" onClick={() => apply(false)}>
            {t("ЗАМЕНИТЬ ТЕКСТ")}
          </button>
          <button type="button" className="hud-btn" onClick={() => apply(true)}>
            {t("ДОБАВИТЬ В КОНЕЦ")}
          </button>
          <button type="button" className="hud-btn" onClick={() => setOff(new Set())}>
            {t("ВЫБРАТЬ ВСЁ")}
          </button>
          <button type="button" className="hud-btn" onClick={() => setOff(new Set(items.map((i) => i.en)))}>
            {t("СНЯТЬ ВСЁ")}
          </button>
          <button type="button" className="hud-btn card-sents-close" onClick={onClose}>
            {t("ОТМЕНА")}
          </button>
        </div>
      </div>
    </Overlay>
  );
}
