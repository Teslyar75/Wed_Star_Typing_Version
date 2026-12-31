/** Зона Документы: список / корзина / редактор, autosave, Markdown-лента, экспорт/импорт. */
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState, type ClipboardEvent, type DragEvent } from "react";
import SideToggle, { useSide } from "../shell/SideToggle";
import { t } from "../i18n";
import { speakUtterance, stopSpeaking } from "../english/speak";
import { registerGoHandler, setDeepRoute, setZoneScreens } from "../shell/routeStore";
import { createEpoch, isAbortError } from "../shell/requestEpoch";
import { observeBox } from "../shell/resizeGuard";
import {
  docsApi,
  DocsHttpError,
  download,
  pageOf,
  picturesOf,
  saveAppliesTo,
  sortItems,
  when,
  wordCount,
  type DocListItem,
  type DocOut,
  type DocSort,
  type DocTemplate,
  type DocVersion,
  type ExportFmt,
  type SchemePatch,
  type SchemeTemplate,
} from "./docsApi";
import { docTemplates } from "./docsTemplates";
import { MARKS, schemeItems, StepsDialog } from "./scheme/create";
import { Dialog } from "./scheme/Dialog";
import { MenuButton } from "./scheme/Menu";
import type { Scheme } from "./scheme/types";
import "./scheme/scheme.css";
import {
  applyFormat,
  DocUndoStack,
  findNext,
  htmlToMd,
  replaceAll,
  type FormatId,
  type Sel,
} from "./docsFormat";
import { mdToHtml, mdToPlain } from "./docsMd";
import "./docs.css";

const SchemePane = lazy(() => import("./scheme/SchemePane"));

type Screen = "list" | "trash" | "edit";
type SaveUi = "idle" | "dirty" | "saving" | "saved" | "conflict" | "error" | "guest";
type EditMode = "source" | "preview";

const ROW_H = 62;
const FORMAT_MAIN: FormatId[] = ["b", "i", "u", "h1", "h2", "li", "ol", "task", "quote"];
const FORMAT_MORE: FormatId[] = ["hl", "code", "link", "table"];
const EXPORTS: ExportFmt[] = ["txt", "md", "html", "docx", "stdoc", "pdf"];

function Pager({ page, pages, onPage }: { page: number; pages: number; onPage: (p: number) => void }) {
  return (
    <div className="docs-pager" data-testid="docs-pager">
      <button type="button" className="btn ghost" disabled={page <= 0} onClick={() => onPage(page - 1)}>
        ‹
      </button>
      <span>
        {page + 1}/{pages}
      </span>
      <button type="button" className="btn ghost" disabled={page >= pages - 1} onClick={() => onPage(page + 1)}>
        ›
      </button>
    </div>
  );
}

export default function DocsPanel() {
  const [screen, setScreen] = useState<Screen>("list");
  const [items, setItems] = useState<DocListItem[]>([]);
  const [guest, setGuest] = useState(false);
  const [listErr, setListErr] = useState("");
  const [page, setPage] = useState(0);
  const [fit, setFit] = useState(4);
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState<DocSort>("updated");
  const [schemeTpl, setSchemeTpl] = useState<SchemeTemplate[]>([]);
  const [steps, setSteps] = useState<"new" | "insert" | null>(null);
  const [asking, setAsking] = useState<{ id: number; title: string } | null>(null);
  const [look, setLook] = useState<{ id: number; title: string; body: string } | null>(null);
  /** Открытая в редакторе схема: ключ её метки в тексте. */
  const [scheme, setScheme] = useState<string | null>(null);
  const [schemeKeys, setSchemeKeys] = useState<Set<string>>(new Set());
  const [fileErr, setFileErr] = useState("");

  const [open, setOpen] = useState<DocOut | null>(null);
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [rev, setRev] = useState(1);
  const [saveUi, setSaveUi] = useState<SaveUi>("idle");
  const [versions, setVersions] = useState<DocVersion[]>([]);
  const [verPage, setVerPage] = useState(0);
  const [editMode, setEditMode] = useState<EditMode>("source");
  const [findOpen, setFindOpen] = useState(false);
  const [findQ, setFindQ] = useState("");
  const [replQ, setReplQ] = useState("");
  const [moreFmt, setMoreFmt] = useState(false);
  const [speaking, setSpeaking] = useState(false);

  const epoch = useRef(createEpoch());
  const listEpoch = useRef(createEpoch());
  const listAc = useRef<AbortController | null>(null);
  const getAc = useRef<AbortController | null>(null);
  const timer = useRef<number>(0);
  const listBox = useRef<HTMLDivElement | null>(null);
  const bodyRef = useRef<HTMLTextAreaElement | null>(null);
  const fileRef = useRef<HTMLInputElement | null>(null);
  const imgRef = useRef<HTMLInputElement | null>(null);
  const openId = useRef<number | null>(null);
  const draft = useRef<{ title: string; body: string; rev: number; dirty: boolean; scheme?: SchemePatch | null }>({ title: "", body: "", rev: 1, dirty: false });
  const saving = useRef<Promise<void> | null>(null);
  const editor = useRef(0);
  const blocked = useRef(false);
  const mounted = useRef(true);
  const undo = useRef(new DocUndoStack());
  const selRef = useRef<Sel>({ start: 0, end: 0 });

  const applyDoc = (doc: DocOut, dirty = false) => {
    blocked.current = false;
    setOpen(doc);
    setTitle(doc.title);
    setBody(doc.body);
    setRev(doc.rev);
    openId.current = doc.id;
    draft.current = { title: doc.title, body: doc.body, rev: doc.rev, dirty };
    undo.current.reset();
    setSaveUi(dirty ? "dirty" : "saved");
    setSchemeKeys(new Set(doc.schemes));
    setEditMode("source");
    setFileErr("");
    editor.current += 1;
    setScheme(doc.kind && doc.kind !== "text" ? picturesOf(doc.body)[0]?.key ?? null : null);
  };

  const flushOnce = useCallback(async (opts?: { keepalive?: boolean; id?: number }) => {
    const id = opts?.id ?? openId.current;
    const d = draft.current;
    if (id == null || !d.dirty) return;
    const snap = { ...d, id };
    if (!opts?.keepalive) setSaveUi("saving");
    try {
      const saved = await docsApi.save(id, snap.title, snap.body, snap.rev, { keepalive: opts?.keepalive }, snap.scheme);
      if (!mounted.current) return;
      if (!saveAppliesTo(openId.current, saved.id)) return;
      if (saved.schemes?.length) setSchemeKeys((ks) => new Set([...ks, ...saved.schemes!]));
      if (snap.scheme) {
        // сервер положил правку схемы новой записью: в тексте сменился ключ
        const i = picturesOf(snap.body).findIndex((p) => p.key === snap.scheme!.key);
        const now = picturesOf(saved.body)[i];
        const old = snap.scheme.key;
        if (now) {
          const same = draft.current.body === snap.body;
          const swap = (s: string) => (same ? saved.body : s.split(`(st:${old})`).join(`(st:${now.key})`));
          draft.current.body = swap(draft.current.body);
          snap.body = same ? saved.body : snap.body;
          setBody(draft.current.body);
          setScheme((k) => (k === old ? now.key : k));
          const later = draft.current.scheme;
          draft.current.scheme = later === snap.scheme ? null : later && { ...later, key: now.key };
        }
      }
      if (draft.current.title === snap.title && draft.current.body === snap.body && !draft.current.scheme) {
        draft.current = { title: saved.title, body: saved.body, rev: saved.rev, dirty: false };
        setRev(saved.rev);
        setOpen(saved);
        setSaveUi("saved");
      } else {
        draft.current = { ...draft.current, rev: saved.rev };
        setRev(saved.rev);
        setSaveUi("dirty");
      }
    } catch (e) {
      if (!mounted.current) return;
      if (!saveAppliesTo(openId.current, snap.id)) return;
      if (e instanceof DocsHttpError && e.status === 409) {
        blocked.current = true;
        setSaveUi("conflict");
        return;
      }
      if (e instanceof DocsHttpError && e.status === 401) {
        setGuest(true);
        setSaveUi("guest");
        return;
      }
      setSaveUi("error");
    }
  }, []);

  /** Записи идут по одной: вторая ждёт первую и берёт её rev. */
  const flush = useCallback(
    async (opts?: { keepalive?: boolean; id?: number }) => {
      if (opts?.keepalive) return flushOnce(opts);
      while (saving.current) await saving.current;
      saving.current = flushOnce(opts).finally(() => {
        saving.current = null;
      });
      return saving.current;
    },
    [flushOnce],
  );

  const schedule = useCallback(() => {
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => {
      void flush();
    }, 700);
  }, [flush]);

  const markDirty = (nextTitle: string, nextBody: string) => {
    const before = { title: draft.current.title, body: draft.current.body };
    const after = { title: nextTitle, body: nextBody };
    undo.current.pushBefore(before, after);
    draft.current = { ...draft.current, title: nextTitle, body: nextBody, dirty: true };
    if (blocked.current) {
      setSaveUi("conflict");
      return;
    }
    setSaveUi("dirty");
    schedule();
  };

  const loadList = useCallback(
    async (opts?: { trash?: boolean }) => {
      const trash = opts?.trash ?? screen === "trash";
      listAc.current?.abort();
      const ac = new AbortController();
      listAc.current = ac;
      const n = listEpoch.current.next();
      try {
        const data = await docsApi.list({ trash, sort, q: query.trim() || undefined, signal: ac.signal });
        if (!listEpoch.current.is(n)) return;
        setGuest(false);
        setListErr("");
        setItems(data.items);
      } catch (e) {
        if (!listEpoch.current.is(n) || isAbortError(e)) return;
        if (e instanceof DocsHttpError && e.status === 401) {
          setGuest(true);
          setItems([]);
          return;
        }
        setListErr(e instanceof Error ? e.message : "err");
      }
    },
    [screen, sort, query],
  );

  /** На широком окне список и редактор стоят рядом, как на десктопе. */
  const [side, toggleSide] = useSide("docs");
  const [wide, setWide] = useState(() => window.matchMedia?.("(min-width: 1101px)").matches ?? false);
  useEffect(() => {
    const m = window.matchMedia?.("(min-width: 1101px)");
    if (!m) return;
    const on = () => setWide(m.matches);
    m.addEventListener?.("change", on);
    return () => m.removeEventListener?.("change", on);
  }, []);

  const loadNow = useRef(loadList);
  loadNow.current = loadList;
  const schemeNow = useRef(scheme);
  schemeNow.current = scheme;

  const openDoc = useCallback(
    async (id: number) => {
      await flush({ id: openId.current ?? undefined });
      epoch.current.next();
      getAc.current?.abort();
      const ac = new AbortController();
      getAc.current = ac;
      const n = epoch.current.next();
      try {
        const doc = await docsApi.get(id, ac.signal);
        if (!epoch.current.is(n)) return;
        applyDoc(doc);
        setScreen("edit");
        const vers = await docsApi.versions(id, ac.signal);
        if (!epoch.current.is(n)) return;
        setVersions(vers.items);
        setVerPage(0);
      } catch (e) {
        if (!epoch.current.is(n) || isAbortError(e)) return;
        if (e instanceof DocsHttpError && e.status === 401) {
          setGuest(true);
          setScreen("list");
        }
      }
    },
    [flush],
  );

  const createDoc = useCallback(
    async (tpl?: DocTemplate) => {
      try {
        const doc = await docsApi.create(tpl?.title || t("docs_untitled"), tpl?.body || "");
        applyDoc(doc, true);
        setScreen("edit");
        setVersions([]);
      } catch (e) {
        if (e instanceof DocsHttpError && e.status === 401) setGuest(true);
      }
    },
    [],
  );

  const failed = useCallback((e: unknown) => {
    if (e instanceof DocsHttpError && e.status === 401) setGuest(true);
    else if (e instanceof DocsHttpError && e.message === "docs_files_full") setFileErr(t("Место для картинок закончилось: удалите лишние документы из корзины"));
    else if (e instanceof DocsHttpError && (e.status === 413 || e.message === "image_big")) setFileErr(t("Файл слишком большой"));
    else setFileErr(t("Не получилось добавить: файл не похож на картинку или нет связи"));
  }, []);

  /** Отдельный документ-схема. */
  const createScheme = useCallback(async (data: Scheme, name: string) => {
    try {
      applyDoc(await docsApi.createScheme(name, data));
      setScreen("edit");
      setVersions([]);
    } catch (e) {
      failed(e);
    }
  }, [failed]);

  const backToList = useCallback(async () => {
    window.clearTimeout(timer.current);
    await flush();
    stopSpeaking();
    setSpeaking(false);
    epoch.current.invalidate();
    openId.current = null;
    setOpen(null);
    setScreen("list");
    void loadList({ trash: false });
  }, [flush, loadList]);

  const reloadServer = useCallback(async () => {
    if (openId.current == null) return;
    const id = openId.current;
    try {
      const doc = await docsApi.get(id);
      if (!saveAppliesTo(openId.current, doc.id)) return;
      applyDoc(doc);
      const vers = await docsApi.versions(id);
      if (!saveAppliesTo(openId.current, id)) return;
      setVersions(vers.items);
    } catch {
      setSaveUi("error");
    }
  }, []);

  const restore = useCallback(
    async (version_id: number) => {
      if (openId.current == null) return;
      window.clearTimeout(timer.current);
      await flush();
      const id = openId.current;
      try {
        const doc = await docsApi.restore(id, version_id);
        if (!saveAppliesTo(openId.current, doc.id)) return;
        applyDoc(doc);
        const vers = await docsApi.versions(id);
        if (!saveAppliesTo(openId.current, id)) return;
        setVersions(vers.items);
      } catch {
        setSaveUi("error");
      }
    },
    [flush],
  );

  const moveToTrash = useCallback(
    async (id: number) => {
      try {
        await docsApi.trash(id);
        setItems((xs) => xs.filter((x) => x.id !== id));
        if (openId.current === id) {
          openId.current = null;
          setOpen(null);
          setScreen("list");
        }
      } catch {
        setListErr(t("docs_save_err"));
      }
    },
    [],
  );

  const restoreFromTrash = useCallback(async (id: number) => {
    try {
      await docsApi.restoreTrash(id);
      setItems((xs) => xs.filter((x) => x.id !== id));
    } catch {
      setListErr(t("docs_save_err"));
    }
  }, []);

  const purgeDoc = useCallback(async (id: number) => {
    try {
      await docsApi.purge(id);
      setItems((xs) => xs.filter((x) => x.id !== id));
    } catch {
      setListErr(t("docs_save_err"));
    }
  }, []);

  /** Печать и PDF: та же страница, что и выгрузка в HTML, — макеты по одной странице на лист. */
  const printDoc = useCallback(async () => {
    if (openId.current == null) return;
    await flush();
    try {
      const r = await fetch(docsApi.exportUrl(openId.current, "pdf"), { credentials: "include" });
      if (!r.ok) throw new Error("print");
      const html = await r.text();
      document.getElementById("docs-print-frame")?.remove();
      const frame = document.createElement("iframe");
      frame.id = "docs-print-frame";
      frame.setAttribute("sandbox", "allow-same-origin allow-modals");
      frame.style.cssText = "position:fixed;left:-9999px;width:800px;height:600px;border:0";
      frame.onload = () => {
        frame.contentWindow?.focus();
        frame.contentWindow?.print();
      };
      frame.srcdoc = html;
      document.body.appendChild(frame);
    } catch {
      setSaveUi("error");
    }
  }, [flush]);

  const doExport = useCallback(
    async (fmt: ExportFmt) => {
      if (openId.current == null) return;
      if (fmt === "pdf") return printDoc();
      await flush();
      try {
        await download(docsApi.exportUrl(openId.current, fmt), `doc.${fmt}`);
      } catch {
        setSaveUi("error");
      }
    },
    [flush, printDoc],
  );

  const onImport = useCallback(async (file: File | null) => {
    if (!file) return;
    try {
      const doc = await docsApi.importFile(file);
      applyDoc(doc);
      setScreen("edit");
      setVersions([]);
    } catch (e) {
      if (e instanceof DocsHttpError && e.status === 401) setGuest(true);
      else setListErr(t("docs_import_err"));
    }
  }, []);

  const rememberSel = () => {
    const el = bodyRef.current;
    if (!el) return;
    selRef.current = { start: el.selectionStart, end: el.selectionEnd };
  };

  const applyFmt = (id: FormatId) => {
    rememberSel();
    const headers: [string, string, string] = [t("docs_tpl_what"), t("docs_tpl_howmany"), t("docs_tpl_note")];
    const r = applyFormat(id, body, selRef.current, headers);
    setBody(r.body);
    markDirty(title, r.body);
    requestAnimationFrame(() => {
      const el = bodyRef.current;
      if (!el) return;
      el.focus();
      el.setSelectionRange(r.sel.start, r.sel.end);
      selRef.current = r.sel;
    });
  };

  const runUndo = () => {
    const prev = undo.current.doUndo({ title, body });
    if (!prev) return;
    setTitle(prev.title);
    setBody(prev.body);
    draft.current = { ...draft.current, title: prev.title, body: prev.body, dirty: true };
    setSaveUi("dirty");
    schedule();
  };

  const runRedo = () => {
    const next = undo.current.doRedo({ title, body });
    if (!next) return;
    setTitle(next.title);
    setBody(next.body);
    draft.current = { ...draft.current, title: next.title, body: next.body, dirty: true };
    setSaveUi("dirty");
    schedule();
  };

  /** Вставить метку в место курсора; позиция запоминается до запроса к серверу. */
  const insertMark = (mark: string, at: Sel) => {
    const now = draft.current.body;
    const next = now.slice(0, at.start) + `${at.start && now[at.start - 1] !== "\n" ? "\n" : ""}${mark}\n` + now.slice(at.end);
    setBody(next);
    markDirty(draft.current.title, next);
  };

  const insertImages = async (files: File[]) => {
    rememberSel();
    let at = { ...selRef.current };
    setFileErr("");
    for (const file of files) {
      const id = openId.current;
      if (id == null) return;
      try {
        const added = await docsApi.addImage(id, file);
        if (openId.current !== id) return;
        const before = draft.current.body.length;
        insertMark(added.token, at);
        const pos = at.end + draft.current.body.length - before;
        at = { start: pos, end: pos };
      } catch (e) {
        failed(e);
      }
    }
    selRef.current = at;
  };

  const insertScheme = async (data: Scheme) => {
    rememberSel();
    const at = { ...selRef.current };
    const id = openId.current;
    if (id == null) return;
    try {
      const added = await docsApi.addScheme(id, data);
      if (openId.current !== id) return;
      insertMark(added.token, at);
      setSchemeKeys((ks) => new Set([...ks, added.key]));
      editor.current += 1;
      setScheme(added.key);
    } catch (e) {
      failed(e);
    }
  };

  const schemeChanged = (data: Scheme) => {
    if (!scheme) return;
    draft.current = { ...draft.current, dirty: true, scheme: { key: scheme, data } };
    if (blocked.current) return;
    setSaveUi("dirty");
    schedule();
  };
  const closeScheme = () => {
    setScheme(null);
    void flush();
    requestAnimationFrame(() => bodyRef.current?.focus());
  };
  const exportScheme = async (kind: "png" | "svg" | "zip") => {
    window.clearTimeout(timer.current);
    await flush();
    const key = schemeNow.current;
    if (openId.current == null || !key) return;
    try {
      await download(docsApi.schemeUrl(openId.current, key, kind), `scheme.${kind}`);
    } catch {
      setSaveUi("error");
    }
  };

  /** Ширина картинки меняется прямо в её метке; 0 — убрать картинку из текста. */
  const setPicture = (mark: string, width: number) => {
    const next = body.replace(mark, width ? mark.replace(/(?:\|\d+)?\]\(/, `|${width}](`) : "");
    setBody(next);
    markDirty(title, next);
  };

  /** Конфликт правок: свой текст не теряем — он становится отдельным документом. */
  const saveCopy = async () => {
    const d = draft.current;
    try {
      const copy = await docsApi.create(`${d.title} (${t("моя копия")})`, d.body);
      applyDoc(copy);
      setVersions([]);
    } catch {
      setSaveUi("error");
    }
  };

  const toggleSpeak = () => {
    if (speaking) {
      stopSpeaking();
      setSpeaking(false);
      return;
    }
    const text = mdToPlain(`${title}\n\n${body}`).slice(0, 4000);
    if (!text.trim()) return;
    setSpeaking(true);
    speakUtterance({
      text,
      onEnd: () => setSpeaking(false),
      onError: () => setSpeaking(false),
    });
  };

  useEffect(() => {
    mounted.current = true;
    void docsApi.schemeTemplates().then((r) => setSchemeTpl(r.items ?? [])).catch(() => setSchemeTpl([]));
    const onHide = () => {
      if (document.visibilityState === "hidden") void flush({ keepalive: true });
      if (document.visibilityState === "visible") void loadNow.current();
    };
    const onOff = () => void flush({ keepalive: true });
    document.addEventListener("visibilitychange", onHide);
    window.addEventListener("pagehide", onOff);
    return () => {
      mounted.current = false;
      window.clearTimeout(timer.current);
      listAc.current?.abort();
      getAc.current?.abort();
      epoch.current.invalidate();
      listEpoch.current.invalidate();
      document.removeEventListener("visibilitychange", onHide);
      window.removeEventListener("pagehide", onOff);
      stopSpeaking();
      void flush({ keepalive: true });
    };
    // loadList меняется с каждой буквой поиска: берём последний через ref, а не пересоздаём подписки
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [flush]);

  useEffect(() => {
    if (screen === "edit" && !wide) return;
    const id = window.setTimeout(() => void loadList({ trash: screen === "trash" }), query ? 250 : 0);
    return () => window.clearTimeout(id);
    // rev открытого документа: после сохранения строка списка рядом получает новое название
  }, [sort, screen, loadList, query, wide, open?.id, open?.rev]);

  useEffect(() => {
    const el = listBox.current;
    if (!el) return;
    return observeBox(el, ({ h }) => setFit(Math.max(1, Math.floor(h / ROW_H))));
  }, [screen, wide]);

  useEffect(() => {
    setZoneScreens("docs", [
      { slug: "list", label: t("docs_list") },
      { slug: "trash", label: t("docs_trash") },
      { slug: "edit", label: t("docs_editor") },
    ]);
    const label =
      screen === "edit" ? t("docs_editor") : screen === "trash" ? t("docs_trash") : t("docs_list");
    setDeepRoute([{ slug: screen, label }]);
  }, [screen]);

  useEffect(() => {
    registerGoHandler((slugs) => {
      const s = slugs[0];
      if (s === "list") void backToList();
      if (s === "trash") {
        void flush().then(() => {
          openId.current = null;
          setOpen(null);
          setScreen("trash");
        });
      }
      if (s === "edit" && openId.current != null) setScreen("edit");
    });
    return () => registerGoHandler(null);
  }, [backToList, flush]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const mod = e.ctrlKey || e.metaKey;
      if (!mod) return;
      const k = e.key.toLowerCase();
      if (k === "s" && screen === "edit") {
        e.preventDefault();
        window.clearTimeout(timer.current);
        void flush();
        return;
      }
      if (screen !== "edit" || schemeNow.current) return;
      if (k === "b") {
        e.preventDefault();
        applyFmt("b");
      } else if (k === "i") {
        e.preventDefault();
        applyFmt("i");
      } else if (k === "u") {
        e.preventDefault();
        applyFmt("u");
      } else if (k === "e") {
        e.preventDefault();
        applyFmt("code");
      } else if (k === "k") {
        e.preventDefault();
        applyFmt("link");
      } else if (k === "f") {
        e.preventDefault();
        setFindOpen(true);
      } else if (k === "h") {
        e.preventDefault();
        setFindOpen(true);
      } else if (k === "z" && !e.shiftKey) {
        e.preventDefault();
        runUndo();
      } else if (k === "y" || (k === "z" && e.shiftKey)) {
        e.preventDefault();
        runRedo();
      } else if (k === "m" && e.shiftKey) {
        e.preventDefault();
        setEditMode((m) => (m === "source" ? "preview" : "source"));
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [screen, title, body, flush]);

  const onTitle = (v: string) => {
    setTitle(v);
    markDirty(v, body);
  };
  const onBody = (v: string) => {
    setBody(v);
    markDirty(title, v);
  };

  const onDrop = (e: DragEvent<HTMLTextAreaElement>) => {
    const files = [...e.dataTransfer.files].filter((f) => f.type.startsWith("image/"));
    if (!files.length) return;
    e.preventDefault();
    void insertImages(files);
  };

  const onPaste = (e: ClipboardEvent<HTMLTextAreaElement>) => {
    const files = [...(e.clipboardData.files ?? [])].filter((f) => f.type.startsWith("image/"));
    if (files.length) {
      e.preventDefault();
      void insertImages(files);
      return;
    }
    // Ctrl+Shift+V / plain: нет text/html — оставляем браузерный paste.
    const html = e.clipboardData.getData("text/html");
    if (!html) return;
    e.preventDefault();
    const md = htmlToMd(html);
    rememberSel();
    const { start, end } = selRef.current;
    const next = body.slice(0, start) + md + body.slice(end);
    setBody(next);
    markDirty(title, next);
  };

  // искал сервер: он смотрит весь текст и надписи схем
  const filtered = useMemo(() => (screen === "trash" ? items : sortItems(items, sort)), [items, sort, screen]);
  const listed = pageOf(filtered, page, fit);
  const verFit = 2;
  const versPage = pageOf(versions, verPage, verFit);
  const docId = open?.id ?? null;
  const url = useMemo(() => (docId == null ? null : (key: string) => docsApi.fileUrl(docId, key)), [docId]);
  const previewHtml = useMemo(() => mdToHtml(title, body, url), [title, body, url]);
  const pictures = useMemo(() => picturesOf(body), [body]);
  const alone = Boolean(open?.kind && open.kind !== "text");
  const makeNew = (data: Scheme, name: string) => void createScheme(data, name);

  const editScheme = (key: string) => {
    void flush().then(() => {
      editor.current += 1;
      setScheme(key);
    });
  };
  const statusLabel =
    guest || saveUi === "guest"
      ? t("docs_need_crew")
      : saveUi === "saving"
        ? t("docs_saving")
        : saveUi === "saved"
          ? t("docs_saved")
          : saveUi === "conflict"
            ? t("docs_conflict")
            : saveUi === "error"
              ? t("docs_save_err")
              : saveUi === "dirty"
                ? t("docs_saving")
                : "";

  const fmtLabel = (id: FormatId) => t(`docs_fmt_${id}` as "docs_fmt_b");

  return (
    <section className="docs-panel" data-testid="docs-panel" data-docs-screen={screen}>
      <div
        className="docs-print-sheet"
        data-testid="docs-print-sheet"
        aria-hidden
        dangerouslySetInnerHTML={{ __html: previewHtml }}
      />

      {screen === "edit" && (!wide || !side) ? null : (
        <div className="docs-side panel">
          <h3>{t("МОИ ДОКУМЕНТЫ")}</h3>
          <div className="docs-toolbar">
            {screen !== "trash" ? (
              <>
                <div className="docs-new-wrap">
                  <button type="button" className="btn" data-testid="docs-new" disabled={guest} onClick={() => void createDoc()}>
                    {t("docs_new")}
                  </button>
                  <MenuButton id="docs-templates" label="▾" title={t("Заготовки")} disabled={guest}
                    items={() => docTemplates().map((tpl) => ({ label: tpl.label, id: `docs-tpl-${tpl.id}`, run: () => void createDoc(tpl) }))} />
                </div>
                <MenuButton id="docs-new-scheme" className="btn" label={t("+ СХЕМА ▾")} disabled={guest}
                  items={() => schemeItems(schemeTpl, makeNew, () => setSteps("new"))} />
                <button type="button" className="btn ghost" data-testid="docs-import" disabled={guest} onClick={() => fileRef.current?.click()}>
                  {t("docs_import")}
                </button>
                <input
                  ref={fileRef}
                  type="file"
                  accept=".txt,.md,.markdown,.docx,.stdoc"
                  hidden
                  data-testid="docs-import-input"
                  onChange={(e) => void onImport(e.target.files?.[0] ?? null)}
                />
                <button
                  type="button"
                  className="btn ghost"
                  data-testid="docs-goto-trash"
                  disabled={guest}
                  onClick={() => {
                    setScreen("trash");
                    setPage(0);
                    setQuery("");
                  }}
                >
                  {t("docs_trash")}
                </button>
              </>
            ) : (
              <button
                type="button"
                className="btn ghost"
                data-testid="docs-back-list"
                onClick={() => {
                  setScreen("list");
                  setPage(0);
                }}
              >
                {t("docs_back")}
              </button>
            )}
            <input
              className="docs-search"
              data-testid="docs-search"
              value={query}
              placeholder={t("docs_search")}
              aria-label={t("docs_search")}
              onChange={(e) => {
                setQuery(e.target.value);
                setPage(0);
              }}
            />
            <select
              className="docs-sort"
              data-testid="docs-sort"
              value={sort}
              aria-label={t("docs_sort")}
              onChange={(e) => setSort(e.target.value as DocSort)}
            >
              <option value="updated">{t("docs_sort_updated")}</option>
              <option value="created">{t("docs_sort_created")}</option>
              <option value="title">{t("docs_sort_title")}</option>
            </select>
            {screen === "edit" ? null : <span className={`docs-status ${guest ? "err" : ""}`} data-testid="docs-status">
              {guest ? t("docs_need_crew") : listErr || fileErr}
            </span>}
          </div>
          <div className="docs-list" ref={listBox} data-testid="docs-list">
            {guest ? (
              <div className="docs-empty">{t("docs_need_crew")}</div>
            ) : filtered.length === 0 ? (
              <div className="docs-empty">{query.trim() ? t("Ничего не найдено по «{0}».").replace("{0}", query.trim()) : screen === "trash" ? t("docs_trash_empty") : t("docs_empty")}</div>
            ) : (
              listed.rows.map((row) => (
                <div key={row.id} className="docs-row-wrap" data-testid="docs-row" data-doc-id={row.id}>
                  <button type="button" className={`docs-row${row.id === docId ? " on" : ""}`} disabled={screen === "trash"} onClick={() => void openDoc(row.id)}>
                    <span className="docs-row-title">{MARKS[row.kind ?? ""] ?? ""}{row.title || t("docs_untitled")}</span>
                    <span className="docs-row-meta">
                      {row.kind === "flow" ? t("Блок-схема") : row.kind === "site" ? t("Макет сайта") : `${t("docs_words")} ${row.words}`}
                      {" · "}
                      {when(screen === "trash" ? row.deleted_at : sort === "created" ? row.created_at : row.updated_at)}
                    </span>
                  </button>
                  {screen !== "trash" ? (
                    <button
                      type="button"
                      className="btn ghost docs-row-action"
                      data-testid="docs-trash-one"
                      aria-label={t("docs_trash")}
                      onClick={() => void moveToTrash(row.id)}
                    >
                      🗑
                    </button>
                  ) : (
                    <>
                      <button type="button" className="btn ghost docs-row-action" data-testid="docs-restore-trash" onClick={() => void restoreFromTrash(row.id)}>
                        {t("docs_restore_trash")}
                      </button>
                      <button type="button" className="btn ghost docs-row-action" data-testid="docs-purge" onClick={() => setAsking({ id: row.id, title: row.title })}>
                        {t("docs_purge")}
                      </button>
                    </>
                  )}
                </div>
              ))
            )}
          </div>
          {filtered.length > fit ? <Pager page={listed.page} pages={listed.pages} onPage={setPage} /> : null}
        </div>
      )}
      {screen !== "edit" ? (
        wide ? <div className="docs-blank panel"><h3>{t("РЕДАКТОР")}</h3><p className="muted">{t("Выберите документ или создайте новый")}</p></div> : null
      ) : (
        <div className="docs-editor panel" data-testid="docs-editor" data-doc-id={open?.id ?? ""} data-rev={rev} data-mode={editMode}>
          <div className="docs-toolbar">
            <button type="button" className="btn ghost" data-testid="docs-back" onClick={() => void backToList()}>
              {t("docs_back")}
            </button>
            {wide ? <SideToggle className="btn ghost" on={side} onToggle={toggleSide} /> : null}
            <button type="button" className="btn ghost" data-testid="docs-save-now" onClick={() => void flush()}>
              {t("docs_save_now")}
            </button>
            <button type="button" className="btn ghost" data-testid="docs-print" onClick={() => void printDoc()}>
              {t("docs_print")}
            </button>
            <MenuButton id="docs-export" label={t("docs_export")}
              items={() => EXPORTS.map((fmt) => ({
                label: fmt.toUpperCase() + (fmt === "pdf" ? ` (${t("docs_pdf_via_print")})` : ""), id: `docs-export-${fmt}`, run: () => void doExport(fmt),
              }))} />
            {!scheme ? (<>
            <button
              type="button"
              className={"btn ghost" + (editMode === "preview" ? " docs-on" : "")}
              data-testid="docs-visual"
              onClick={() => setEditMode((m) => (m === "source" ? "preview" : "source"))}
            >
              {t("docs_visual")}
            </button>
            <button type="button" className="btn ghost" data-testid="docs-find-toggle" onClick={() => setFindOpen((v) => !v)}>
              {t("docs_find")}
            </button>
            <button type="button" className={"btn ghost" + (speaking ? " docs-on" : "")} data-testid="docs-speak" onClick={toggleSpeak}>
              {t("docs_speak")}
            </button>
            <button type="button" className="btn ghost" data-testid="docs-image" onClick={() => imgRef.current?.click()}>
              {t("docs_image")}
            </button>
            <input ref={imgRef} type="file" accept="image/*" multiple hidden data-testid="docs-image-input" onChange={(e) => {
              const files = [...(e.target.files ?? [])];
              e.target.value = "";
              void insertImages(files);
            }} />
            <MenuButton id="docs-scheme" label={t("СХЕМА ▾")} items={() => schemeItems(schemeTpl, (d) => void insertScheme(d), () => setSteps("insert"))} />
            </>) : null}
            {openId.current != null ? (
              <button type="button" className="btn ghost" data-testid="docs-trash-open" onClick={() => void moveToTrash(openId.current!)}>
                {t("docs_trash")}
              </button>
            ) : null}
            {saveUi === "conflict" ? (
              <>
                <button type="button" className="btn" data-testid="docs-reload" onClick={() => void reloadServer()}>
                  {t("docs_reload")}
                </button>
                <button type="button" className="btn" data-testid="docs-save-copy" onClick={() => void saveCopy()}>
                  {t("Сохранить моё копией")}
                </button>
              </>
            ) : null}
            <span className={`docs-status ${saveUi === "saved" ? "ok" : saveUi === "conflict" || saveUi === "error" ? "err" : ""}`} data-testid="docs-status">
              {statusLabel}
            </span>
            {fileErr ? <span className="docs-status err" role="alert" data-testid="docs-file-err">{fileErr}</span> : null}
            {!alone ? (
              <span className="docs-row-meta">
                {t("docs_words")} {wordCount(body)}
              </span>
            ) : null}
          </div>

          {!scheme ? <div className="docs-fmtbar" data-testid="docs-fmtbar">
            <button type="button" className="btn ghost docs-fmt" data-testid="docs-undo" onClick={runUndo} title={t("docs_fmt_undo")}>
              ↶
            </button>
            <button type="button" className="btn ghost docs-fmt" data-testid="docs-redo" onClick={runRedo} title={t("docs_fmt_redo")}>
              ↷
            </button>
            {FORMAT_MAIN.map((id) => (
              <button key={id} type="button" className="btn ghost docs-fmt" data-testid={`docs-fmt-${id}`} title={fmtLabel(id)} onClick={() => applyFmt(id)}>
                {id === "li" ? "•" : id === "ol" ? "1." : id === "task" ? "☐" : id === "quote" ? "❝" : id.toUpperCase()}
              </button>
            ))}
            <button type="button" className="btn ghost docs-fmt" data-testid="docs-fmt-more" onClick={() => setMoreFmt((v) => !v)}>
              ⋯
            </button>
            {moreFmt
              ? FORMAT_MORE.map((id) => (
                  <button key={id} type="button" className="btn ghost docs-fmt" data-testid={`docs-fmt-${id}`} title={fmtLabel(id)} onClick={() => applyFmt(id)}>
                    {id === "hl" ? "==" : id === "code" ? "</>" : id === "link" ? "🔗" : "▦"}
                  </button>
                ))
              : null}
          </div> : null}

          {findOpen && !scheme ? (
            <div className="docs-find" data-testid="docs-find">
              <input data-testid="docs-find-q" value={findQ} placeholder={t("docs_find")} onChange={(e) => setFindQ(e.target.value)} />
              <input data-testid="docs-repl-q" value={replQ} placeholder={t("docs_replace")} onChange={(e) => setReplQ(e.target.value)} />
              <button
                type="button"
                className="btn ghost"
                data-testid="docs-find-next"
                onClick={() => {
                  const from = Math.max(selRef.current.end, bodyRef.current?.selectionEnd ?? 0);
                  let at = findNext(body, findQ, from);
                  if (at < 0) at = findNext(body, findQ, 0);
                  if (at < 0 || !bodyRef.current) return;
                  bodyRef.current.focus();
                  bodyRef.current.setSelectionRange(at, at + findQ.length);
                  selRef.current = { start: at, end: at + findQ.length };
                }}
              >
                {t("docs_find_next")}
              </button>
              <button
                type="button"
                className="btn ghost"
                data-testid="docs-replace-one"
                onClick={() => {
                  const el = bodyRef.current;
                  if (!el || !findQ) return;
                  const { start, end } = { start: el.selectionStart, end: el.selectionEnd };
                  const selected = body.slice(start, end);
                  if (selected.toLowerCase() === findQ.toLowerCase()) {
                    const next = body.slice(0, start) + replQ + body.slice(end);
                    setBody(next);
                    markDirty(title, next);
                  }
                }}
              >
                {t("docs_replace")}
              </button>
              <button
                type="button"
                className="btn ghost"
                data-testid="docs-replace-all"
                onClick={() => {
                  const r = replaceAll(body, findQ, replQ);
                  setBody(r.body);
                  markDirty(title, r.body);
                }}
              >
                {t("docs_replace_all")}
              </button>
            </div>
          ) : null}

          <input
            className="docs-title-input"
            data-testid="docs-title"
            value={title}
            aria-label={t("docs_title")}
            onChange={(e) => onTitle(e.target.value)}
          />
          {scheme && docId != null ? (
            <Suspense fallback={<div className="docs-empty">…</div>}>
              <SchemePane key={editor.current} docId={docId} schemeKey={scheme} start={draft.current.scheme?.key === scheme ? draft.current.scheme.data : null}
                onChange={schemeChanged} onClose={alone ? undefined : closeScheme} onExport={(k) => void exportScheme(k)} />
            </Suspense>
          ) : editMode === "source" ? (
            <textarea
              ref={bodyRef}
              className="docs-body-input"
              data-testid="docs-body"
              value={body}
              aria-label={t("docs_body")}
              onChange={(e) => onBody(e.target.value)}
              onSelect={rememberSel}
              onClick={rememberSel}
              onKeyUp={rememberSel}
              onPaste={onPaste}
              onDrop={onDrop}
            />
          ) : (
            <div className="docs-preview" data-testid="docs-preview" dangerouslySetInnerHTML={{ __html: previewHtml }}
              onDoubleClick={(e) => {
                const key = (e.target as HTMLElement).dataset?.key;
                if (key && schemeKeys.has(key)) editScheme(key);
              }} />
          )}
          {pictures.length && !scheme && docId != null ? (
            <div className="docs-pics" data-testid="docs-pics">
              {pictures.map((p, i) => (
                <figure key={`${p.key}-${i}`}>
                  <button type="button" title={schemeKeys.has(p.key) ? t("Править схему") : t("Показать в тексте")}
                    onClick={() => {
                      if (schemeKeys.has(p.key)) {
                        editScheme(p.key);
                        return;
                      }
                      setEditMode("source");
                      requestAnimationFrame(() => {
                        bodyRef.current?.focus();
                        bodyRef.current?.setSelectionRange(p.at, p.at + p.mark.length);
                      });
                    }}>
                    <img src={docsApi.fileUrl(docId, p.key)} alt="" loading="lazy" />
                  </button>
                  <figcaption>
                    {schemeKeys.has(p.key) ? (
                      <button type="button" className="btn ghost" data-testid="docs-edit-scheme" onClick={() => editScheme(p.key)}>{t("ПРАВИТЬ")}</button>
                    ) : null}
                    <button type="button" className="btn ghost" title={t("Мельче")} aria-label={t("Мельче")} onClick={() => setPicture(p.mark, Math.max(40, Math.round((p.width || 560) / 1.25)))}>−</button>
                    <button type="button" className="btn ghost" title={t("Крупнее")} aria-label={t("Крупнее")} onClick={() => setPicture(p.mark, Math.min(1600, Math.round((p.width || 560) * 1.25)))}>+</button>
                    <button type="button" className="btn ghost" title={t("Убрать из текста")} aria-label={t("Убрать из текста")} onClick={() => setPicture(p.mark, 0)}>✕</button>
                  </figcaption>
                </figure>
              ))}
            </div>
          ) : null}
          {versions.length && !(scheme && !alone) ? (
            <div className="docs-versions" data-testid="docs-versions">
              {versPage.rows.map((v) => (
                <div key={v.id} className="docs-ver">
                  <span>
                    {when(v.created_at)} · {v.title || t("docs_untitled")}{alone ? "" : ` · ${t("docs_words")} ${v.words}`}
                  </span>
                  <button type="button" className="btn ghost" data-testid="docs-look" onClick={() => {
                    if (docId != null) void docsApi.version(docId, v.id).then(setLook, () => setSaveUi("error"));
                  }}>
                    {t("Посмотреть")}
                  </button>
                  <button type="button" className="btn ghost" data-testid="docs-restore" onClick={() => void restore(v.id)}>
                    {t("docs_restore")}
                  </button>
                </div>
              ))}
              {versions.length > verFit ? <Pager page={versPage.page} pages={versPage.pages} onPage={setVerPage} /> : null}
            </div>
          ) : null}
        </div>
      )}
      {steps ? (
        <StepsDialog onClose={() => setSteps(null)} onDone={(data) => {
          const how = steps;
          setSteps(null);
          if (how === "new") makeNew(data, t("Блок-схема"));
          else void insertScheme(data);
        }} />
      ) : null}
      {asking ? (
        <Dialog title={t("Удалить насовсем")} onClose={() => setAsking(null)}>
          <p>{asking.title || t("docs_untitled")}</p>
          <p>{t("Удалить документ насовсем? Это не отменить.")}</p>
          <div className="sch-row">
            <button type="button" className="btn ghost" data-first onClick={() => setAsking(null)}>{t("ОТМЕНА")}</button>
            <button type="button" className="btn" data-testid="docs-purge-yes" onClick={() => {
              void purgeDoc(asking.id);
              setAsking(null);
            }}>{t("УДАЛИТЬ")}</button>
          </div>
        </Dialog>
      ) : null}
      {look ? (
        <Dialog title={look.title || t("docs_untitled")} onClose={() => setLook(null)} wide>
          <div className="sch-look docs-preview" data-testid="docs-look-body" dangerouslySetInnerHTML={{ __html: mdToHtml("", look.body, url) }} />
          <div className="sch-row">
            <button type="button" className="btn" data-first onClick={() => {
              void restore(look.id);
              setLook(null);
            }}>{t("docs_restore")}</button>
            <button type="button" className="btn ghost" onClick={() => setLook(null)}>{t("ЗАКРЫТЬ")}</button>
          </div>
        </Dialog>
      ) : null}
    </section>
  );
}
