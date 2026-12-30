/** Читалка «Книга»: 1 стр / разворот / 2 языка / прокрутка + темы (порт book_reader UI). */
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type MouseEvent } from "react";
import { t } from "../i18n";
import {
  countWords,
  etaMinutes,
  paginateBookText,
  type BookMode,
  type BookTheme,
} from "./bookPaginate";
import { bt } from "./bookI18n";
import { findAll, loadMarks, pageStarts, saveMarks, segAt, segments, wordAt, type Mark } from "./bookText";
import { BookPlayer, charAtPoint, FindPanel, MarksPanel, PageText, WordCard, type Tint } from "./BookTools";
import { useBookVoice } from "./useBookVoice";
import { detectLang } from "../english/voices";
import { fixedBilingualRight, parasFromSegments, rightFromSegments, splitParas, type BiSeg } from "./biPageTr";

type Props = {
  text: string;
  title: string;
  textId?: number | null;
  /** язык книги: по нему выбирается голос и перевод */
  lang?: string;
  fontPt: number;
  mode: BookMode;
  theme: BookTheme;
  onFontPt: (n: number) => void;
  onMode: (m: BookMode) => void;
  onTheme: (th: BookTheme) => void;
  onLibrary: () => void;
  onHyperdrive: () => void;
  onCards?: () => void;
  /** «⌨ НА МОСТИК» — отправить книгу в слепую печать */
  onBridge?: () => void;
};

/** line-height текста в порте (px); fallback = font × 1.95 как в CSS */
function readScrollLineHeight(port: HTMLElement): number {
  const sample =
    port.querySelector<HTMLElement>(".sr-book-scroll-para") ||
    port.querySelector<HTMLElement>(".sr-book-sheet.scroll") ||
    port;
  const cs = getComputedStyle(sample);
  const lh = parseFloat(cs.lineHeight);
  if (Number.isFinite(lh) && lh > 0) return lh;
  const fs = parseFloat(cs.fontSize);
  return (Number.isFinite(fs) && fs > 0 ? fs : 16) * 1.95;
}

/**
 * Подгонка порта под целое число строк + шаг «страница − 1 строка»
 * (как Tk yview_scroll(…, "pages"): последняя строка → первая на новом экране).
 */
function fitScrollPage(port: HTMLElement): { lineHeight: number; lines: number; step: number } {
  const frame = port.parentElement;
  port.style.flex = "";
  port.style.height = "";
  if (!frame) {
    const lh = readScrollLineHeight(port);
    const lines = Math.max(2, Math.floor(port.clientHeight / lh));
    return { lineHeight: lh, lines, step: Math.max(lh, (lines - 1) * lh) };
  }
  const fs = getComputedStyle(frame);
  const padY = (parseFloat(fs.paddingTop) || 0) + (parseFloat(fs.paddingBottom) || 0);
  const avail = Math.max(0, frame.clientHeight - padY);
  const lh = readScrollLineHeight(port);
  const lines = Math.max(2, Math.floor(avail / Math.max(1, lh)));
  const fitH = lines * lh;
  port.style.flex = "0 0 auto";
  port.style.height = `${fitH}px`;
  return { lineHeight: lh, lines, step: Math.max(lh, (lines - 1) * lh) };
}

type Look = { margin: "narrow" | "normal" | "wide"; font: string };
const LOOK_KEY = "st_book_look";
const FONTS = [["", "bookish"], ["Georgia, serif", "Georgia"], ["'Times New Roman', serif", "Times"], ["'Segoe UI', sans-serif", "Segoe"], ["Verdana, sans-serif", "Verdana"]] as const;
const MARGINS = { narrow: "0.5rem", normal: "", wide: "clamp(2rem, 8vw, 7rem)" };
function loadLook(): Look {
  try {
    return { margin: "normal", font: "", ...(JSON.parse(localStorage.getItem(LOOK_KEY) || "{}") as Partial<Look>) };
  } catch {
    return { margin: "normal", font: "" };
  }
}

export default function BookReaderView({
  text,
  title,
  textId = null,
  lang,
  fontPt,
  mode,
  theme,
  onFontPt,
  onMode,
  onTheme,
  onLibrary,
  onHyperdrive,
  onCards,
  onBridge,
}: Props) {
  const rootRef = useRef<HTMLElement | null>(null);
  const scrollRef = useRef<HTMLElement | null>(null);
  /** Абзацы через пустую строку: страницы — точные куски этого текста, места считаем по нему. */
  const book = useMemo(() => splitParas(text).join("\n\n"), [text]);
  const pages = useMemo(() => paginateBookText(book, mode), [book, mode]);
  const starts = useMemo(() => pageStarts(book, pages), [book, pages]);
  // Алфавит важнее пометки на полке: русскую книгу с пометкой «en» английский голос прочесть не сможет.
  const seen = detectLang(book.slice(0, 4000));
  const said = (lang || "").slice(0, 2);
  const bookLang = seen === "ru" || seen === "uk" || !said || said === "ru" || said === "uk" ? seen : said;
  const voice = useBookVoice(book, bookLang);
  const [loud, setLoud] = useState(false);
  const [side, setSide] = useState<"find" | "marks" | null>(null);
  const [query, setQuery] = useState("");
  const [hit, setHit] = useState(0);
  const [marks, setMarks] = useState<Mark[]>(() => loadMarks(textId));
  const [word, setWord] = useState<{ a: number; b: number; x: number; y: number } | null>(null);
  const [look, setLook] = useState(loadLook);
  const keepAt = useRef(0);                 // место в книге: переживает смену режима
  const [idx, setIdx] = useState(0);
  /** прогресс вертикальной прокрутки 0…1 (режим scroll) */
  const [scrollFrac, setScrollFrac] = useState(0);
  /** сегменты 2ЯЗ — полный параллельный текст */
  const [biSegs, setBiSegs] = useState<BiSeg[]>([]);
  /** как desktop book_reader._fullscreen — ЭКРАН / ✕ */
  const [fullscreen, setFullscreen] = useState(false);

  useEffect(() => {
    keepAt.current = 0;
    setMarks(loadMarks(textId));
    setQuery("");
    setWord(null);
  }, [book, textId]);
  const pageOf = useCallback((at: number) => {
    let i = starts.findIndex((s) => s > at);
    i = i < 0 ? starts.length - 1 : Math.max(0, i - 1);
    return mode === "spread" ? i - (i % 2) : i;
  }, [starts, mode]);
  useEffect(() => {
    setIdx(pageOf(keepAt.current));
  }, [pageOf]);

  useEffect(() => {
    if (mode !== "bilingual" || textId == null) {
      setBiSegs([]);
      return;
    }
    let cancelled = false;
    void (async () => {
      const all: BiSeg[] = [];
      let offset = 0;
      const pageSize = 800;
      try {
        while (!cancelled) {
          const r = await fetch(
            `/api/reader/${textId}/bilingual?offset=${offset}&limit=${pageSize}`,
            { credentials: "include" },
          );
          if (!r.ok) break;
          const rows = (await r.json()) as BiSeg[];
          if (!Array.isArray(rows) || !rows.length) break;
          all.push(
            ...rows.map((x) => ({
              original: x.original || "",
              translation: x.translation || "",
              para_idx: Number(x.para_idx) || 0,
            })),
          );
          if (rows.length < pageSize) break;
          offset += rows.length;
          if (offset > 20000) break;
        }
        if (!cancelled) setBiSegs(all);
      } catch {
        if (!cancelled) setBiSegs([]);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [mode, textId]);

  /* левая страница режется по `text` — ищем индекс в тех же абзацах */
  const bookOrigParas = useMemo(() => splitParas(text), [text]);
  const bookTrParas = useMemo(() => {
    if (!biSegs.length) return [] as string[];
    const fromSeg = parasFromSegments(biSegs);
    /* если абзацев перевода столько же, сколько в оригинале — ок; иначе по para_idx */
    return fromSeg.tr;
  }, [biSegs]);

  const exitFullscreen = useCallback(async () => {
    setFullscreen(false);
    const doc = document as Document & { webkitExitFullscreen?: () => Promise<void> };
    if (document.fullscreenElement || doc.webkitExitFullscreen) {
      try {
        if (document.exitFullscreen) await document.exitFullscreen();
        else await doc.webkitExitFullscreen?.();
      } catch {
        /* ignore */
      }
    }
  }, []);

  const enterFullscreen = useCallback(async () => {
    setFullscreen(true);
    const el = rootRef.current as (HTMLElement & { webkitRequestFullscreen?: () => Promise<void> }) | null;
    if (!el) return;
    try {
      if (el.requestFullscreen) await el.requestFullscreen();
      else await el.webkitRequestFullscreen?.();
    } catch {
      /* CSS .is-fs уже покрывает весь экран */
    }
  }, []);

  const toggleFullscreen = useCallback(() => {
    if (fullscreen) void exitFullscreen();
    else void enterFullscreen();
  }, [fullscreen, enterFullscreen, exitFullscreen]);

  useEffect(() => {
    const onFsChange = () => {
      const el = rootRef.current;
      const apiOn = Boolean(el && document.fullscreenElement === el);
      /* Esc из Fullscreen API — выключаем и CSS-фолбэк .is-fs */
      if (!document.fullscreenElement) setFullscreen(false);
      else if (apiOn) setFullscreen(true);
    };
    document.addEventListener("fullscreenchange", onFsChange);
    document.addEventListener("webkitfullscreenchange", onFsChange as EventListener);
    return () => {
      document.removeEventListener("fullscreenchange", onFsChange);
      document.removeEventListener("webkitfullscreenchange", onFsChange as EventListener);
    };
  }, []);

  useEffect(() => {
    return () => {
      if (document.fullscreenElement) void document.exitFullscreen().catch(() => undefined);
    };
  }, []);

  const safeIdx = Math.max(0, Math.min(idx, Math.max(0, pages.length - 1)));
  const left = pages[safeIdx] || "";
  /* 2ЯЗ: справа перевод только текущей левой страницы (не вся книга) */
  const scrollParas = useMemo(() => {
    let at = 0;
    return (mode === "scroll" ? book.split("\n\n") : []).map((p): [string, number] => {
      const from = at;
      at += p.length + 2;
      return [p, from];
    });
  }, [mode, book]);
  const biRight = useMemo(() => {
    if (mode !== "bilingual") return "";
    if (biSegs.length) {
      const bySeg = rightFromSegments(left, biSegs);
      if (bySeg) return bySeg;
    }
    const byPara = fixedBilingualRight(left, bookOrigParas, bookTrParas);
    if (byPara) return byPara;
    return biSegs.length ? t("hd_ctx_tr") : "";
  }, [mode, left, bookOrigParas, bookTrParas, biSegs]);
  const right = mode === "spread" ? pages[safeIdx + 1] || "" : mode === "bilingual" ? biRight : "";

  const wordsTotal = countWords(text);
  const wordsBefore = pages.slice(0, safeIdx).reduce((n, p) => n + countWords(p), 0);
  const wordsLeft = Math.max(0, wordsTotal - wordsBefore);
  const pageLabel =
    mode === "spread"
      ? `${safeIdx + 1}–${Math.min(safeIdx + 2, pages.length)} / ${pages.length}`
      : mode === "scroll"
        ? `${Math.round(scrollFrac * 100)}%`
        : `${safeIdx + 1} / ${pages.length}`;
  const pct =
    mode === "scroll"
      ? Math.round(scrollFrac * 100)
      : wordsTotal
        ? Math.min(100, Math.round((wordsBefore / wordsTotal) * 100))
        : 0;
  const canPrev = mode === "scroll" ? scrollFrac > 0.001 : safeIdx > 0;
  const canNext =
    mode === "scroll"
      ? scrollFrac < 0.998
      : safeIdx < pages.length - (mode === "spread" ? 2 : 1);

  const syncScrollFrac = useCallback((el: HTMLElement) => {
    const max = Math.max(0, el.scrollHeight - el.clientHeight);
    setScrollFrac(max > 0 ? Math.min(1, Math.max(0, el.scrollTop / max)) : 0);
  }, []);

  /** desktop yview_scroll(±1, "pages"): шаг = (N−1)·lh, последняя строка остаётся первой */
  const scrollByPage = useCallback(
    (dir: -1 | 1) => {
      const el = scrollRef.current;
      if (!el) return;
      const { step } = fitScrollPage(el);
      const max = Math.max(0, el.scrollHeight - el.clientHeight);
      if (max <= 0 || step <= 0) {
        syncScrollFrac(el);
        return;
      }
      const cur = el.scrollTop;
      const next = Math.max(0, Math.min(max, cur + dir * step));
      el.scrollTop = next;
      syncScrollFrac(el);
    },
    [syncScrollFrac],
  );

  const go = useCallback(
    (delta: number) => {
      if (mode === "scroll") {
        scrollByPage(delta < 0 ? -1 : 1);
        return;
      }
      const step = mode === "spread" ? 2 : 1;
      setIdx((i) => Math.max(0, Math.min(pages.length - 1, i + delta * step)));
    },
    [mode, pages.length, scrollByPage],
  );

  /* callback-ref: слушатель вешается когда порт реально смонтирован */
  const setScrollNode = useCallback(
    (node: HTMLDivElement | null) => {
      scrollRef.current = node;
      if (!node) return;
      syncScrollFrac(node);
    },
    [syncScrollFrac],
  );

  useEffect(() => {
    if (mode !== "scroll") {
      setScrollFrac(0);
      return;
    }
    const el = scrollRef.current;
    if (!el) return;
    const layout = () => {
      fitScrollPage(el);
      syncScrollFrac(el);
    };
    layout();
    const onScroll = () => syncScrollFrac(el);
    el.addEventListener("scroll", onScroll, { passive: true });
    const frame = el.parentElement;
    const ro =
      typeof ResizeObserver !== "undefined"
        ? new ResizeObserver(() => {
            layout();
          })
        : null;
    if (frame) ro?.observe(frame);
    else ro?.observe(el);
    return () => {
      el.removeEventListener("scroll", onScroll);
      ro?.disconnect();
      el.style.flex = "";
      el.style.height = "";
    };
  }, [mode, text, fontPt, fullscreen, syncScrollFrac]);

  useEffect(() => {
    /* фокус на читалке — ←→ листают страницы, а не toolbar */
    rootRef.current?.focus({ preventScroll: true });
  }, [mode, textId]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target;
      if (
        t instanceof HTMLElement &&
        (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.isContentEditable)
      ) {
        return;
      }
      /* пока «Книга» на экране — стрелки листают (не прыжок по вкладкам) */
      if (!rootRef.current) return;
      if (e.key === "F11") {
        e.preventDefault();
        e.stopPropagation();
        toggleFullscreen();
        return;
      }
      if (e.key === "Escape" && fullscreen) {
        e.preventDefault();
        e.stopPropagation();
        void exitFullscreen();
        return;
      }
      if (mode === "scroll") {
        const el = scrollRef.current;
        const top = el?.scrollTop ?? 0;
        const max = el ? Math.max(0, el.scrollHeight - el.clientHeight) : 0;
        const up = e.key === "ArrowLeft" || e.key === "ArrowUp" || e.key === "PageUp";
        const down = e.key === "ArrowRight" || e.key === "ArrowDown" || e.key === "PageDown";
        if (up && top > 0) {
          e.preventDefault();
          e.stopPropagation();
          go(-1);
        } else if (down && top < max - 1) {
          e.preventDefault();
          e.stopPropagation();
          go(1);
        }
        return;
      }
      if ((e.key === "ArrowLeft" || e.key === "PageUp") && canPrev) {
        e.preventDefault();
        e.stopPropagation();
        go(-1);
      } else if ((e.key === "ArrowRight" || e.key === "PageDown") && canNext) {
        e.preventDefault();
        e.stopPropagation();
        go(1);
      }
    };
    /* capture — раньше App/keyboardNav */
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [fullscreen, toggleFullscreen, exitFullscreen, canPrev, canNext, go, mode]);

  useEffect(() => {
    if (mode !== "scroll") keepAt.current = starts[safeIdx] ?? 0;
  }, [safeIdx, starts, mode]);

  /** Показать место книги: страницу или абзац прокрутки. */
  const show = useCallback((at: number) => {
    keepAt.current = at;
    if (mode !== "scroll") {
      setIdx(pageOf(at));
      return;
    }
    requestAnimationFrame(() => {
      const rows = [...(scrollRef.current?.querySelectorAll<HTMLElement>("[data-at]") ?? [])];
      rows.filter((el) => Number(el.dataset.at) <= at).pop()?.scrollIntoView?.({ block: "center" });
    });
  }, [mode, pageOf]);

  /** Первый символ того, что сейчас на экране. */
  const here = (): number => {
    if (mode !== "scroll") return starts[safeIdx] ?? 0;
    const port = scrollRef.current;
    const top = port?.getBoundingClientRect().top ?? 0;
    const first = [...(port?.querySelectorAll<HTMLElement>("[data-at]") ?? [])].find((el) => el.getBoundingClientRect().bottom > top);
    return Number(first?.dataset.at ?? 0);
  };
  const shownEnd = mode === "scroll" ? book.length
    : (starts[safeIdx + (mode === "spread" ? 1 : 0)] ?? starts[safeIdx] ?? 0) + (pages[safeIdx + (mode === "spread" ? 1 : 0)] ?? left).length;

  const seg = voice.seg;
  useEffect(() => {
    if (!seg || voice.state !== "playing") return;
    if (mode === "scroll" || seg.a < (starts[safeIdx] ?? 0) || seg.a >= shownEnd) show(seg.a);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- листаем за голосом, а не за рукой читателя
  }, [seg]);

  const found = useMemo(() => (side === "find" ? findAll(book, query) : []), [side, book, query]);
  useEffect(() => {
    if (!found.length) return;
    const i = Math.max(0, found.findIndex((f) => f.a >= keepAt.current));
    setHit(i);
    show(found[i]!.a);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- только на новый запрос
  }, [found]);

  const putMarks = (rows: Mark[]) => {
    rows.sort((x, y) => x.a - y.a);
    saveMarks(textId, rows);
    setMarks(rows);
  };
  const markHere = () => {
    const at = here();
    const old = marks.find((m) => m.a === m.b && m.a >= at && m.a < Math.max(shownEnd, at + 1) && (mode !== "scroll" || m.a === at));
    putMarks(old ? marks.filter((m) => m !== old) : [...marks, { a: at, b: at, text: book.slice(at, at + 60), note: "", ts: Date.now() }]);
  };
  const quote = (at: number, withNote: boolean) => {
    const segs = segments(book);
    const s = segs[segAt(segs, at)];
    if (!s) return;
    putMarks([...marks, { a: s.a, b: s.b, text: s.text, note: "", ts: Date.now() }]);
    if (withNote) setSide("marks");
  };
  const setLookTo = (patch: Partial<Look>) => {
    const next = { ...look, ...patch };
    localStorage.setItem(LOOK_KEY, JSON.stringify(next));
    setLook(next);
  };
  const tints: Tint[] = [
    ...marks.filter((m) => m.b > m.a).map((m) => ({ a: m.a, b: m.b, cls: "sr-quote" })),
    ...(seg ? [{ a: seg.a, b: seg.b, cls: "sr-voice" }] : []),
    ...(found[hit] ? [{ ...found[hit]!, cls: "sr-found" }] : []),
  ];
  // Лист длиннее экрана: читаемая или найденная фраза должна быть видна, а панель поиска — не поверх неё.
  const [aside, setAside] = useState(false);
  const spot = found[hit]?.a ?? seg?.a ?? -1;
  useEffect(() => {
    if (spot < 0) return;
    const el = rootRef.current?.querySelector<HTMLElement>(found[hit] ? ".sr-found" : ".sr-voice");
    const sheet = el?.closest<HTMLElement>(".sr-book-sheet");
    if (!el || !sheet) return;
    if (mode !== "scroll") el.scrollIntoView?.({ block: "nearest" });
    setAside(Boolean(found[hit]) && sheet !== rootRef.current?.querySelector(".sr-book-sheet"));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- по смене места и страницы
  }, [spot, safeIdx, mode]);
  const marked = mode !== "scroll" && marks.some((m) => m.a === m.b && m.a >= (starts[safeIdx] ?? 0) && m.a < shownEnd);
  const onWord = (e: MouseEvent<HTMLElement>) => {
    const at = charAtPoint(e.clientX, e.clientY);
    const span = at === null ? null : wordAt(book, at);
    setWord(span ? { ...span, x: e.clientX, y: e.clientY } : null);
    if (span) e.preventDefault();
  };
  const toolKeys = useRef<(e: KeyboardEvent) => void>(() => undefined);
  toolKeys.current = (e) => {
    const typing = e.target instanceof HTMLElement && /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName);
    let act: (() => void) | null = null;
    if ((e.ctrlKey || e.metaKey) && e.code === "KeyF") act = () => setSide((v) => (v === "find" ? null : "find"));
    else if ((e.ctrlKey || e.metaKey) && e.code === "KeyD") act = markHere;
    else if (e.key === "Escape" && (word || side)) act = () => (word ? setWord(null) : setSide(null));
    else if (e.key === " " && !typing && !(e.target instanceof HTMLButtonElement) && loud) {
      act = () => (voice.state === "playing" ? voice.pause() : voice.state === "paused" ? voice.resume() : voice.playFrom(here()));
    }
    if (!act) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    act();
  };
  useEffect(() => {
    const on = (e: KeyboardEvent) => toolKeys.current(e);
    document.addEventListener("keydown", on, true);
    return () => document.removeEventListener("keydown", on, true);
  }, []);

  const goLibrary = () => {
    if (fullscreen) void exitFullscreen();
    onLibrary();
  };

  return (
    <section
      ref={rootRef}
      className={`sr-book-reader theme-${theme}${fullscreen ? " is-fs" : ""}`}
      data-nav-lock="book"
      tabIndex={-1}
    >
      <header className="sr-book-toolbar">
        <button type="button" className="hud-btn" onClick={goLibrary}>
          ← {t("library")}
        </button>
        <button type="button" className="hud-btn amber sr-book-nav" onClick={() => go(-1)} disabled={mode !== "scroll" && !canPrev}>
          ← {t("sr_book_prev")}
        </button>
        <button type="button" className="hud-btn amber sr-book-nav" onClick={() => go(1)} disabled={mode !== "scroll" && !canNext}>
          {t("sr_book_next")} →
        </button>
        <button type="button" className="hud-btn" onClick={() => onFontPt(Math.max(12, fontPt - 1))}>
          A−
        </button>
        <button type="button" className="hud-btn" onClick={() => onFontPt(Math.min(28, fontPt + 1))}>
          A+
        </button>

        <span className="sr-book-sep" aria-hidden />

        {(
          [
            ["page", t("sr_book_page")],
            ["spread", t("sr_book_spread")],
            ["bilingual", t("sr_book_bi")],
            ["scroll", t("sr_book_scroll")],
          ] as const
        ).map(([id, lab]) => (
          <button
            key={id}
            type="button"
            className={`hud-btn ${mode === id ? "amber" : ""}`}
            onClick={() => onMode(id)}
          >
            {lab}
          </button>
        ))}

        <span className="sr-book-sep" aria-hidden />

        {(
          [
            ["paper", t("sr_book_paper")],
            ["night", t("sr_book_night")],
            ["sepia", t("sr_book_sepia")],
          ] as const
        ).map(([id, lab]) => (
          <button
            key={id}
            type="button"
            className={`hud-btn ${theme === id ? "amber" : ""}`}
            onClick={() => onTheme(id)}
          >
            {lab}
          </button>
        ))}

        <select value={look.font} aria-label={bt("letters")} title={bt("letters")} onChange={(e) => setLookTo({ font: e.target.value })}>
          {FONTS.map(([value, name]) => <option key={value} value={value}>{name === "bookish" ? bt(name) : name}</option>)}
        </select>
        <select value={look.margin} aria-label={bt("margins")} title={bt("margins")} onChange={(e) => setLookTo({ margin: e.target.value as Look["margin"] })}>
          {(["narrow", "normal", "wide"] as const).map((m) => <option key={m} value={m}>{bt("margins")}: {bt(m)}</option>)}
        </select>
        <button type="button" className={`hud-btn ${side === "find" ? "amber" : ""}`} title={bt("search_tip")}
          onClick={() => setSide(side === "find" ? null : "find")}>{bt("search")}</button>
        <button type="button" className={`hud-btn ${side === "marks" ? "amber" : ""}`} title={bt("marks")} aria-label={bt("marks")}
          onClick={() => setSide(side === "marks" ? null : "marks")}>★</button>

        <button type="button" className="hud-btn amber" onClick={onHyperdrive}>
          ⚡ RSVP
        </button>
        {/* desktop: сразу после RSVP — ЭКРАН / ✕ (F11 / Esc) */}
        <button
          type="button"
          className={`hud-btn ${fullscreen ? "amber" : "ok"}`}
          title={fullscreen ? t("sr_book_fs_exit_tip") : t("sr_book_fs_tip")}
          onClick={toggleFullscreen}
        >
          {fullscreen ? "✕" : t("sr_book_fs")}
        </button>
        {onBridge ? (
          <button type="button" className="hud-btn sr-book-bridge" title={t("sr_book_bridge_tip")} onClick={onBridge}>
            {t("sr_book_bridge")}
          </button>
        ) : null}
        {onCards ? (
          <button type="button" className="hud-btn amber sr-book-cards" onClick={onCards}>
            → {t("sr_book_cards")}
          </button>
        ) : null}
      </header>

      <div className={`sr-book-stage mode-${mode}${marked ? " marked" : ""}`} data-own-rmb onContextMenu={onWord} onClick={() => word && setWord(null)}
        style={{ "--book-font": look.font || undefined, "--book-pad": MARGINS[look.margin] || undefined } as CSSProperties}>
        <button
          type="button"
          className="sr-book-side-nav prev"
          disabled={mode === "scroll" ? false : !canPrev}
          aria-label={t("sr_book_prev")}
          onClick={() => go(-1)}
        >
          ‹
        </button>
        {mode === "scroll" ? (
          <div className="sr-book-scroll-frame">
            <div className="sr-book-scroll-port" ref={setScrollNode}>
              <article className="sr-book-sheet scroll" style={{ fontSize: `${fontPt + 1}px` }}>
                <h3 className="sr-book-sheet-title">{title}</h3>
                <div className="sr-book-sheet-text sr-book-scroll-body">
                  {scrollParas.map(([para, at]) => (
                    <p key={at} className="sr-book-scroll-para">
                      <PageText text={para} base={at} tints={tints} />
                    </p>
                  ))}
                </div>
              </article>
            </div>
          </div>
        ) : mode === "page" ? (
          <article className="sr-book-sheet single" style={{ fontSize: `${fontPt}px` }}>
            <div className="sr-book-sheet-text"><PageText text={left} base={starts[safeIdx] ?? 0} tints={tints} /></div>
          </article>
        ) : (
          <div className="sr-book-spread">
            <article className="sr-book-sheet" style={{ fontSize: `${fontPt}px` }}>
              {mode === "bilingual" ? <div className="sr-book-col-lab">{t("sr_original")}</div> : null}
              <div className="sr-book-sheet-text"><PageText text={left} base={starts[safeIdx] ?? 0} tints={tints} /></div>
            </article>
            <div className="sr-book-gutter" aria-hidden />
            <article className="sr-book-sheet" style={{ fontSize: `${fontPt}px` }}>
              {mode === "bilingual" ? <div className="sr-book-col-lab">{t("hd_translation")}</div> : null}
              <div className="sr-book-sheet-text">{mode === "spread" && right ? <PageText text={right} base={starts[safeIdx + 1] ?? 0} tints={tints} /> : right}</div>
            </article>
          </div>
        )}
        <button
          type="button"
          className="sr-book-side-nav next"
          disabled={mode === "scroll" ? false : !canNext}
          aria-label={t("sr_book_next")}
          onClick={() => go(1)}
        >
          ›
        </button>
      </div>

      {side === "find" && (
        <FindPanel aside={aside} book={book} found={found} now={hit} query={query} onQuery={setQuery} onClose={() => setSide(null)}
          onGo={(i) => { setHit(i); show(found[i]!.a); }} />
      )}
      {side === "marks" && (
        <MarksPanel book={book} marks={marks} onHere={markHere} onGo={show} onClose={() => setSide(null)}
          onDrop={(ts) => putMarks(marks.filter((m) => m.ts !== ts))}
          onNote={(ts, note) => putMarks(marks.map((m) => (m.ts === ts ? { ...m, note: note.trim() } : m)))} />
      )}
      {word && (
        <WordCard word={book.slice(word.a, word.b)} lang={bookLang} x={word.x} y={word.y} onClose={() => setWord(null)}
          onRead={() => { setLoud(true); voice.playFrom(word.a); }} onQuote={(note) => quote(word.a, note)} />
      )}
      {loud && <BookPlayer voice={voice} at={here()} />}

      <footer className="sr-book-foot">
        <button type="button" className={`hud-btn ${loud ? "ok" : ""}`} aria-pressed={loud} onClick={() => {
          if (loud) voice.stop();
          else voice.playFrom(here());
          setLoud(!loud);
        }}>{bt("loud")}</button>
        <button
          type="button"
          className="hud-btn amber sr-book-nav"
          onClick={() => go(-1)}
          disabled={mode !== "scroll" && !canPrev}
        >
          ← {t("sr_book_prev")}
        </button>
        {onCards ? (
          <button type="button" className="hud-btn amber" onClick={onCards}>
            {t("sr_book_make_cards")}
          </button>
        ) : null}
        <div className="sr-book-progress" aria-hidden>
          <div style={{ width: `${pct}%` }} />
        </div>
        <div className="sr-book-meta muted">
          {pageLabel}
          {" · "}~{etaMinutes(wordsLeft)} {t("sr_book_min")}
        </div>
        <button
          type="button"
          className="hud-btn amber sr-book-nav"
          onClick={() => go(1)}
          disabled={mode !== "scroll" && !canNext}
        >
          {t("sr_book_next")} →
        </button>
      </footer>
    </section>
  );
}
