/** Вкладка ГЛАГОЛЫ: все глаголы карточками, 12 времён, Справочник (F2), Портал спряжения (O), «Фокус». */
import { useCallback, useEffect, useRef, useState } from "react";
import { t } from "../i18n";
import Tr from "../i18n/lazyTr";
import { PROGRESS_EVENT } from "../mobileModule/moduleBridge";
import { EscDouble } from "../shell/zenith";
import MicTransmit from "./MicTransmit";
import SpeakButton from "./SpeakButton";
import { speakUtterance } from "./speak";
import { passed, scheduleAdvance } from "./speechStd";
import type { SortMark, SortView } from "./SortViews";
import { useVerbDeck, type VerbItem } from "./useVerbDeck";
import VerbList, { fill, STATUSES } from "./VerbList";
import VerbPortalOverlay, { isPortalKey } from "./VerbPortalOverlay";
import VerbReferenceView, { type ConjugationData } from "./VerbReferenceView";
import "./verbsSwipe.css";

export const VERB_SWIPE_THRESHOLD = 72;
const MODES = [
  ["affirmative", "path_affirmative"],
  ["negative", "path_negative"],
  ["question", "path_question"],
] as const;

type Verb = { lemma: string; ru: string; v2: string; v3: string; s: string; ing: string; ipa: string };

type TenseRow = {
  key: string;
  tense: string;
  tense_ru: string;
  hint: string;
  en: string;
  ru: string;
  example?: { en: string; ru: string };
  forms?: Record<string, string[]>;
};
type Detail = { verb: Verb; tenses: TenseRow[]; item?: VerbItem };

function isEditable(el: EventTarget | null): boolean {
  if (!(el instanceof HTMLElement)) return false;
  return ["INPUT", "TEXTAREA", "SELECT"].includes(el.tagName) || el.isContentEditable;
}

type Props = { onDuck?: (on: boolean) => void; ttsRate?: number };

export default function VerbsPage({ onDuck, ttsRate = 1 }: Props) {
  const deck = useVerbDeck();
  const { data, move, patch, resync } = deck;
  const [lemma, setLemma] = useState("");
  const [card, setCard] = useState<Detail | null>(null);
  const [si, setSi] = useState(0); // −1 — проверяем сам глагол
  const [showTr, setShowTr] = useState(true);
  const [holdTr, setHoldTr] = useState(false);
  const [scores, setScores] = useState<Record<string, number>>({});
  const [dragDx, setDragDx] = useState(0);
  const [dragging, setDragging] = useState(false);
  const [conj, setConj] = useState<ConjugationData | null>(null);
  const [refOpen, setRefOpen] = useState(false);
  const [portalOpen, setPortalOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(() => typeof window === "undefined" || window.innerWidth > 720);
  const [focusMode, setFocusMode] = useState(false);
  const [error, setError] = useState("");

  const verb = card?.verb ?? null;
  const tenses = card?.tenses ?? [];
  const steps = card?.item?.steps ?? [];
  const siRef = useRef(0);
  const lemmaRef = useRef("");
  const swipeStartRef = useRef<{ x: number; y: number; locked: boolean; pointerId: number } | null>(null);
  siRef.current = si;
  lemmaRef.current = lemma;

  const loadScores = useCallback(async () => {
    try {
      const r = await fetch("/api/english/verbs/scores", { credentials: "include" });
      if (r.ok) {
        const j = (await r.json()) as { scores?: Record<string, number> };
        if (j.scores) setScores(j.scores);
      }
    } catch {
      /* offline */
    }
  }, []);

  const loadVerb = useCallback(async (lm: string, keep = false) => {
    if (!lm) return;
    try {
      const r = await fetch("/api/english/verbs/" + encodeURIComponent(lm), { credentials: "include" });
      if (!r.ok) throw new Error(String(r.status));
      const j = (await r.json()) as Detail;
      if (lemmaRef.current !== lm) return; // пока грузился, выбрали другой
      setCard(j);
      setError("");
      if (!keep) {
        const todo = (j.item?.steps ?? []).findIndex((x) => x.status !== "mastered");
        setSi(Math.max(0, todo));
        setConj(null);
      }
    } catch {
      if (lemmaRef.current === lm) setError(t("path_error"));
    }
  }, []);

  const open = useCallback((lm: string) => {
    if (!lm) return;
    setLemma(lm);
    setRefOpen(false);
    setPortalOpen(false);
  }, []);

  const ensureConjugation = useCallback(
    async (lm: string): Promise<ConjugationData | null> => {
      if (!lm) return null;
      if (conj && conj.verb.lemma.toLowerCase() === lm.toLowerCase()) return conj;
      const r = await fetch("/api/english/verbs/" + encodeURIComponent(lm) + "/conjugation", {
        credentials: "include",
      });
      if (!r.ok) return null;
      const j = (await r.json()) as ConjugationData;
      setConj(j);
      return j;
    },
    [conj],
  );

  /** Оценка речи или отметка одного времени; step = null — сам глагол. */
  const record = useCallback(
    async (lm: string, step: number | null, what: { score: number } | { mark: "" | "known" | "review" }) => {
      try {
        const r = await fetch("/api/english/verbs/progress", {
          method: "POST",
          credentials: "include",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ lemma: lm, step, ...what }),
        });
        if (!r.ok) throw new Error(String(r.status));
        const j = (await r.json()) as { score_key?: string; best_score?: number; passed?: boolean; item?: VerbItem };
        const { score_key: key, best_score: best, item } = j;
        if (key && typeof best === "number") setScores((prev) => ({ ...prev, [key]: best }));
        if (item) {
          patch(item);
          setCard((c) => (c && c.verb.lemma === item.lemma ? { ...c, item } : c));
        }
        if (j.passed) window.dispatchEvent(new Event("st-xp"));
        setError("");
      } catch {
        setError(t("Не сохранилось, проверьте связь с сервером"));
      }
    },
    [patch],
  );

  const saveScore = useCallback(
    (lm: string, tenseKey: string, score: number) => {
      const step = (card?.tenses ?? []).findIndex((x) => x.key === tenseKey);
      const key = `${lm.toLowerCase()}:${tenseKey.toLowerCase()}`;
      setScores((prev) => ({ ...prev, [key]: Math.max(prev[key] ?? 0, Math.round(score)) }));
      if (step >= 0) void record(lm, step, { score: Math.round(score) });
    },
    [card, record],
  );

  /** Переложить глагол: из показанного раздела он уходит, вместо открытого открывается соседний. */
  const markVerb = useCallback(
    async (lm: string, from: SortMark, mark: SortMark) => {
      const next = move(lm, (from || "main") as SortView, mark);
      if (lemmaRef.current === lm) {
        if (next) open(next);
        else setCard((c) => (c?.item ? { ...c, item: { ...c.item, mark } } : c));
      }
      try {
        const r = await fetch("/api/english/verbs/mark", {
          method: "POST",
          credentials: "include",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ lemma: lm, mark }),
        });
        if (!r.ok) throw new Error(String(r.status));
        setError("");
        if (lemmaRef.current === lm) void loadVerb(lm, true);
      } catch {
        setError(t("Не сохранилось, проверьте связь с сервером"));
        resync();
      }
    },
    [loadVerb, move, open, resync],
  );

  const openRef = useCallback(async () => {
    const lm = lemmaRef.current;
    if (!lm) return;
    const data = await ensureConjugation(lm);
    if (data) {
      setPortalOpen(false);
      setRefOpen(true);
    }
  }, [ensureConjugation]);

  const openPortal = useCallback(async () => {
    const lm = lemmaRef.current;
    if (!lm) return;
    const data = await ensureConjugation(lm);
    if (data) {
      setRefOpen(false);
      setPortalOpen(true);
    }
  }, [ensureConjugation]);

  useEffect(() => {
    void loadScores();
  }, [loadScores]);
  useEffect(() => {
    if (lemma) void loadVerb(lemma);
  }, [lemma, loadVerb]);
  // Первый глагол раздела открывается сам; набор текста в поиске открытую карточку не меняет.
  const shown = useRef("");
  useEffect(() => {
    if (!data.items.length || shown.current === data.section) return;
    shown.current = data.section;
    if (!data.items.some((x) => x.lemma === lemmaRef.current)) open(data.items[0].lemma);
  }, [data.items, data.section, open]);
  // Отметили в «Пути» или в «Мобильном модуле»: перечитать список и карточку.
  useEffect(() => {
    const onProgress = () => {
      resync();
      void loadScores();
      void loadVerb(lemmaRef.current, true);
    };
    window.addEventListener(PROGRESS_EVENT, onProgress);
    return () => window.removeEventListener(PROGRESS_EVENT, onProgress);
  }, [loadScores, loadVerb, resync]);

  // «Фокус»: вернуть навигацию — та же кнопка или Esc дважды.
  useEffect(() => {
    if (!focusMode || refOpen || portalOpen) return;
    const esc = new EscDouble();
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.preventDefault();
      e.stopPropagation();
      if (!e.repeat && esc.tap()) setFocusMode(false);
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [focusMode, portalOpen, refOpen]);

  // Хоткеи: F2 — Справочник, O / Щ — Портал 12 времён, T — удержание перевода, ↑/↓ — времена.
  useEffect(() => {
    if (refOpen || portalOpen) return;
    const onDown = (e: KeyboardEvent) => {
      if (isEditable(e.target)) return;
      if (e.key === "F2") {
        e.preventDefault();
        void openRef();
        return;
      }
      if (isPortalKey(e)) {
        e.preventDefault();
        void openPortal();
        return;
      }
      if (e.code === "KeyT" && !e.ctrlKey && !e.metaKey && !e.altKey) {
        e.preventDefault();
        setHoldTr(true);
        return;
      }
      if (e.key === "ArrowDown" && tenses.length) {
        e.preventDefault();
        setSi((x) => (x + 1) % tenses.length);
      } else if (e.key === "ArrowUp" && tenses.length) {
        e.preventDefault();
        setSi((x) => (x <= 0 ? tenses.length : x) - 1);
      }
    };
    const onUp = (e: KeyboardEvent) => {
      if (e.code === "KeyT") setHoldTr(false);
    };
    window.addEventListener("keydown", onDown);
    window.addEventListener("keyup", onUp);
    return () => {
      window.removeEventListener("keydown", onDown);
      window.removeEventListener("keyup", onUp);
    };
  }, [openPortal, openRef, portalOpen, refOpen, tenses.length]);

  const currentMark: SortMark = card?.item?.mark ?? "";

  const handleSwipeDown = (e: React.PointerEvent<HTMLElement>) => {
    if ((e.target as HTMLElement | null)?.closest("button, input, a, select, textarea")) return;
    swipeStartRef.current = { x: e.clientX, y: e.clientY, locked: false, pointerId: e.pointerId };
    setDragging(true);
  };

  const handleSwipeMove = (e: React.PointerEvent<HTMLElement>) => {
    const st = swipeStartRef.current;
    if (!st || st.pointerId !== e.pointerId) return;
    const dx = e.clientX - st.x;
    const dy = e.clientY - st.y;
    if (!st.locked) {
      if (Math.abs(dx) > 10 && Math.abs(dx) > Math.abs(dy)) {
        st.locked = true;
      } else if (Math.abs(dy) > 10) {
        swipeStartRef.current = null;
        setDragging(false);
        setDragDx(0);
        return;
      }
    }
    if (st.locked) {
      setDragDx(Math.max(-120, Math.min(120, dx)));
    }
  };

  const finishSwipe = (e: React.PointerEvent<HTMLElement>, cancelled = false) => {
    const st = swipeStartRef.current;
    swipeStartRef.current = null;
    setDragging(false);
    if (!st || cancelled || !verb) {
      setDragDx(0);
      return;
    }
    const dx = e.clientX - st.x;
    const dy = e.clientY - st.y;
    setDragDx(0);
    if (Math.abs(dx) > Math.abs(dy) && Math.abs(dx) > VERB_SWIPE_THRESHOLD) {
      // Из «Знаю» и «Не знаю» свайп в любую сторону возвращает глагол в основной список.
      void markVerb(verb.lemma, currentMark, currentMark ? "" : dx > 0 ? "known" : "unknown");
    }
  };

  const tick = (what: "known" | "review") => {
    if (!verb || si < 0) return;
    const on = steps[si]?.status === (what === "known" ? "mastered" : "needs_review");
    void record(verb.lemma, si, { mark: on ? "" : what });
  };
  const speak = (text: string) => {
    onDuck?.(true);
    speakUtterance({ text, lang: "en-US", rate: ttsRate, onEnd: () => onDuck?.(false) });
  };

  const nextTense = () => {
    for (let k = 1; k <= tenses.length; k += 1) {
      const i = (Math.max(si, -1) + k) % tenses.length;
      if (i !== si && steps[i]?.status !== "mastered") return i;
    }
    return (si + 1) % tenses.length;
  };

  const word = si < 0;
  const row = word ? undefined : tenses[si];
  const say = word ? (verb?.lemma ?? "") : (row?.en ?? "");
  const trVisible = showTr || holdTr;
  const doneForVerb = steps.filter((x) => x.status === "mastered").length;
  const info = card?.item?.info;
  const statusText = t(STATUSES.find(([id]) => id === info?.status)?.[1] ?? "path_not_started");
  const swipeDirClass = dragDx > 20 ? " swipe-right" : dragDx < -20 ? " swipe-left" : "";
  const focusHint = t("Фокус: без верхней навигации. Вернуть — кнопка или Esc дважды");
  const parts: [string, string][] = verb
    ? [["V1", verb.lemma], ["V2", verb.v2], ["V3", verb.v3], ["he / she", verb.s], ["-ing", verb.ing]]
    : [];

  return (
    <div className={"en-verbs" + (focusMode ? " is-focus" : "") + (menuOpen ? "" : " is-menu-closed")} data-testid="verbs-page">
      {menuOpen ? (
        <VerbList deck={deck} lemma={lemma} onPick={open} onMark={(v, m) => void markVerb(v.lemma, v.mark, m)} />
      ) : null}
      <div className="en-verbs-main">
        <div className="en-verbs-bar">
          <button type="button" className={"hud-btn" + (menuOpen ? " on" : "")} data-verbs-burger aria-pressed={menuOpen}
            title={t("Список глаголов")} onClick={() => setMenuOpen((x) => !x)}>
            ☰ {t("en_phrasal_verbs_menu")}
          </button>
          <button type="button" className={"hud-btn" + (focusMode ? " on" : "")} data-verbs-focus aria-pressed={focusMode}
            title={focusHint} onClick={() => setFocusMode((x) => !x)}>
            {t("⛶ ФОКУС")}
          </button>
          {error ? <span className="en-verbs-error" role="alert">{error}</span> : null}
        </div>
        {refOpen && conj ? (
          <VerbReferenceView
            data={conj}
            scores={scores}
            ttsRate={ttsRate}
            onDuck={onDuck}
            onScore={saveScore}
            onClose={() => setRefOpen(false)}
          />
        ) : verb ? (
          <>
            <header
              data-testid="verb-swipe-card"
              className={
                "en-verbs-head en-verbs-swipe" +
                (dragging ? " dragging" : "") +
                (currentMark ? ` is-${currentMark}` : "") +
                swipeDirClass
              }
              style={dragDx ? { transform: `translateX(${dragDx}px)` } : undefined}
              onPointerDown={handleSwipeDown}
              onPointerMove={handleSwipeMove}
              onPointerUp={(e) => finishSwipe(e, false)}
              onPointerCancel={(e) => finishSwipe(e, true)}
              title={t(currentMark ? "«↩ В ОСНОВНОЙ» вернёт слово в конец основного списка" : "Свайп вправо — «Знаю», влево — «Не знаю»")}
            >
              {Math.abs(dragDx) > 20 ? (
                <span className={"en-verbs-swipe-hint " + (currentMark ? "" : dragDx > 0 ? "known" : "unknown")}>
                  {t(currentMark ? "↩ В ОСНОВНОЙ" : dragDx > 0 ? "✓ ЗНАЮ" : "✕ НЕ ЗНАЮ")}
                </span>
              ) : null}
              <div className="en-verbs-title">
                <h3>{verb.lemma}</h3>
                <span className="muted">{verb.ipa}</span>
                <span className="en-verbs-ru"><Tr text={verb.ru} /></span>
              </div>
              <div className="bridge-actions en-verbs-parts">
                {parts.filter(([, x]) => x).map(([name, x]) => (
                  <SpeakButton key={name} text={x} lang="en-US" rate={ttsRate} onDuck={onDuck} className="en-sm-chip" label={`${name} ${x}`} />
                ))}
                {card?.item ? (
                  <span className={`en-sm-tag ${card.item.irregular ? "irr" : "reg"}`}>
                    {t(card.item.irregular ? "path_irregular" : "правильный")}
                  </span>
                ) : null}
                {card?.item?.level ? <span className="en-sm-tag">{card.item.level}</span> : null}
              </div>
              <div className="bridge-actions">
                {currentMark ? (
                  <button type="button" data-testid="verb-mark-back" className="en-sm-chip"
                    onClick={() => void markVerb(verb.lemma, currentMark, "")}>
                    {t("↩ В ОСНОВНОЙ")}
                  </button>
                ) : null}
                <button type="button" data-testid="verb-mark-known" aria-pressed={currentMark === "known"}
                  className={"en-sm-chip is-known-btn" + (currentMark === "known" ? " on" : "")}
                  onClick={() => void markVerb(verb.lemma, currentMark, currentMark === "known" ? "" : "known")}>
                  {t("✓ ЗНАЮ")}
                </button>
                <button type="button" data-testid="verb-mark-unknown" aria-pressed={currentMark === "unknown"}
                  className={"en-sm-chip is-unknown-btn" + (currentMark === "unknown" ? " on" : "")}
                  onClick={() => void markVerb(verb.lemma, currentMark, currentMark === "unknown" ? "" : "unknown")}>
                  {t("✕ НЕ ЗНАЮ")}
                </button>
                <button type="button" className={"en-sm-chip" + (word ? " on" : "")} data-verb-itself onClick={() => setSi(-1)}>
                  {t("🎤 САМ ГЛАГОЛ")}{card?.item?.wordBest ? ` · ${card.item.wordBest}%` : ""}
                </button>
                <button type="button" className="en-sm-chip" onClick={() => void deck.random().then(open)}>
                  {t("en_verbs_random")}
                </button>
                <button type="button" className={"en-sm-chip" + (showTr ? " on" : "")} onClick={() => setShowTr((x) => !x)}>
                  {t("en_verbs_tr")}
                </button>
                <button type="button" className="en-sm-chip" onClick={() => void openRef()}>
                  {t("Справочник")} (F2)
                </button>
                <button type="button" className="en-sm-chip" onClick={() => void openPortal()}>
                  {t("Портал 12 времён")} (O)
                </button>
              </div>
              <p className="muted en-verbs-info" data-testid="verb-info">
                {statusText} · {Math.floor(info?.pct ?? 0)}% · {fill("Изучено времён: {0}/12", doneForVerb)}
              </p>
            </header>
            <div className="en-verbs-work">
              <div className="en-verbs-tenses">
                {tenses.map((tn, idx) => {
                  const sc = scores[`${verb.lemma.toLowerCase()}:${tn.key}`];
                  const st = steps[idx]?.status ?? "not_started";
                  return (
                    <button key={tn.key} type="button" aria-pressed={idx === si}
                      className={`en-verbs-tense vs-${st}${idx === si ? " on" : ""}`} onClick={() => setSi(idx)}>
                      <span className="ens-code">
                        {String(idx + 1).padStart(2, "0")} · {tn.tense}
                        <i>{st === "mastered" ? "✓ " : st === "needs_review" ? "↻ " : ""}{sc != null ? `${sc}%` : ""}</i>
                      </span>
                      <span className="muted"><Tr text={tn.tense_ru} />{tn.hint ? <> · <Tr text={tn.hint} /></> : null}</span>
                      <b>{tn.en}</b>
                      {tn.example?.en ? (
                        <span className="muted">{tn.example.en}{trVisible && tn.example.ru ? <> — <Tr text={tn.example.ru} /></> : null}</span>
                      ) : trVisible && tn.ru ? <span className="muted">{tn.ru}</span> : null}
                    </button>
                  );
                })}
              </div>
              {say ? (
                <div className="en-verbs-check">
                  <p className="en-sc-sent">{fill("Произнесите: {0}", say)}</p>
                  <div className="bridge-actions">
                    <SpeakButton text={say} lang="en-US" rate={ttsRate} onDuck={onDuck} className="en-sm-chip" label={"🔊 " + t("voice")} />
                    {row ? (
                      <>
                        <button type="button" data-tense-mark="known" aria-pressed={steps[si]?.status === "mastered"}
                          className={"en-sm-chip is-known-btn" + (steps[si]?.status === "mastered" ? " on" : "")} onClick={() => tick("known")}>
                          ✓ {t("path_know")}
                        </button>
                        <button type="button" data-tense-mark="review" aria-pressed={steps[si]?.status === "needs_review"}
                          className={"en-sm-chip is-unknown-btn" + (steps[si]?.status === "needs_review" ? " on" : "")} onClick={() => tick("review")}>
                          ↻ {t("path_repeat")}
                        </button>
                      </>
                    ) : null}
                  </div>
                  <MicTransmit
                    expected={say}
                    mode={word ? "word" : "sentence"}
                    targetWord={verb.lemma}
                    onDuck={onDuck}
                    onResult={(score) => {
                      if (row) saveScore(verb.lemma, row.key, score);
                      else void record(verb.lemma, null, { score: Math.round(score) });
                      if (!passed(score) || tenses.length < 2) return;
                      const hereL = lemma;
                      const hereSi = si;
                      const to = nextTense();
                      scheduleAdvance(
                        () => setSi(to),
                        () => lemmaRef.current === hereL && siRef.current === hereSi,
                      );
                    }}
                  />
                  {row?.forms ? (
                    <dl className="en-verbs-persons">
                      {MODES.map(([m, label]) => (
                        <div key={m}>
                          <dt className="muted">{t(label)}</dt>
                          <dd>
                            {(row.forms?.[m] ?? []).map((x) => (
                              <button key={x} type="button" title={"🔊 " + t("voice")} onClick={() => speak(x)}>{x}</button>
                            ))}
                          </dd>
                        </div>
                      ))}
                    </dl>
                  ) : null}
                  <p className="muted en-verbs-keys">{t("F2 — справочник · O — портал · ↑/↓ — время · T — перевод")}</p>
                </div>
              ) : null}
            </div>
          </>
        ) : error ? null : (
          <p className="muted">{t("en_cefr_preparing")}</p>
        )}
      </div>

      {portalOpen && conj && (
        <VerbPortalOverlay
          data={conj}
          scores={scores}
          ttsRate={ttsRate}
          onDuck={onDuck}
          onScore={saveScore}
          onClose={() => setPortalOpen(false)}
        />
      )}
    </div>
  );
}
