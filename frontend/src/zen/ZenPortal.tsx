/** Портал — экран в духе Monkeytype (порт desktop stamina/zen.py). Свой код, без логотипа/кода Monkeytype. */
import { createPortal } from "react-dom";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import "./zen.css";
import AccountView from "./AccountView";
import { markStarted, postResult, type PortalStats } from "./portalApi";
import { useMt } from "./mtStore";
import { COUNTS, PortalTest, prepareWords, quoteLen, type SrcWord, type ZenMode, type ZenOpts, type ZenResult } from "./zenEngine";
import { zt } from "./zenI18n";
import { getLang } from "../i18n";
import { keyForChar } from "../typing/layouts";
import { playClick, playError } from "../fx/sounds";
import { useKeepFocus } from "../typing/keepFocus";
import ZenAsk, { type Ask } from "./ZenAsk";
import ZenKeys from "./ZenKeys";
import ZenSettings from "./ZenSettings";
import type { Look } from "./ZenThemes";
import { SERIKA, normalizeColors, paint, skinPalette, themeOf } from "./zenColors";
import { DEFAULTS, loadBook, normalize, programOf, tr, wrongShift, type Book } from "./zenOptions";

type Cfg = { mode: ZenMode; time: number; words: number; custom: number; punctuation: boolean; numbers: boolean; opts: ZenOpts } & Look;
const CFG_KEY = "st_zen_cfg";
const ASKED_KEY = "st_zen_mt_asked";
const DEF: Cfg = { mode: "words", time: 30, words: 25, custom: 50, punctuation: false, numbers: false, opts: DEFAULTS, palette: "serika", colors: {} };

function loadCfg(): Cfg {
  try {
    const raw = JSON.parse(localStorage.getItem(CFG_KEY) || "{}") as Partial<Cfg> & { caret?: string };
    // каретка раньше лежала отдельно от остальных настроек
    return { ...DEF, ...raw, colors: normalizeColors(raw.colors), opts: normalize({ ...(raw.caret ? { caret: raw.caret } : {}), ...raw.opts }) };
  } catch {
    return DEF;
  }
}

type Props = {
  text: string;
  index: number;
  /** Язык текста: раскладка клавиатуры под строкой. */
  lang?: string;
  /** Верно набранное продвигает мостик: новая позиция в символах text. */
  onAdvance: (newIndex: number) => void;
  onExit: () => void;
};

function buildTest(cfg: Cfg, text: string, index: number): { test: PortalTest; src: SrcWord[] } {
  const n =
    cfg.mode === "words" ? cfg.words
      : cfg.mode === "custom" ? cfg.custom
        : cfg.mode === "quote" ? quoteLen(text, index)
          : cfg.mode === "time" ? Math.max(100, cfg.time * 4) : 1000;
  let src = prepareWords(text, index, { punctuation: cfg.punctuation, numbers: cfg.numbers, limit: n });
  if (!src.length) src = prepareWords(text, 0, { punctuation: cfg.punctuation, numbers: cfg.numbers, limit: n });
  const limit = cfg.mode === "time" ? cfg.time : cfg.mode === "zen" ? 0 : src.length;
  return { test: new PortalTest(src.map((s) => s.word), cfg.mode, limit, cfg.opts), src };
}

/** Буква из другого алфавита: включена не та раскладка. */
export function otherAlphabet(got: string, want: string): boolean {
  const cyr = (s: string) => /\p{Script=Cyrillic}/u.test(s), lat = (s: string) => /\p{Script=Latin}/u.test(s);
  return (cyr(got) && lat(want)) || (lat(got) && cyr(want));
}

/** Какой знак сейчас нужен; слово набрано — пробел. */
function nextChar(t: PortalTest): string {
  return t.words[t.wi]?.[t.inputs[t.wi]?.length ?? 0] ?? " ";
}

/** Скорость каретки темпа: средняя, на 5 быстрее, прошлый тест или рекорд. */
export function paceFor(kind: ZenOpts["pace"], s: PortalStats | null, mode: string, mode2: number): number {
  if (kind === "off" || !s) return 0;
  const recent = s.ours.recent ?? [];
  if (kind === "last") return Math.round(recent[recent.length - 1] ?? 0);
  if (kind === "best") {
    const all = (s.ours.pbs ?? []).filter((p) => p.wpm);
    const same = all.filter((p) => p.mode === mode && String(p.mode2) === String(mode2));
    return Math.round(Math.max(0, ...(same.length ? same : all).map((p) => p.wpm!)));
  }
  return s.average_pace ? s.average_pace + (kind === "plus" ? 5 : 0) : 0;
}

function Chart({ r }: { r: ZenResult }) {
  const s = r.samples.length ? r.samples : [{ wpm: r.wpm, raw: r.raw, err: 0 }];
  const W = 900, H = 180, P = 30;
  const max = Math.max(10, ...s.map((x) => Math.max(x.wpm, x.raw))) * 1.1;
  const x = (i: number) => P + (s.length < 2 ? 0 : (i / (s.length - 1)) * (W - 2 * P));
  const y = (v: number) => H - P - (v / max) * (H - 2 * P);
  const line = (k: "wpm" | "raw") => s.map((p, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(p[k]).toFixed(1)}`).join(" ");
  return (
    <svg className="zen-chart" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" aria-label="wpm chart">
      {[0, 0.25, 0.5, 0.75, 1].map((k) => (
        <g key={k}><line x1={P} x2={W - P} y1={y(max * k)} y2={y(max * k)} className="grid" />
          <text x={4} y={y(max * k) + 4}>{Math.round(max * k)}</text></g>
      ))}
      <path d={line("raw")} className="raw" />
      <path d={line("wpm")} className="wpm" />
      {s.map((p, i) => (p.err ? <text key={i} x={x(i) - 4} y={y(p.raw) - 6} className="err">×</text> : null))}
    </svg>
  );
}

export default function ZenPortal({ text, index, lang = "en", onAdvance, onExit }: Props) {
  const [cfg, setCfg] = useState<Cfg>(loadCfg);
  const idxRef = useRef(index);
  idxRef.current = index;
  const [{ test, src }, setRun] = useState(() => buildTest(cfg, text, index));
  const [, bump] = useState(0);
  const [result, setResult] = useState<ZenResult | null>(null);
  const stats = useMt((m) => m.stats);
  const [account, setAccount] = useState(false);
  const [settings, setSettings] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const [ask, setAsk] = useState<Ask | null>(null);
  useKeepFocus(inputRef, !ask && !settings && !account);
  const [nickAsked, setNickAsked] = useState(() => !!localStorage.getItem(ASKED_KEY));
  const [book, setBook] = useState<Book | null>(null);
  const shift = useRef("");
  const [layoutOff, setLayoutOff] = useState(false);
  const [flash, setFlash] = useState<{ key: string | null; n: number }>({ key: null, n: 0 });
  const [paceBox, setPaceBox] = useState<{ x: number; y: number; h: number } | null>(null);
  const opts = test.opts as ZenOpts;
  const [tabArmed, setTabArmed] = useState(false);
  const lastEsc = useRef(0);
  const advancedFor = useRef<PortalTest | null>(null);
  const wordsRef = useRef<HTMLDivElement>(null);
  const [scroll, setScroll] = useState(0);
  const [caretBox, setCaretBoxRaw] = useState<{ x: number; y: number; w: number; h: number } | null>(null);
  const setCaretBox = useCallback((b: { x: number; y: number; w: number; h: number }) => {
    setCaretBoxRaw((o) => (o && o.x === b.x && o.y === b.y && o.w === b.w && o.h === b.h ? o : b));
  }, []);

  useEffect(() => { void loadBook().then(setBook); }, []);

  useEffect(() => localStorage.setItem(CFG_KEY, JSON.stringify(cfg)), [cfg]);

  /* Тихая read-only синхронизация с Monkeytype при входе (общий троттлинг 5 мин). */
  useEffect(() => {
    void (async () => {
      const m = useMt.getState();
      if (!m.stats) await m.load();
      await useMt.getState().sync();
    })();
  }, []);

  /** Вернуть верно набранное на мостик (один раз за тест). */
  const advance = useCallback((t: PortalTest) => {
    if (advancedFor.current === t) return;
    advancedFor.current = t;
    const k = t.lastCorrectWord();
    if (k >= 0 && src[k] && src[k]!.end > idxRef.current) {
      idxRef.current = src[k]!.end;
      onAdvance(src[k]!.end);
    }
  }, [onAdvance, src]);

  const restart = useCallback((c: Cfg = cfg) => {
    if (test.started && !test.finished) advance(test);
    setResult(null);
    setLayoutOff(false);
    setScroll(0);
    // позиция мостика могла сдвинуться — строим от неё
    setRun(buildTest(c, text, idxRef.current));
  }, [cfg, test, text, advance]);

  const exit = useCallback(() => {
    if (test.started && !test.finished) advance(test);
    if (stats) localStorage.setItem(ASKED_KEY, "1"); // подсказку про ник показываем один раз, как на десктопе
    onExit();
  }, [test, advance, onExit, stats]);

  const finishTest = useCallback(() => {
    const r = test.result();
    setResult(r);
    if (test.failed) return; // прерван настройкой: ни рекордов, ни движения мостика
    advance(test);
    if (test.opts.save === false) return;
    void postResult(r).then(async (s) => {
      useMt.getState().put(s);
      await useMt.getState().sync();
    });
  }, [test, advance]);

  /* Таймер/посекундные отсчёты */
  useEffect(() => {
    if (result) return;
    const id = window.setInterval(() => {
      if (!test.started || test.finished) return;
      test.tick();
      if (test.finished) finishTest();
      bump((x) => x + 1);
    }, 100);
    return () => clearInterval(id);
  }, [test, result, finishTest]);

  /** Настройки действуют с нового теста. */
  const closeSettings = useCallback(() => { setSettings(false); restart(); }, [restart]);

  const setC = (p: Partial<Cfg>) => {
    const c = { ...cfg, ...p };
    setCfg(c);
    restart(c);
  };

  useEffect(() => {
    const onUp = (e: KeyboardEvent) => { if (e.key === "Shift") shift.current = ""; };
    const onKey = (e: KeyboardEvent) => {
      if (ask) { // печать идёт в поле вопроса
        if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); setAsk(null); }
        return;
      }
      if (e.key === "Shift") { shift.current = e.code; return; }
      if (e.ctrlKey && e.code === "Comma") {
        e.preventDefault(); e.stopPropagation();
        if (settings) closeSettings(); else { setAccount(false); setSettings(true); }
        return;
      }
      if (settings) {
        if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); closeSettings(); }
        return;
      }
      if (account) {
        if (e.key === "Escape") { e.preventDefault(); setAccount(false); }
        return;
      }
      if ((e.ctrlKey || e.metaKey) && (e.key === "m" || e.key === "M" || e.code === "KeyM")) {
        e.preventDefault(); e.stopPropagation(); exit(); return;
      }
      if (e.key === "Escape") {
        e.preventDefault(); e.stopPropagation();
        const t = performance.now();
        if (t - lastEsc.current < 600) { exit(); return; }
        lastEsc.current = t;
        restart();
        return;
      }
      // На итогах Tab и Enter сразу начинают следующий тест, как на десктопе.
      if (result && (e.key === "Tab" || e.key === "Enter")) { e.preventDefault(); e.stopPropagation(); setTabArmed(false); restart(); return; }
      if (e.key === "Tab") { e.preventDefault(); e.stopPropagation(); setTabArmed(true); return; }
      if (e.key === "Enter" && tabArmed) { e.preventDefault(); setTabArmed(false); restart(); return; }
      setTabArmed(false);
      if (result) {
        if (e.ctrlKey || e.metaKey) { e.preventDefault(); e.stopPropagation(); }
        return;
      }
      if (e.key === "Backspace") {
        e.preventDefault(); e.stopPropagation();
        test.backspace(e.ctrlKey || e.altKey); bump((x) => x + 1); return;
      }
      if (e.ctrlKey || e.metaKey) { e.preventDefault(); e.stopPropagation(); return; } // Ctrl+G, Ctrl+J… открывали бы поиск и окна браузера
      if (e.altKey || e.key.length !== 1) return;
      e.preventDefault(); e.stopPropagation();
      const wasStarted = test.started;
      const want = nextChar(test);
      test.typeChar(e.key, undefined, !(opts.opp_shift && e.shiftKey && wrongShift(e.code, shift.current)));
      setLayoutOff(!test.lastOk && otherAlphabet(e.key, want));
      if (!test.lastOk) {
        if (opts.sound !== "off") playError();
        if (opts.keymap !== "off") setFlash((f) => ({ key: keyForChar(want, lang), n: f.n + 1 }));
      } else if (opts.sound === "all") playClick();
      if (!wasStarted && test.started) markStarted();
      if (test.finished) finishTest();
      bump((x) => x + 1);
    };
    window.addEventListener("keydown", onKey, true);
    window.addEventListener("keyup", onUp, true);
    return () => {
      window.removeEventListener("keydown", onKey, true);
      window.removeEventListener("keyup", onUp, true);
    };
  }, [ask, account, settings, closeSettings, exit, restart, tabArmed, result, test, finishTest, opts, lang]);

  /* Каретка и прокрутка: 3 видимые строки, активная — на второй. Считаем по букве, а не по слову:
     слово без пробелов (ссылка) может само занять несколько строк. */
  useLayoutEffect(() => {
    const box = wordsRef.current;
    if (!box || result) return;
    const w = box.querySelector<HTMLElement>(".zen-word.active");
    if (!w) return;
    const inp = test.inputs[test.wi] || "";
    const letters = w.querySelectorAll<HTMLElement>(".zen-l");
    const at = letters[inp.length];
    const last = letters[letters.length - 1];
    const el = at ?? last ?? w;
    // строка — это высота слова из одной строки; у переносимого слова её задаёт line-height
    const lineH = parseFloat(getComputedStyle(box).lineHeight) + 6;
    const y = el.offsetTop;
    const row = Math.max(0, y - (el === w ? 0 : (letters[0]?.offsetTop ?? w.offsetTop) - w.offsetTop));
    if (row - scroll > lineH * 1.5 || row < scroll - 1) setScroll(Math.max(0, row - lineH));
    if (at) setCaretBox({ x: at.offsetLeft, y, w: at.offsetWidth, h: at.offsetHeight });
    else setCaretBox({ x: last ? last.offsetLeft + last.offsetWidth : w.offsetLeft, y, w: last?.offsetWidth || 12, h: last?.offsetHeight || 24 });
  });

  const counts = cfg.mode === "time" ? COUNTS.time : cfg.mode === "words" ? COUNTS.words : null;
  const typing = test.started && !test.finished;
  const pace = stats?.average_pace;
  const paceWpm = useMemo(() => paceFor(opts.pace, stats, cfg.mode, test.limit), [opts.pace, stats, cfg.mode, test]);

  /* Каретка темпа: там, где вы были бы при ровной скорости. */
  useLayoutEffect(() => {
    const at = test.finished ? null : test.paceAt(paceWpm);
    const letters = at ? wordsRef.current?.querySelectorAll<HTMLElement>(".zen-word")[at[0]]?.querySelectorAll<HTMLElement>(".zen-l") : null;
    const el = at && letters ? letters[at[1]] ?? letters[letters.length - 1] : null;
    const b = el && at ? { x: el.offsetLeft + (letters![at[1]] ? 0 : el.offsetWidth), y: el.offsetTop, h: el.offsetHeight } : null;
    setPaceBox((o) => (o?.x === b?.x && o?.y === b?.y ? o : b));
  });

  const wordsView = useMemo(() => test.words.map((w, i) => {
    const inp = test.inputs[i] ?? "";
    const typed = i < test.wi;
    const err = typed && inp !== w && !opts.blind;
    const letters = [];
    for (let j = 0; j < Math.max(w.length, inp.length); j++) {
      let cls = "zen-l";
      const bad = j < inp.length && inp[j] !== w[j];
      if (j < inp.length) cls += !bad || opts.blind ? " ok" : j >= w.length ? " extra" : " bad";
      letters.push(<span key={j} className={cls}>{j < w.length && !(bad && opts.typos === "typed" && !opts.blind) ? w[j] : inp[j]}</span>);
    }
    return <div key={i} className={`zen-word${i === test.wi ? " active" : ""}${err ? " error" : ""}`}>{letters}</div>;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }), [test, test.wi, test.inputs[test.wi], test.inputs.length]);

  const askCustom = () => setAsk({ text: zt("custom_prompt"), value: String(cfg.mode === "time" ? cfg.time : cfg.words), onOk: (s) => {
    const v = Number(s);
    if (!Number.isFinite(v) || v < 5 || v > 1000) return;
    const n = Math.round(v);
    if (cfg.mode === "time") setC({ time: n });
    else setC({ mode: cfg.mode === "words" ? "words" : "custom", words: n, custom: n });
  } });
  const askNick = () => setAsk({ text: zt("mt_prompt"), value: stats?.mt_username || "", onOk: (v) => {
    localStorage.setItem(ASKED_KEY, "1");
    setNickAsked(true);
    if (v !== (stats?.mt_username || "")) void useMt.getState().setUser(v);
  } });

  const T = (s: string) => tr(book, s, getLang());
  const pal = useMemo(() => paint(cfg.palette === "skin" ? skinPalette() : SERIKA, cfg.colors), [cfg.palette, cfg.colors]);
  const vars = Object.fromEntries(Object.entries(pal).map(([k, v]) => [`--${k}`, v])) as CSSProperties;
  const own = Object.keys(cfg.colors).length > 0;
  const lookName = own ? tr(book, (book && themeOf(book.colors, cfg.colors)) || "свои цвета", getLang())
    : cfg.palette === "skin" ? tr(book, "скин", getLang()) : "serika dark";
  const program = book ? programOf(book, cfg.opts) : "usual";

  return createPortal(
    <div id="zen-root" className={`zen-root${typing ? " typing" : ""}`} role="application" aria-label="portal" style={vars}>
      <input ref={inputRef} className="ghost-input" aria-label="portal input" aria-controls="zen-root" autoComplete="off" autoCorrect="off" spellCheck={false} />
      <div className="zen-inner">
        <header className="zen-top">
          <div className="zen-logo" title="Star Typing">
            <svg viewBox="0 0 24 24" aria-hidden><path d="M12 2l2.6 6.3 6.8.6-5.2 4.5 1.6 6.6L12 16.6 6.2 20l1.6-6.6L2.6 8.9l6.8-.6z" /></svg>
            <div><small>star</small><span>star typing</span></div>
          </div>
          <nav className="zen-icons">
            <button type="button" title="test" onClick={() => { setAccount(false); setSettings(false); restart(); }}>⌨</button>
            <button type="button" title={zt("account")} onClick={() => { setSettings(false); setAccount(true); }}>♛</button>
            <button type="button" title="info" onClick={() => setAsk({ text: zt("help") })}>ⓘ</button>
            <button type="button" data-zen-settings title={T("Настройки тренировки")} onClick={() => { setAccount(false); if (settings) closeSettings(); else setSettings(true); }}>⚙</button>
          </nav>
          <span className="zen-spacer" />
          <button type="button" className="zen-back" onClick={exit}>{zt("back")}</button>
          {stats && !stats.mt_username && !nickAsked ? (
            <button type="button" className="zen-nick" data-zen-nick onClick={askNick}>{zt("nick_hint")}</button>
          ) : null}
          <button type="button" className="zen-user" onClick={() => { setSettings(false); setAccount(true); }}>
            <svg viewBox="0 0 24 24" aria-hidden><circle cx="12" cy="8" r="4" /><path d="M4 21c0-4.4 3.6-7 8-7s8 2.6 8 7z" /></svg>
            {stats?.mt_username || stats?.ours.name || "pilot"}
          </button>
        </header>

        {settings && book ? (
          <ZenSettings book={book} opts={cfg.opts} onChange={(o) => setCfg({ ...cfg, opts: o })}
            look={{ palette: cfg.palette, colors: cfg.colors }} now={pal} onLook={(l) => setCfg({ ...cfg, ...l })} onClose={closeSettings} />
        ) : account ? (
          <AccountView onClose={() => setAccount(false)} onAskNick={askNick} />
        ) : result ? (
          <main className="zen-result">
            <div className="zen-res-top">
              <div className="zen-res-big">
                <div><div className="zen-sub">wpm</div><div className="zen-huge">{Math.round(result.wpm)}</div></div>
                <div><div className="zen-sub">acc</div><div className="zen-huge">{Math.round(result.acc)}%</div></div>
              </div>
              <Chart r={result} />
            </div>
            <div className="zen-res-row">
              <div><div className="zen-sub">test type</div><div className="zen-mid">{result.mode} {result.mode2 || ""}<br /><small>english</small></div></div>
              <div><div className="zen-sub">raw</div><div className="zen-mid">{Math.round(result.raw)}</div></div>
              <div><div className="zen-sub">characters</div><div className="zen-mid">{result.chars.correct}/{result.chars.incorrect}/{result.chars.extra}/{result.chars.missed}</div></div>
              <div><div className="zen-sub">consistency</div><div className="zen-mid">{Math.round(result.consistency)}%</div></div>
              <div><div className="zen-sub">time</div><div className="zen-mid">{Math.round(result.time)}s</div></div>
            </div>
            {test.failed && book ? (
              <p className="zen-note" data-zen-failed={test.failed}>{T(book.fails[test.failed])}. {T("Результат не записан. Те же слова — ещё раз.")}</p>
            ) : opts.hard && test.errWords.length ? (
              <p className="zen-note">{T("трудные слова")}: {test.wrongWords().slice(0, 24).join("  ")}</p>
            ) : null}
            <div className="zen-res-actions"><button type="button" onClick={() => restart()} title="next test">❯</button><button type="button" onClick={() => restart()} title="restart">↻</button></div>
          </main>
        ) : (
          <main className="zen-test">
            <div className="zen-config">
              <button type="button" className={cfg.punctuation ? "on" : ""} onClick={() => setC({ punctuation: !cfg.punctuation })}>@ punctuation</button>
              <button type="button" className={cfg.numbers ? "on" : ""} onClick={() => setC({ numbers: !cfg.numbers })}># numbers</button>
              <i className="zen-sep" />
              {(["time", "words", "quote", "zen", "custom"] as ZenMode[]).map((m) => (
                <button key={m} type="button" className={cfg.mode === m ? "on" : ""} onClick={() => setC({ mode: m })}>
                  {{ time: "⏱", words: "A", quote: "❝", zen: "△", custom: "⚒" }[m]} {m}
                </button>
              ))}
              {counts || cfg.mode === "custom" ? <i className="zen-sep" /> : null}
              {counts?.map((n) => (
                <button key={n} type="button" className={(cfg.mode === "time" ? cfg.time : cfg.words) === n ? "on" : ""}
                  onClick={() => setC(cfg.mode === "time" ? { time: n } : { words: n })}>{n}</button>
              ))}
              {counts || cfg.mode === "custom" ? (
                <button type="button" className={counts && !counts.includes(cfg.mode === "time" ? cfg.time : cfg.words) || cfg.mode === "custom" ? "on" : ""} onClick={askCustom} data-zen-custom title="custom">⚒</button>
              ) : null}
            </div>
            <div className="zen-lang">⌘ english{pace ? ` · ${pace} wpm average pace` : " · average pace"}
              {book && program !== "usual" ? <button type="button" onClick={() => setSettings(true)}>⚙ {T(book.programs.find((x) => x[0] === program)?.[1] ?? "своя")}</button> : null}
            </div>
            <div className="zen-counter">{test.started ? test.progressLabel() : "\u00a0"}
              {test.started && (opts.live === "wpm" || opts.live === "both") ? <span>{Math.round(test.wpm())} wpm</span> : null}
              {test.started && (opts.live === "acc" || opts.live === "both") ? <span>{Math.round(test.acc())}%</span> : null}
              {layoutOff ? <span className="zen-warn">{zt("layout_off")}</span> : null}
              {test.note ? <span className="zen-warn">{T(test.note === "shift" ? "⇧ другой рукой" : "исправьте слово")}</span> : null}
            </div>
            <div className="zen-words-wrap">
              <div className="zen-words" ref={wordsRef} style={{ transform: `translateY(${-scroll}px)` }}>
                {wordsView}
                {caretBox ? <div className={`zen-caret ${opts.caret}${test.started ? "" : " blink"}`}
                  style={{ left: caretBox.x, top: caretBox.y, width: opts.caret === "line" ? 2 : caretBox.w, height: caretBox.h }} /> : null}
                {paceBox ? <div className="zen-caret pace" style={{ left: paceBox.x, top: paceBox.y, width: 2, height: paceBox.h }} /> : null}
              </div>
            </div>
            {opts.keymap !== "off" ? (
              <ZenKeys lang={lang} next={opts.keymap === "next" && !test.finished ? keyForChar(nextChar(test), lang) : null} flash={flash} />
            ) : null}
            <div className="zen-restart"><button type="button" onClick={() => restart()} title="restart">↻</button></div>
          </main>
        )}

        <footer className="zen-foot">
          <div className="zen-hints">
            <span><kbd>tab</kbd> + <kbd>enter</kbd> - {zt("restart_hint")}</span>
            <span><kbd>esc</kbd> <kbd>esc</kbd> / <kbd>ctrl</kbd> + <kbd>m</kbd> - {zt("back_hint")}</span>
          </div>
          <div className="zen-links">
            <span>✉ contact</span><span>♥ support</span><span>⌥ github</span>
            <span className="zen-spacer" />
            <button type="button" data-testid="zen-look" onClick={() => setSettings(true)}>◐ {lookName}</button><span>⌥ v0.2</span>
          </div>
        </footer>
      </div>
      {ask ? <ZenAsk ask={ask} onClose={() => setAsk(null)} /> : null}
    </div>,
    document.body,
  );
}
