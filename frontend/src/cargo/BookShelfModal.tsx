/** «Полка книг» в «Своём тексте»: печатать сразу или взять в поле и подготовить (десктоп — stamina/book_shelf.py ShelfDialog). */
import { useCallback, useEffect, useState } from "react";
import { t } from "../i18n";
import Overlay from "../shell/Overlay";
import GutenbergModal from "../library/GutenbergModal";
import { sendTextToBridge } from "../library/sendToBridge";
import { typingPlaceOfBook } from "./processText";

type Book = { text_id: number; title: string; author?: string; lang: string; words?: number; bilingual?: boolean; print_allowed?: boolean };

export default function BookShelfModal({ catalog = false, onClose, onType, onField }: {
  /** сразу открыть каталог свободных книг */
  catalog?: boolean; onClose: () => void; onType: () => void; onField: (text: string) => void;
}) {
  const [books, setBooks] = useState<Book[] | null>(null);
  const [sel, setSel] = useState<number | null>(null);
  const [net, setNet] = useState(catalog);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");

  const load = useCallback(async (pick?: number) => {
    try {
      const r = await fetch("/api/library", { credentials: "include" });
      if (!r.ok) throw new Error();
      const rows = ((await r.json()) as Book[]).filter((b) => !b.bilingual && b.print_allowed !== false);
      setBooks(rows);
      setSel((cur) => [pick, cur].find((id) => rows.some((b) => b.text_id === id)) ?? rows[0]?.text_id ?? null);
    } catch {
      setBooks((old) => old ?? []);
      setMsg(t("ach_error"));
    }
  }, []);
  useEffect(() => { void load(); }, [load]);

  const book = books?.find((b) => b.text_id === sel);
  const run = async (job: (b: Book) => Promise<string | null>) => {
    if (!book) return;
    setBusy(true);
    setMsg("");
    const error = await job(book).catch(() => t("ach_error"));
    setBusy(false);
    if (error) setMsg(error);
  };
  const type = () => run(async (b) => {
    const error = await sendTextToBridge({ textId: b.text_id, title: b.title, lang: b.lang });
    if (!error) onType();
    return error;
  });
  const field = () => run(async (b) => {
    const r = await fetch(`/api/texts/${b.text_id}/content`, { credentials: "include" });
    const text = r.ok ? ((await r.json()) as { body?: string }).body ?? "" : "";
    if (!text.trim()) return t("ach_error");
    onField(text);
    return null;
  });
  const typed = (b: Book) => {
    const place = typingPlaceOfBook(b.text_id);
    return place && place.index > 0 && place.length > 0 ? Math.round((100 * place.index) / place.length) : 0;
  };

  return (
    <>
      <Overlay className="gut-overlay" aria-label={t("ПОЛКА КНИГ")}>
        <div className="lib-dlg inst-panel cargo-shelf" data-testid="cargo-shelf" onKeyDown={(e) => e.key === "Escape" && onClose()}>
          <h3 className="route-title">{t("ПОЛКА КНИГ · ВЫБОР ДЛЯ НАБОРА")}</h3>
          <p className="muted">{t("Локальная библиотека. Можно искать свободные книги в интернете (Gutenberg) и скачать на полку.")}</p>
          {msg ? <p role="alert">{msg}</p> : null}
          {books === null ? <p role="status">…</p> : books.length ? (
            <ul className="gut-list" role="listbox" aria-label={t("ПОЛКА КНИГ")}>
              {books.map((b) => (
                <li key={b.text_id}>
                  <button type="button" role="option" aria-selected={b.text_id === sel} className={`gut-row ${b.text_id === sel ? "on" : ""}`}
                    onClick={() => setSel(b.text_id)} onDoubleClick={() => void type()}>
                    <span className="gut-row-info">
                      <strong>{b.title}</strong>
                      <span className="muted">{b.author || "—"} · {b.lang.toUpperCase()} · {b.words ?? "?"} {t("lib_words_short")}</span>
                      {typed(b) ? <span className="cargo-shelf-typed">{t("Набрано {0:.0f}% · продолжится с этого места").replace("{0:.0f}", String(typed(b)))}</span> : null}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          ) : <p>{t("Полка пуста. Нажмите «Свободные книги» или добавьте файл в Скорочтение → Библиотека.")}</p>}
          <div className="lib-dlg-acts">
            <button type="button" className="hud-btn" autoFocus onClick={() => setNet(true)}>{t("🔍 СВОБОДНЫЕ КНИГИ")}</button>
            <button type="button" className="hud-btn" onClick={onClose}>{t("← К ПОДГОТОВКЕ")}</button>
            <button type="button" className="hud-btn amber" disabled={!book || busy} onClick={() => void field()}>{t("✎ В ПОЛЕ ТЕКСТА")}</button>
            <button type="button" className="hud-btn ok" disabled={!book || busy} onClick={() => void type()}>{t("⌨ ПЕЧАТАТЬ")}</button>
          </div>
        </div>
      </Overlay>
      <GutenbergModal open={net} onClose={() => setNet(false)} onImported={(b) => { setNet(false); void load(b.text_id); }} />
    </>
  );
}
