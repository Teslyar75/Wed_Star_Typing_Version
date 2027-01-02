import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { isTextEditTarget } from "../shell/keyboardNav";
import { useKeepFocus } from "../typing/keepFocus";
import { DONE, ERROR, TypingEngine } from "../typing/engine";
import SideToggle, { useSide } from "../shell/SideToggle";
import { FINGER_COLORS, HOME_BUMPS, keyForChar, MOD_FINGER, ROWS } from "../typing/layouts";
import { t, tf, onLangChange, getLang } from "../i18n";
import { missionTitle, voiceLookup } from "../theme/voice";
import {
  clearTypingSession,
  loadCargoBoard,
  loadTypingSession,
  saveCargoBoard,
  type CargoBoard,
} from "../cargo/processText";
import { noteBook } from "../achievements/api";
import { useReadingPos } from "../reading/positionStore";
import { playClick, playError, playFinish } from "../fx/sounds";
import { useRadio } from "../radio/radioStore";
import { getTrStore, uplinkDst } from "../speedread/trCache";
import Heatmap, { type KeyRate } from "./Heatmap";
import { wordAt, wordCursor } from "./uplink";
import { buildUplinkSegments, uplinkSegIndexAt, uplinkSourceAt, type UplinkSeg } from "./uplinkSegments";
import AccRing, { accColor } from "./AccRing";
import StatLine from "./StatLine";
import { useKit } from "../theme/kit";
import SpeedGauge from "./SpeedGauge";
import RhythmBar from "./RhythmBar";
import DebriefModal, { type DebriefData } from "./DebriefModal";
import { useCabin } from "../settings/cabinStore";
import { useZen } from "../zen/zenStore";
import { setModalStack } from "../shell/routeStore";
import ZenPortal from "../zen/ZenPortal";
import { zt } from "../zen/zenI18n";
import { enterPortalScreen, leavePortalScreen } from "../zen/portalScreen";

type MissionBrief = {
  id: string;
  lang: string;
  num: number;
  title: string;
  sector: string;
  new: string;
  goal: number;
  best_stars?: number;
};

function WordSight({ word, cursor }: { word: string; cursor: number }) {
  if (!word) return <span className="sight-word-empty">—</span>;
  return (
    <span className="sight-word" aria-label={word}>
      {word.split("").map((ch, i) => {
        let cls = "sight-ch";
        if (cursor >= 0 && i === cursor) cls += " on";
        else if (cursor >= 0 && i < cursor) cls += " done";
        return (
          <span key={`${i}-${ch}`} className={cls}>
            {ch}
          </span>
        );
      })}
      <span className="sight-ellipsis"> …</span>
    </span>
  );
}

/** Окно вокруг курсора — DOM не держит весь текст (критерий 100k). */
const WINDOW = 140;
const DEFAULT_DRAFT = "the quick brown fox jumps over the lazy dog";

/** Порт cockpit._bootstrap → resume_cargo: сразу поднять незаконченный груз. */
function bootCargo(): CargoBoard | null {
  try {
    return loadTypingSession();
  } catch {
    return null;
  }
}

export default function BridgeScreen() {
  const setSentence = useReadingPos((s) => s.setSentence);
  const [boot] = useState(bootCargo);
  const [textId, setTextId] = useState<number | null>(() => boot?.textId ?? null);
  const [draft, setDraft] = useState(() => boot?.text || DEFAULT_DRAFT);
  const [cargoOriginal, setCargoOriginal] = useState(() => (boot?.original || "").trim());
  const [lang, setLang] = useState("en");
  const [engine, setEngine] = useState(() => {
    if (boot?.text) {
      const idx = Math.max(0, Math.min(boot.index || 0, boot.text.length - 1));
      return new TypingEngine(boot.text, {
        index: idx,
        typed: boot.typed ?? idx,
        errors: boot.errors ?? 0,
        elapsed: boot.elapsed ?? 0,
      });
    }
    return new TypingEngine(DEFAULT_DRAFT);
  });
  const [tick, setTick] = useState(0);
  const [flash, setFlash] = useState(false);
  const [keyErr, setKeyErr] = useState(false);
  const [wrongKey, setWrongKey] = useState("");
  const [pauseSub, setPauseSub] = useState("");
  const [status, setStatus] = useState(() => t("ready"));
  const [segStarts, setSegStarts] = useState<number[]>([]);
  const [uplinkSegs, setUplinkSegs] = useState<UplinkSeg[]>(() =>
    boot?.text ? buildUplinkSegments(boot.text, boot.original || null) : [],
  );
  const [activeDrill, setActiveDrill] = useState<string | null>(null);
  /** Предложения из карточек: место не пишем, книга ждёт на борту. */
  const [cards, setCards] = useState(false);
  const cardsRef = useRef(cards);
  cardsRef.current = cards;
  const [activeMission, setActiveMission] = useState<MissionBrief | null>(null);
  const [keyRates, setKeyRates] = useState<KeyRate[]>([]);
  const [showHeat, setShowHeat] = useState(false);
  const [debrief, setDebrief] = useState<DebriefData | null>(null);
  const [, bumpLang] = useState(0);
  const [zen, setZen] = useState(false);

  useEffect(() => {
    if (debrief) setModalStack([{ slug: "debrief", label: t("debrief_title") }]);
    else setModalStack([]);
  }, [debrief]);

  useEffect(() => {
    if (!debrief) return;
    const onGo = (e: Event) => {
      const slugs = ((e as CustomEvent<{ slugs: string[] }>).detail?.slugs || []) as string[];
      if (!slugs.includes("debrief")) setDebrief(null);
    };
    window.addEventListener("st-crumb-go", onGo);
    return () => window.removeEventListener("st-crumb-go", onGo);
  }, [debrief]);
  const inputRef = useRef<HTMLInputElement>(null);
  const activeDrillRef = useRef<string | null>(null);
  const activeMissionRef = useRef<MissionBrief | null>(null);
  const draftRef = useRef(draft);
  const engineRef = useRef(engine);
  const cargoOriginalRef = useRef(cargoOriginal);
  const textIdRef = useRef(textId);
  engineRef.current = engine;
  cargoOriginalRef.current = cargoOriginal;
  textIdRef.current = textId;
  const langRef = useRef(lang);
  langRef.current = lang;
  const zenOn = useZen((s) => s.on);
  const flashTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const keyErrTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const duckOnType = useRadio((s) => s.duckOnType);
  const setDuck = useRadio((s) => s.setDuck);
  const duckTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const layout = useKit("bridge");
  const [side, toggleSide] = useSide("bridge");
  const showKeyboard = useCabin((s) => s.keyboard);
  const showZones = useCabin((s) => s.zones);
  const showTranslator = useCabin((s) => s.translator);
  const uplinkTarget = useCabin((s) => s.uplinkTarget);
  const uiLang = getLang();
  const sightOn = useCabin((s) => s.sight);
  const now = () => performance.now() / 1000;

  useEffect(() => {
    useZen.getState().setBridge({
      getText: () => engineRef.current.text,
      getIndex: () => engineRef.current.index,
      getLang: () => langRef.current,
      advanceTo: (index, extra) => {
        const ok = engineRef.current.advanceTo(index, extra, performance.now() / 1000);
        if (ok) setTick((x) => x + 1);
        return ok;
      },
    });
    return () => useZen.getState().setBridge(null);
  }, []);

  /** Прицел + целевая клавиша: при промахе вспышка красным; в покое цель — оранжевый. */
  const showErrorFlash = useCallback(() => {
    setFlash(true);
    setKeyErr(true);
    if (flashTimer.current) clearTimeout(flashTimer.current);
    if (keyErrTimer.current) clearTimeout(keyErrTimer.current);
    flashTimer.current = setTimeout(() => setFlash(false), 280);
    keyErrTimer.current = setTimeout(() => setKeyErr(false), 380);
  }, []);

  const enterPause = useCallback(
    (sub = "") => {
      if (engine.finished || engine.paused) return;
      engine.pause(now());
      setPauseSub(sub);
      setStatus(t("pause"));
      setTick((x) => x + 1);
    },
    [engine],
  );

  const leavePause = useCallback(() => {
    if (!engine.paused) return;
    engine.resume();
    setPauseSub("");
    setStatus(t("flying"));
    setTick((x) => x + 1);
  }, [engine]);

  const reloadEngine = useCallback((text: string) => {
    setEngine(new TypingEngine(text));
    setStatus(t("ready"));
    setTick((x) => x + 1);
  }, []);

  const refreshHeatmap = useCallback(async () => {
    const r = await fetch("/api/missions/key-errors", { credentials: "include" });
    if (!r.ok) {
      setKeyRates([]);
      return;
    }
    setKeyRates(await r.json());
  }, []);

  useEffect(() => {
    inputRef.current?.focus();
  }, [engine]);
  useKeepFocus(inputRef, !zen && !debrief);

  /**
   * Esc/Пробел для паузы должны работать даже если фокус ушёл на кнопку HUD
   * (клик «ПАУЗА» → blur input → Esc больше не доходит до ghost-input).
   * Capture на window, чтобы сработало в Chrome до активации кнопки.
   */
  useEffect(() => {
    const onWinKey = (e: KeyboardEvent) => {
      if (debrief || zen) return;
      const target = e.target as HTMLElement | null;
      const inGhost = target?.classList?.contains("ghost-input");
      /* Поле ввода или окно поверх мостика («Вход в кабину»): клавиши его, а не паузы.
         Иначе пробел в «George Orwell» снимал паузу и уводил курсор из поля. */
      if (!inGhost && (isTextEditTarget(target) || document.querySelector('[role="dialog"][aria-modal="true"]'))) return;
      /* Esc / Del: toggle паузы; если событие уже на ghost-input — там свой onKey */
      if (e.key === "Escape" || e.key === "Delete") {
        if (inGhost) return;
        if (engine.finished) return;
        e.preventDefault();
        e.stopPropagation();
        if (engine.paused) {
          leavePause();
          inputRef.current?.focus();
        } else {
          enterPause();
          inputRef.current?.focus();
        }
        return;
      }
      if (!engine.paused) return;
      if (e.key !== " " && e.key !== "Enter") return;
      if (inGhost) return;
      /* Пробел на <button> иначе «нажмёт» кнопку повторно */
      e.preventDefault();
      e.stopPropagation();
      leavePause();
      inputRef.current?.focus();
    };
    window.addEventListener("keydown", onWinKey, true);
    return () => window.removeEventListener("keydown", onWinKey, true);
  }, [engine, engine.paused, engine.finished, enterPause, leavePause, debrief, zen]);

  /* Живые приборы: время и стрелка скорости обновляются между нажатиями */
  useEffect(() => {
    if (engine.paused || engine.finished) return;
    const id = window.setInterval(() => setTick((x) => x + 1), 120);
    return () => clearInterval(id);
  }, [engine, engine.paused, engine.finished]);

  useEffect(() => {
    return () => {
      if (flashTimer.current) clearTimeout(flashTimer.current);
      if (keyErrTimer.current) clearTimeout(keyErrTimer.current);
      if (duckTimer.current) clearTimeout(duckTimer.current);
    };
  }, []);

  useEffect(() => onLangChange(() => bumpLang((x) => x + 1)), []);

  useEffect(() => {
    void refreshHeatmap();
  }, [refreshHeatmap]);

  useEffect(() => {
    activeDrillRef.current = activeDrill;
  }, [activeDrill]);

  useEffect(() => {
    activeMissionRef.current = activeMission;
  }, [activeMission]);

  useEffect(() => {
    draftRef.current = draft;
  }, [draft]);

  /* Старт с вкладок «Миссии» / «Свой текст» / библиотека → ⌨ ПЕЧАТАТЬ */
  useEffect(() => {
    const raw = sessionStorage.getItem("st_pending_drill");
    if (!raw) return;
    sessionStorage.removeItem("st_pending_drill");
    try {
      const j = JSON.parse(raw) as MissionBrief & {
        id: string;
        text: string;
        lang?: string;
        index?: number;
        original?: string;
        text_id?: number;
        title?: string;
        cards?: boolean;
      };
      if (j.lang) setLang(j.lang);
      const isCargo = j.id === "cargo";
      const isCards = isCargo && Boolean(j.cards);
      setActiveDrill(isCargo ? null : j.id);
      setCards(isCards);
      if (isCargo) {
        setActiveMission(null);
      } else {
        setActiveMission({
          id: j.id,
          lang: j.lang || "en",
          num: j.num ?? 0,
          title: j.title || j.id,
          sector: j.sector || "",
          new: j.new || "",
          goal: j.goal ?? 0,
          best_stars: j.best_stars ?? 0,
        });
      }
      setDraft(j.text);
      setSegStarts([]);
      const orig = (j.original || j.text || "").trim();
      setCargoOriginal(isCargo ? orig : "");
      setUplinkSegs(isCargo ? buildUplinkSegments(j.text, orig || null) : []);
      setTextId(isCargo && j.text_id != null ? j.text_id : null);
      const idx = j.index && j.index > 0 && j.index < j.text.length ? j.index : 0;
      if (isCargo && !isCards) {
        saveCargoBoard({
          text: j.text,
          original: orig || j.text,
          index: idx,
          textId: j.text_id ?? null,
          title: j.title,
        });
      }
      setEngine(new TypingEngine(j.text, { index: idx, typed: idx }));
      setStatus(t("ready"));
      setTick((x) => x + 1);
    } catch {
      /* ignore */
    }
  }, [reloadEngine]);

  /* Сегменты UPLINK при смене текста (груз с полки / свой текст) */
  useEffect(() => {
    if (activeDrill) {
      setUplinkSegs([]);
      return;
    }
    const board = loadCargoBoard();
    const orig = cargoOriginal || board?.original || "";
    if (engine.text) setUplinkSegs(buildUplinkSegments(engine.text, orig || null));
  }, [activeDrill, engine.text, cargoOriginal]);

  const sentenceAt = (charIndex: number) => {
    if (!segStarts.length) return 0;
    let lo = 0;
    let hi = segStarts.length - 1;
    while (lo < hi) {
      const mid = Math.ceil((lo + hi) / 2);
      if (segStarts[mid]! <= charIndex) lo = mid;
      else hi = mid - 1;
    }
    return lo;
  };

  const weakFromStats = (eng: TypingEngine): { ch: string; n: number }[] =>
    Object.entries(eng.keyStats)
      .filter(([ch, s]) => s[1] > 0 && ch !== " ")
      .map(([ch, s]) => ({ ch, n: s[1] }))
      .sort((a, b) => b.n - a.n)
      .slice(0, 5);

  const saveSession = async (eng: TypingEngine) => {
    const seg = eng.segment(now());
    const key_stats: Record<string, number[]> = {};
    for (const [k, v] of Object.entries(eng.keyStats)) key_stats[k] = [v[0], v[1]];
    await fetch("/api/sessions", {
      method: "POST",
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        text_id: textId,
        ...seg,
        mode: activeDrillRef.current ? "drill" : "cargo",
        lang,
        key_stats,
      }),
    });

    const drillId = activeDrillRef.current;
    const mission = activeMissionRef.current;
    const weak = weakFromStats(eng);
    let stars = 0;
    let xp = 0;
    let passed = true;
    let nextId: string | null = null;
    let nextTitle: string | null = null;
    let goal = mission?.goal ?? 0;

    if (drillId && drillId !== "repair") {
      const free = localStorage.getItem("st_missions_unlock_all") === "1" ? "?unlock_all=1" : "";
      const r = await fetch(`/api/missions/drills/${drillId}/complete${free}`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          acc: seg.acc,
          cpm: seg.cpm,
          chars: seg.chars,
          errors: seg.errors,
          key_stats,
        }),
      });
      if (r.ok) {
        const j = (await r.json()) as {
          stars: number;
          xp_gained: number;
          passed: boolean;
          goal?: number;
          next_id?: string | null;
          next_title?: string | null;
        };
        stars = j.stars;
        xp = j.xp_gained;
        passed = j.passed;
        goal = j.goal ?? goal;
        nextId = j.next_id ?? null;
        nextTitle = j.next_title ?? null;
      }
    }

    setDebrief({
      kind: drillId && drillId !== "repair" ? "mission" : "cargo",
      title: mission?.title,
      goal,
      stars,
      xp,
      passed,
      seg: {
        cpm: seg.cpm,
        acc: seg.acc,
        errors: seg.errors,
        elapsed: seg.elapsed,
        rhythm: seg.rhythm,
        best_streak: seg.best_streak,
      },
      weak,
      nextId,
      nextTitle,
    });
    void refreshHeatmap();
    /* гид: рекорд / звание (окно — после отчёта, в паузе) */
    window.dispatchEvent(new CustomEvent("st-session", { detail: { cpm: seg.cpm, acc: seg.acc, chars: seg.chars } }));
  };

  const startDrillById = async (missionId: string) => {
    const free = localStorage.getItem("st_missions_unlock_all") === "1" ? "?unlock_all=1" : "";
    const r = await fetch(`/api/missions/drills/${missionId}/start${free}`, {
      method: "POST",
      credentials: "include",
    });
    if (!r.ok) return;
    const j = (await r.json()) as {
      mission_id: string;
      title: string;
      text: string;
      goal: number;
      keys: string;
    };
    const prev = activeMissionRef.current;
    setActiveDrill(j.mission_id);
    setActiveMission({
      id: j.mission_id,
      lang: prev?.lang || lang,
      num: prev?.num ?? 0,
      title: j.title,
      sector: prev?.sector || "",
      new: j.keys || prev?.new || "",
      goal: j.goal,
      best_stars: prev?.best_stars ?? 0,
    });
    setDraft(j.text);
    setTextId(null);
    setSegStarts([]);
    setDebrief(null);
    reloadEngine(j.text);
  };

  const onDebriefRepeat = () => {
    const id = activeDrillRef.current;
    if (id && id !== "repair") {
      void startDrillById(id);
      return;
    }
    setDebrief(null);
    reloadEngine(draftRef.current);
  };

  const onDebriefNext = () => {
    const id = debrief?.nextId;
    if (id) void startDrillById(id);
  };

  const onDebriefRepair = async () => {
    const weak = debrief?.weak.map((w) => w.ch) || [];
    const r = await fetch("/api/missions/repair/start", {
      method: "POST",
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ lang, weak }),
    });
    if (!r.ok) return;
    const j = (await r.json()) as { text: string };
    setActiveDrill("repair");
    setActiveMission({
      id: "repair",
      lang,
      num: 0,
      title: t("repair_systems"),
      sector: t("repair"),
      new: weak.join(""),
      goal: 0,
      best_stars: 0,
    });
    setDraft(j.text);
    setDebrief(null);
    reloadEngine(j.text);
  };

  /** После карточек — обратно к книге, ровно на её место. */
  const onDebriefBook = () => {
    const b = loadTypingSession();
    if (!b) return;
    setDebrief(null);
    setCards(false);
    setActiveDrill(null);
    setActiveMission(null);
    setDraft(b.text);
    setCargoOriginal((b.original || "").trim());
    setTextId(b.textId ?? null);
    setSegStarts([]);
    setEngine(
      new TypingEngine(b.text, { index: b.index, typed: b.typed ?? b.index, errors: b.errors ?? 0, elapsed: b.elapsed ?? 0 }),
    );
    setStatus(t("ready"));
    setTick((x) => x + 1);
  };

  const onDebriefClose = () => {
    setDebrief(null);
    setStatus(t("flight_done"));
  };

  /* Портал: Ctrl+M — мгновенный вход (без шлюза); выход ловит сам портал */
  useEffect(() => {
    if (zen || debrief) return;
    const onM = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && (e.code === "KeyM" || e.key === "m" || e.key === "M")) {
        e.preventDefault();
        e.stopPropagation();
        if (!engine.paused && engine.started) enterPause();
        void enterPortalScreen();
        setZen(true);
      }
    };
    window.addEventListener("keydown", onM, true);
    return () => window.removeEventListener("keydown", onM, true);
  }, [zen, debrief, engine, enterPause]);

  useEffect(() => leavePortalScreen, []); // ушли с мостика, не закрыв портал

  /** Верно набранное в портале продвигает мостик (localStorage-груз + позиция книги на сервере). */
  const onZenAdvance = useCallback(
    (newIndex: number) => {
      const eng = engineRef.current;
      const idx = Math.max(eng.index, Math.min(newIndex, eng.text.length));
      if (idx === eng.index) return;
      const ne = new TypingEngine(eng.text, {
        index: idx,
        typed: eng.typed + (idx - eng.index),
        errors: eng.errors,
        elapsed: eng.elapsed(now()),
      });
      setEngine(ne);
      setSentence(sentenceAt(idx));
      setTick((x) => x + 1);
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [setSentence, segStarts],
  );

  const onKey = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Escape" || e.key === "Delete") {
      e.preventDefault();
      if (engine.paused) leavePause();
      else enterPause();
      return;
    }
    /* Backspace — возврат в предыдущее окно (App); не глотаем здесь */
    if (e.key === "Backspace") return;
    if (engine.paused) {
      if (e.key === " " || e.key === "Enter") {
        e.preventDefault();
        leavePause();
      }
      return;
    }
    if (e.ctrlKey || e.altKey || e.metaKey) return;
    const ch = e.key.length === 1 ? e.key : e.key === " " ? " " : "";
    if (!ch) return;
    e.preventDefault();
    if (duckOnType) {
      setDuck(true);
      if (duckTimer.current) clearTimeout(duckTimer.current);
      duckTimer.current = setTimeout(() => setDuck(false), 900);
    }
    const res = engine.press(ch, now());
    if (res === null) return;
    /* для фонов скинов (туман редеет при серии) */
    window.dispatchEvent(new CustomEvent("st-type", { detail: { ok: res !== ERROR, streak: engine.streak, want: engine.current } }));
    if (res === ERROR) {
      playError();
      showErrorFlash();
      const shown = (c: string) => (c === " " ? "␣" : c);
      setWrongKey(tf("wrong_key", shown(ch), shown(engine.current ?? "")));
    } else if (res === DONE) {
      playFinish();
      setStatus(t("finish"));
      setDuck(false);
      setFlash(false);
      setKeyErr(false);
    } else {
      playClick();
      setWrongKey("");
      setStatus(t("flying"));
      setFlash(false);
      setKeyErr(false);
    }
    setTick((x) => x + 1);
    setSentence(sentenceAt(engine.index));
    if (res === DONE) void saveSession(engine);
  };

  const idx = engine.index;
  const start = Math.max(0, idx - Math.floor(WINDOW / 3));
  const end = Math.min(engine.text.length, start + WINDOW);
  const slice = engine.text.slice(start, end);
  const cursorLocal = idx - start;
  const aheadFrom = cursorLocal + (engine.finished ? 0 : 1);
  const highlight = keyForChar(engine.current, lang);
  const finger = ROWS.flat().find(([id]) => id === highlight)?.[4];

  const stats = useMemo(() => {
    const t0 = now();
    const cpm = engine.cpm(t0);
    const inst = engine.instantCpm();
    /* live CPM как desktop: мгновенный, пока идёт набор; иначе средняя */
    const live = !engine.paused && inst > 0 ? inst : cpm;
    const elapsed = engine.elapsed(t0);
    const leftChars = Math.max(0, engine.text.length - engine.index);
    const leftSec =
      engine.progress > 0.02 && cpm > 10 && leftChars > 0
        ? Math.round((leftChars / (cpm / 60)))
        : null;
    return {
      cpm: Math.round(cpm),
      live: Math.round(live),
      wpm: Math.round(cpm / 5),
      acc: engine.accuracy != null ? Math.round(engine.accuracy * 10) / 10 : null,
      err: engine.errors,
      el: elapsed,
      elLabel: `${String(Math.floor(elapsed / 60)).padStart(2, "0")}:${String(Math.floor(elapsed % 60)).padStart(2, "0")}`,
      leftLabel:
        leftSec == null
          ? leftChars
            ? String(leftChars)
            : "—"
          : `≈${String(Math.floor(leftSec / 60)).padStart(2, "0")}:${String(leftSec % 60).padStart(2, "0")}`,
      pct: Math.round(engine.progress * 100),
      len: engine.text.length,
      done: engine.index,
      streak: engine.streak,
      bestStreak: engine.bestStreak,
      rhythm: engine.rhythm != null ? Math.round(engine.rhythm) : null,
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tick, engine]);

  const sightWord = useMemo(() => wordAt(engine.text, engine.index), [engine.text, engine.index, tick]);
  const sightCursor = useMemo(() => wordCursor(engine.text, engine.index), [engine.text, engine.index, tick]);
  const sightSource = useMemo(
    () => uplinkSourceAt(uplinkSegs, engine.index) || wordAt(engine.text, engine.index),
    [uplinkSegs, engine.index, engine.text, tick],
  );

  const [wordTr, setWordTr] = useState("…");
  const [sentTr, setSentTr] = useState("");
  const wordSrcRef = useRef("");
  const sentSrcRef = useRef("");
  const sentAbortRef = useRef<AbortController | null>(null);
  const uplinkOn = showTranslator && !activeDrill;
  const engineIndexRef = useRef(engine.index);
  const engineTextRef = useRef(engine.text);
  const uplinkSegsRef = useRef(uplinkSegs);
  engineIndexRef.current = engine.index;
  engineTextRef.current = engine.text;
  uplinkSegsRef.current = uplinkSegs;

  /* UPLINK: одно предложение/чанк (~14 слов), как desktop Segments — без abort на каждом tick. */
  useEffect(() => {
    if (!uplinkOn) {
      setWordTr("");
      setSentTr("");
      wordSrcRef.current = "";
      sentSrcRef.current = "";
      sentAbortRef.current?.abort();
      sentAbortRef.current = null;
      return;
    }
    const lang = uplinkSegs[0]?.lang || "en";
    const dst = uplinkDst(lang);
    const store = getTrStore(lang, dst);
    wordSrcRef.current = "";
    sentSrcRef.current = "";

    const fetchSentence = (src: string, ready?: string) => {
      if (ready) {
        sentAbortRef.current?.abort();
        setSentTr(ready);
        return;
      }
      const q = src.slice(0, 900);
      /* Как desktop Translator.cached — сначала диск/LS, без «…» при hit. */
      const hit = store.cached(q) || store.get(q);
      if (hit) {
        setSentTr(hit);
        return;
      }
      setSentTr("…");
      sentAbortRef.current?.abort();
      const ac = new AbortController();
      sentAbortRef.current = ac;
      void (async () => {
        try {
          const r = await fetch(
            `/api/reader/word-tr?q=${encodeURIComponent(q)}&src=${lang}&dst=${dst}`,
            { credentials: "include", signal: ac.signal },
          );
          if (!r.ok) {
            if (!ac.signal.aborted && sentSrcRef.current === src) setSentTr("?");
            return;
          }
          const j = (await r.json()) as { tr?: string };
          const tr = (j.tr || "").trim();
          if (tr && !tr.startsWith(`[${dst}]`)) store.put(q, tr);
          if (!ac.signal.aborted && sentSrcRef.current === src) {
            setSentTr(tr && !tr.startsWith(`[${dst}]`) ? tr : "?");
          }
        } catch {
          if (!ac.signal.aborted && sentSrcRef.current === src) setSentTr("?");
        }
      })();
    };

    const apply = () => {
      const idx = engineIndexRef.current;
      const text = engineTextRef.current;
      const segs = uplinkSegsRef.current;
      const w = wordAt(text, idx);
      const sentSrc = uplinkSourceAt(segs, idx).trim();
      const seg = segs[uplinkSegIndexAt(segs, idx)];
      const ready = seg?.trLang === dst ? seg.tr : undefined;

      if (w !== wordSrcRef.current) {
        wordSrcRef.current = w;
        if (!w) {
          setWordTr("—");
        } else {
          const hit = store.cached(w);
          setWordTr(hit || "…");
          if (!hit) store.request(w, 0, "bridge-word");
        }
      } else if (w) {
        const hit = store.cached(w);
        if (hit) setWordTr(hit);
      }

      if (sentSrc !== sentSrcRef.current) {
        sentSrcRef.current = sentSrc;
        if (!sentSrc) setSentTr("");
        else fetchSentence(sentSrc, ready);
      } else if (sentSrc && !ready) {
        const hit = store.cached(sentSrc.slice(0, 900));
        if (hit) setSentTr(hit);
      } else if (!sentSrc) {
        setSentTr("");
      }
    };
    apply();
    const id = window.setInterval(apply, 280);
    return () => {
      clearInterval(id);
      /* не abort здесь — иначе каждый remount/смена deps рвёт перевод */
    };
  }, [uplinkOn, uplinkSegs, uplinkTarget, uiLang]);

  /* Автосохранение сессии груза — порт bridge.persist (session.json + cargo). */
  useEffect(() => {
    if (activeDrill || cards || !engine.text) return;
    if (engine.finished) {
      /* текст пройден: в следующий раз он начнётся сначала */
      if (loadCargoBoard()?.text === engine.text) clearTypingSession();
      return;
    }
    const tmr = window.setTimeout(() => {
      const prev = loadCargoBoard();
      saveCargoBoard({
        text: engine.text,
        original: (cargoOriginal || prev?.original || engine.text).trim(),
        index: engine.index,
        typed: engine.typed,
        errors: engine.errors,
        textId: textId ?? prev?.textId ?? null,
        title: prev?.title,
      });
    }, 400);
    return () => clearTimeout(tmr);
  }, [activeDrill, cards, engine.index, engine.typed, engine.errors, engine.text, engine.finished, cargoOriginal, textId]);

  useEffect(() => {
    if (!activeDrill && engine.text && engine.text !== DEFAULT_DRAFT) noteBook(engine.index, engine.text.length);
  }, [activeDrill, engine.index, engine.text]);

  /* Перед закрытием вкладки — force persist, как leave_current. */
  useEffect(() => {
    const flush = () => {
      if (activeDrillRef.current || cardsRef.current) return;
      const eng = engineRef.current;
      if (!eng.text || eng.finished) return;
      const prev = loadCargoBoard();
      saveCargoBoard({
        text: eng.text,
        original: (cargoOriginalRef.current || prev?.original || eng.text).trim(),
        index: eng.index,
        typed: eng.typed,
        errors: eng.errors,
        textId: textIdRef.current ?? prev?.textId ?? null,
        title: prev?.title,
      });
    };
    window.addEventListener("pagehide", flush);
    window.addEventListener("beforeunload", flush);
    return () => {
      window.removeEventListener("pagehide", flush);
      window.removeEventListener("beforeunload", flush);
    };
  }, []);

  const sightSentence = uplinkOn ? sentTr || "…" : sightSource;
  const sightIsTranslation = uplinkOn
    ? Boolean(sentTr && sentTr !== "…" && sentTr !== "—" && sentTr !== sightSource)
    : false;

  /* одной строкой показания идут у «Неона» и «Сада»; в мастерской точность — отдельный манометр */
  const inLine = layout === "line" || layout === "calm";
  const goal = activeMission?.goal ?? 0;
  const statusText = engine.finished ? status : engine.paused ? t("pause") : t(engine.started ? "flying" : "ready_short");
  const accuracy = <AccRing value={stats.acc} title={t("accuracy_title")} sub={`${t("errors_of")} ${stats.err}`} />;
  const rhythm = <RhythmBar value={stats.rhythm} />;
  const readouts = (
    <ul className="tele-list">
      <li className="tele-time">
        <span className="lab">{t("time")}</span>
        <strong>{stats.elLabel}</strong>
      </li>
      <li className={stats.err ? "tele-err" : "tele-ok"}>
        <span className="lab">{t("errors")}</span>
        <strong>{stats.err}</strong>
      </li>
      <li className="tele-streak">
        <span className="lab">{t("streak")}</span>
        <strong>
          {stats.streak} / {stats.bestStreak}
        </strong>
      </li>
      <li className="tele-left">
        <span className="lab">{t("remaining")}</span>
        <strong>{stats.leftLabel}</strong>
      </li>
    </ul>
  );

  return (
    <section className={`bridge bridge-cockpit bl-${layout}${side || inLine ? "" : " no-side"}`}>
      {zen ? (
        <ZenPortal
          text={engine.text}
          index={engine.index}
          lang={lang.slice(0, 2)}
          onAdvance={onZenAdvance}
          onExit={() => {
            leavePortalScreen();
            setZen(false);
            setTimeout(() => inputRef.current?.focus(), 0);
          }}
        />
      ) : null}
      {debrief ? (
        <DebriefModal
          data={debrief}
          onRepeat={onDebriefRepeat}
          onNext={debrief.nextId ? onDebriefNext : undefined}
          onBook={cards && !activeDrill && loadTypingSession() ? onDebriefBook : undefined}
          onRepair={debrief.weak.length || keyRates.length ? () => void onDebriefRepair() : undefined}
          onClose={onDebriefClose}
        />
      ) : null}
      <header className={`route-head ${activeMission ? "has-mission" : ""}`}>
        <div className="route-head-left">
          <h2 className="route-title">
            {activeMission
              ? tf(
                  "mission_head",
                  activeMission.lang.toUpperCase(),
                  String(activeMission.num).padStart(2, "0"),
                  missionTitle(activeMission.num, activeMission.title, getLang()),
                )
              : `${t("own_text")} · ${t("cargo_run")}`}
          </h2>
          <p className="muted">
            {activeMission
              ? tf("mission_sub", activeMission.sector.toLowerCase() || "—", activeMission.new.toUpperCase().split("").join(" ") || "—", goal, 92)
              : cards && !activeDrill
                ? t("cards_no_place")
                : tf("cargo_sub", `${engine.text.slice(0, 40).trim()}…`)}
          </p>
        </div>
        <div className="route-progress" aria-label={t("route_progress")}>
          <div className="route-line">
            <span className="lab">{t("route_progress")}</span>
            <span className="route-meta">
              {stats.done.toLocaleString()} / {stats.len.toLocaleString()} · {stats.pct}%
            </span>
          </div>
          <div className="route-bar">
            <div className="route-bar-fill" style={{ width: `${stats.pct}%` }} />
          </div>
        </div>
      </header>

      <div className="nav-channel">
        <div className="nav-channel-top">
          <span className="lab">{t("nav_channel")}</span>
          <span className={`flight-status ${engine.finished ? "done" : engine.started ? "" : "wait"}`}>{statusText}</span>
        </div>
        <div
          id="sight-line"
          className={`viewport sight-line ${flash ? "flash" : ""} ${engine.paused ? "is-paused" : ""}`}
          onClick={() => inputRef.current?.focus()}
        >
          {/* Прицел фиксирован по центру — буквы проходят сквозь него (Viewport.redraw) */}
          <div className="sight-left typed" aria-hidden>
            <span className="far">{slice.slice(0, Math.max(0, cursorLocal - 10))}</span>
            <span>{slice.slice(Math.max(0, cursorLocal - 10), cursorLocal)}</span>
          </div>
          <span className={`cursor ${sightOn ? "sight-crosshair" : "sight-underline"}`}>
            {engine.current ?? (engine.finished ? "¶" : " ")}
          </span>
          <div className="sight-right ahead" aria-hidden>
            {slice.slice(aheadFrom, aheadFrom + 14)}
            <span className="far">{slice.slice(aheadFrom + 14)}</span>
          </div>
          {engine.paused ? (
            <div className="bridge-pause-overlay" aria-live="polite">
              <div className="bridge-pause-icon" aria-hidden>
                ❚❚
              </div>
              <div className="bridge-pause-title">{t("pause")}</div>
              <div className="bridge-pause-sub">{pauseSub || t("pause_hint")}</div>
            </div>
          ) : null}
          <input
            ref={inputRef}
            className="ghost-input"
            aria-controls="sight-line"
            onKeyDown={onKey}
            onBlur={() => {
              if (engine.started && !engine.finished && !engine.paused) enterPause(t("pause_focus"));
            }}
            autoComplete="off"
            autoCorrect="off"
            spellCheck={false}
            aria-label="typing"
          />
        </div>

        <div className="channel-foot">
          <span style={{ color: finger == null ? undefined : FINGER_COLORS[finger] }}>{finger == null ? "" : `▸ ${t(`finger_${finger}`)}`}</span>
          {wrongKey ? (
            <span className="wrong-key">{wrongKey}</span>
          ) : !engine.started && !engine.finished && !engine.paused ? (
            <span className="start-hint">{t("type_start")}</span>
          ) : null}
        </div>
      </div>

        {showTranslator && (!activeMission || uplinkOn) && (
          <div className="uplink sight-uplink">
            <span className="uplink-amber-tick" aria-hidden />
            <div className="uplink-head">
              <div className="uplink-title">
                {voiceLookup("uplink_tag", getLang()) ?? "UPLINK"} // {t("uplink")}
                {uplinkOn ? ` \u00a0 ${(uplinkSegs[0]?.lang || "en").toUpperCase()} → ${uplinkDst(uplinkSegs[0]?.lang || "en").toUpperCase()}` : ""}
              </div>
              {sightIsTranslation ? <div className="uplink-status">{t("uplink_ok")}</div> : null}
            </div>
            <p className="uplink-source">{uplinkOn ? sightSource : ""}</p>
            <div className="sight-box">
              <div className="sight-tick top" aria-hidden />
              <WordSight word={sightWord} cursor={sightCursor} />
              {uplinkOn ? (
                <>
                  <span className="sight-arrow" aria-hidden>
                    →
                  </span>
                  <span className="sight-word-tr" title={wordTr}>
                    {wordTr || "…"}
                  </span>
                </>
              ) : null}
              <div className="sight-tick bot" aria-hidden />
            </div>
            <p className={`sight-sentence ${sightIsTranslation ? "" : "muted"}`}>{sightSentence || "—"}</p>
          </div>
        )}

      <div className="instruments">
        {inLine ? (
          <StatLine
            quiet={layout === "calm"}
            stats={[
              { key: "speed", title: t("speed_label"), value: `${Math.round(stats.live)}${goal ? ` / ${goal}` : ""}`,
                color: goal && stats.live >= goal ? "var(--st-ok)" : "var(--st-cyan)" },
              { key: "acc", title: t("accuracy_title"), value: stats.acc == null ? "—" : `${stats.acc.toFixed(1)}%`,
                color: stats.acc == null ? "var(--st-muted)" : accColor(stats.acc) },
              { key: "rhythm", title: t("rhythm_short"), value: stats.rhythm == null ? "—" : `${Math.round(stats.rhythm)}%` },
              { key: "time", title: t("time"), value: stats.elLabel, color: "var(--st-cyan)" },
              { key: "err", title: t("errors"), value: String(stats.err), color: stats.err ? "var(--st-error)" : "var(--st-ok)" },
              { key: "streak", title: t("streak"), value: `${stats.streak} / ${stats.bestStreak}`, color: "var(--st-accent)" },
              { key: "left", title: t("remaining"), value: stats.leftLabel },
            ]}
          />
        ) : (
          <aside className="inst-panel inst-engine">
            <h3>{t("engine")}</h3>
            <SpeedGauge value={stats.live} avg={stats.cpm} wpm={stats.wpm} goal={goal} />
            {layout === "bench" ? null : rhythm}
          </aside>
        )}
        {layout === "bench" ? (
          <aside className="inst-panel inst-dial">
            <h3>{t("telemetry")}</h3>
            {accuracy}
          </aside>
        ) : null}

        <aside className="inst-panel inst-keys">
          <h3>{t("finger_nav")}</h3>
          {showKeyboard && (
            <div className={`keyboard lang-${lang.startsWith("ru") ? "ru" : "en"}`} aria-hidden>
              {ROWS.map((row, ri) => (
                <div className="kb-row" key={ri}>
                  {row.map(([id, en, ru, w, finger]) => {
                    const active = id === highlight;
                    const errKey = active && keyErr;
                    const zone = showZones ? (FINGER_COLORS[finger] ?? FINGER_COLORS[9]!) : "var(--st-line)";
                    const isMod = finger === MOD_FINGER;
                    return (
                      <div
                        key={id}
                        className={`key ${active ? "active" : ""} ${errKey ? "err" : ""} ${isMod ? "mod" : ""}`}
                        style={{
                          flex: `${w} 1 0`,
                          minWidth: 0,
                          /* active/err заливка — CSS --st-frame-fill (inline background глушит !important) */
                          ...(active
                            ? {}
                            : {
                                ["--key-zone" as string]: isMod ? "var(--st-line-hi, var(--st-line))" : zone,
                                ["--st-frame-fill" as string]: isMod
                                  ? "var(--st-panel)"
                                  : showZones
                                    ? `color-mix(in srgb, ${zone} 18%, var(--st-panel))`
                                    : "color-mix(in srgb, var(--st-panel) 14%, transparent)",
                              }),
                        }}
                      >
                        <span className="key-en">{en || "␣"}</span>
                        {ru && ru !== en ? <span className="key-ru">{ru}</span> : null}
                        {HOME_BUMPS.has(id) ? <span className="key-home" aria-hidden /> : null}
                      </div>
                    );
                  })}
                </div>
              ))}
            </div>
          )}
          <div className="bridge-actions inst-actions">
            <button
              type="button"
              className={`hud-btn ${engine.paused ? "amber" : ""}`}
              onMouseDown={(e) => {
                /* не забирать фокус у ghost-input — иначе blur ставит паузу, а click её сразу снимает */
                e.preventDefault();
              }}
              onClick={() => {
                if (engine.paused) leavePause();
                else enterPause();
                inputRef.current?.focus();
              }}
            >
              {engine.paused ? t("pause_resume") : t("pause")} Esc/Del
            </button>
            <button
              type="button"
              className="hud-btn"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => {
                reloadEngine(draft.includes("… (+") ? engine.text : draft);
                inputRef.current?.focus();
              }}
            >
              ↻ {t("again")} F5
            </button>
            <button
              type="button"
              className="hud-btn zen-enter"
              title={zt("enter_title")}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => {
                if (!engine.paused && engine.started) enterPause();
                void enterPortalScreen();
                setZen(true);
              }}
            >
              ◯ {t("zen_dzen")} Ctrl+M
            </button>
            <button
              type="button"
              className={`hud-btn ${zenOn ? "amber" : ""}`}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => useZen.getState().toggle()}
            >
              {zt("enter")}
            </button>
            {inLine ? null : <SideToggle on={side} onToggle={() => { toggleSide(); inputRef.current?.focus(); }} />}
            <button
              type="button"
              className={`hud-btn heat-btn ${showHeat ? "amber" : ""}`}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => setShowHeat((v) => !v)}
            >
              {t("heatmap")}
            </button>
          </div>
        </aside>

        {inLine ? null : (
          <aside className="inst-panel inst-tele">
            <h3>{t(layout === "bench" ? "master_notes" : "telemetry")}</h3>
            {layout === "bench" ? null : accuracy}
            {readouts}
            {layout === "bench" ? rhythm : null}
          </aside>
        )}
      </div>

      {showHeat && keyRates.length > 0 && <Heatmap rates={keyRates} lang={lang} />}
    </section>
  );
}
