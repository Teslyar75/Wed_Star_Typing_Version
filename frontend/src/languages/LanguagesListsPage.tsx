/** ОТСЕКИ языка (DE/FR/ES/IT) — паритет с английской ListsPage.
 * Списки живут в прогрессе языка на сервере, слова берутся из словаря плагина.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { t } from "../i18n";
import {
  addLanguageListWord,
  createLanguageList,
  deleteLanguageList,
  fetchLanguageListWords,
  fetchLanguageLists,
  removeLanguageListWord,
} from "./api";
import type { LangCode, LanguageListRow, LanguageWord } from "./types";

type Props = {
  code: LangCode;
  onOpenScanner: (word: string) => void;
  onPractice?: (slugs: string[]) => void;
  onReview?: (slugs: string[]) => void;
};

export default function LanguagesListsPage({ code, onOpenScanner, onPractice, onReview }: Props) {
  const [lists, setLists] = useState<LanguageListRow[]>([]);
  const [sel, setSel] = useState<string | null>(null);
  const [words, setWords] = useState<LanguageWord[]>([]);
  const [name, setName] = useState("");
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const reloadLists = useCallback(async () => {
    const rows = await fetchLanguageLists(code).catch(() => [] as LanguageListRow[]);
    setLists(rows);
    setSel((cur) => cur ?? rows[0]?.id ?? null);
  }, [code]);

  useEffect(() => {
    void reloadLists();
  }, [reloadLists]);

  const reloadWords = useCallback(async (listId: string | null) => {
    if (!listId) {
      setWords([]);
      return;
    }
    const rows = await fetchLanguageListWords(code, listId).catch(() => [] as LanguageWord[]);
    setWords(rows);
  }, [code]);

  useEffect(() => {
    void reloadWords(sel);
  }, [reloadWords, sel]);

  const create = async () => {
    const title = name.trim() || t("en_list_name");
    try {
      const made = await createLanguageList(code, title);
      setName("");
      setSel(made.id);
      await reloadLists();
    } catch (err) {
      setMsg(err instanceof Error ? err.message : String(err));
    }
  };

  const delList = async () => {
    if (!sel) return;
    const row = lists.find((x) => x.id === sel);
    if (row?.kind === "favorite") {
      setMsg(t("en_list_fav_locked"));
      return;
    }
    try {
      await deleteLanguageList(code, sel);
      setSel(null);
      await reloadLists();
    } catch (err) {
      setMsg(err instanceof Error ? err.message : String(err));
    }
  };

  const removeWord = async (slug: string) => {
    if (!sel) return;
    await removeLanguageListWord(code, sel, slug).catch(() => undefined);
    setWords((ws) => ws.filter((w) => w.slug !== slug));
    await reloadLists();
  };

  const addByText = async (word: string) => {
    if (!sel) return false;
    setBusy(true);
    try {
      const res = await fetch(`/api/languages/${code}/lookup?q=${encodeURIComponent(word)}`, {
        credentials: "include",
      });
      if (!res.ok) return false;
      const card = (await res.json()) as { slug?: string };
      if (!card.slug) return false;
      await addLanguageListWord(code, sel, card.slug);
      return true;
    } finally {
      setBusy(false);
    }
  };

  const importTxt = async (file: File) => {
    if (!sel) return;
    const text = await file.text();
    const lines = text
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean);
    let added = 0;
    for (const line of lines.slice(0, 200)) {
      const word = line.split(/[;,\t]/)[0]?.trim();
      if (!word) continue;
      if (await addByText(word)) added += 1;
    }
    setMsg(t("en_book_formed").replace("{0}", String(added)));
    await reloadWords(sel);
    await reloadLists();
  };

  const exportCsv = () => {
    const rows = [
      "word,translation",
      ...words.map((w) => `"${w.word}","${w.translation}"`),
    ];
    const blob = new Blob([rows.join("\n")], { type: "text/csv;charset=utf-8" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `${code}-list.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
  };

  const cur = lists.find((x) => x.id === sel);
  const slugs = words.map((w) => w.slug);
  const known = words.filter((w) => w.known).length;

  return (
    <section className="languages-lists" data-testid="lang-lists">
      <div className="en-lists-grid">
        <aside className="inst-panel en-lists-side">
          <div className="lab">{t("en_lists_title")}</div>
          <ul className="en-list-nav">
            {lists.map((row) => (
              <li key={row.id}>
                <button
                  type="button"
                  className={sel === row.id ? "on" : ""}
                  onClick={() => setSel(row.id)}
                  data-list-id={row.id}
                >
                  <span>
                    {row.kind === "favorite" ? "★ " : "▤ "}
                    {row.name}
                  </span>
                  <span className="muted mono">{row.count}</span>
                </button>
              </li>
            ))}
            {!lists.length && <li className="muted">{t("lang_lists_empty")}</li>}
          </ul>
          <div className="en-list-new-col">
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder={t("en_list_name")}
              data-testid="lang-list-name"
            />
            <button type="button" className="hud-btn" onClick={() => void create()} data-testid="lang-list-create">
              {t("en_list_new")}
            </button>
            <button
              type="button"
              className="hud-btn"
              onClick={() => fileRef.current?.click()}
              disabled={busy}
            >
              {t("en_list_import")}
            </button>
            <input
              ref={fileRef}
              type="file"
              accept=".txt,text/plain"
              hidden
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) void importTxt(file);
                e.target.value = "";
              }}
            />
          </div>
        </aside>

        <div className="inst-panel en-lists-main">
          <header className="en-lists-main-head">
            <h2 className="route-title">{cur?.name || "—"}</h2>
            <p className="muted">
              {words.length} · {t("en_status_known").toLowerCase()} {known}
            </p>
            {msg && <p className="muted">{msg}</p>}
          </header>
          <div className="bridge-actions">
            <button
              type="button"
              className="hud-btn amber"
              disabled={!slugs.length || !onReview}
              onClick={() => onReview?.(slugs)}
            >
              {t("en_list_review")}
            </button>
            <button
              type="button"
              className="hud-btn"
              disabled={!slugs.length || !onPractice}
              onClick={() => onPractice?.(slugs)}
            >
              {t("en_mission_list")}
            </button>
            <button type="button" className="hud-btn" disabled={!words.length} onClick={exportCsv}>
              {t("en_export_csv")}
            </button>
            <button type="button" className="hud-btn danger" onClick={() => void delList()}>
              {t("en_list_delete")}
            </button>
          </div>

          {words.length ? (
            <ul className="en-list-words">
              {words.map((w) => (
                <li key={w.slug} className="en-list-word-row">
                  <button type="button" className="linkish" onClick={() => onOpenScanner(w.word)}>
                    <strong>{w.word}</strong>
                  </button>
                  <span className="muted">{w.translation}</span>
                  <button type="button" className="hud-btn" onClick={() => void removeWord(w.slug)}>
                    ✕
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="muted">{t("en_list_empty")}</p>
          )}
        </div>
      </div>
    </section>
  );
}
