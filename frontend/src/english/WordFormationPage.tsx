import { useEffect, useMemo, useState } from "react";
import { t } from "../i18n";
import MicTransmit from "./MicTransmit";
import SpeakButton from "./SpeakButton";
import Tr from "../i18n/lazyTr";

type Entry = {
  id: string;
  category: string;
  subkind?: string;
  base?: string;
  derived?: string;
  affix?: string;
  rule?: string;
  pos_base?: string;
  pos_derived?: string;
  base_ru?: string;
  meaning_ru?: string;
  level?: string;
  ipa?: string;
  example_en?: string;
  example_ru?: string;
  family?: string[];
  reps?: number;
  rep_target?: number;
  known?: boolean;
};

type Category = { id: string; title: string; icon?: string; desc?: string };

type Props = {
  onDuck?: (on: boolean) => void;
  ttsRate?: number;
};

const PAGE_SIZE = 30;
const LEVELS = ["A1", "A2", "B1", "B2", "C1", "C2"] as const;
const TARGETS = [5, 10, 15, 20] as const;

const DEFAULT_CATS: Category[] = [
  { id: "affix", title: "Аффиксация" },
  { id: "conversion", title: "Конверсия" },
  { id: "compound", title: "Словосложение" },
  { id: "family", title: "Семейства слов" },
];

/** t() с запасным текстом, если ключ ещё не переведён. */
function tr(key: string, fallback: string): string {
  const v = t(key);
  return v && v !== key ? v : fallback;
}

function titleFor(cat: Category): string {
  const key = `en_wf_cat_${cat.id}`;
  const v = t(key);
  return v && v !== key ? v : (cat.title || cat.id);
}

const SUBKIND_LABELS: Record<string, string> = {
  prefix: "Префиксы",
  suffix: "Суффиксы",
  "zero-derivation": "Нулевая конверсия",
  root: "Корень",
  derived: "Производные",
  related: "Связанные",
  base: "Основа",
};

function subkindTitle(subkind: string): string {
  if (SUBKIND_LABELS[subkind]) return SUBKIND_LABELS[subkind];
  return subkind.replace("+", " + ").replace("noun", "сущ.").replace("adjective", "прил.").replace("verb", "гл.");
}

function Meaning({ e }: { e: Entry }) {
  const baseRu = (e.base_ru || "").trim();
  const meaning = (e.meaning_ru || "").trim();
  if (baseRu && meaning && baseRu.toLowerCase() !== meaning.toLowerCase())
    return (
      <>
        <Tr text={baseRu} /> → <Tr text={meaning} />
      </>
    );
  return <Tr text={meaning || baseRu} />;
}

function targetText(e: Entry): string {
  return String(e.derived || e.base || "").trim();
}

/** Словоформула карточки как на десктопе: un- able → unable, agree ment → agreement, и т.д. */
function ExprParts({ e }: { e: Entry }) {
  const base = e.base || "";
  const derived = e.derived || "";
  const affix = e.affix || "";
  if (e.category === "conversion") {
    return (
      <>
        <span className="en-wf-derived">{derived}</span>
        {(e.pos_base || e.pos_derived) && (
          <span className="en-wf-pos">[{e.pos_base} → {e.pos_derived}]</span>
        )}
      </>
    );
  }
  if (e.category === "compound") {
    return (
      <>
        <span className="en-wf-base">{base}</span>
        <span className="en-wf-affix">+ {affix.replace(/^\+\s*/, "")}</span>
        <span className="en-wf-arrow">→</span>
        <span className="en-wf-derived">{derived}</span>
      </>
    );
  }
  if (e.category === "family") {
    return (
      <>
        <span className="en-wf-derived">{derived}</span>
        {affix && affix !== "(root)" && <span className="en-wf-affix">({affix})</span>}
      </>
    );
  }
  if (e.subkind === "prefix") {
    return (
      <>
        <span className="en-wf-affix">{affix}</span>
        <span className="en-wf-base">{base}</span>
        <span className="en-wf-arrow">→</span>
        <span className="en-wf-derived">{derived}</span>
      </>
    );
  }
  return (
    <>
      <span className="en-wf-base">{base}</span>
      <span className="en-wf-affix">{affix.replace(/-/g, "")}</span>
      <span className="en-wf-arrow">→</span>
      <span className="en-wf-derived">{derived}</span>
    </>
  );
}

export default function WordFormationPage({ onDuck, ttsRate = 1 }: Props) {
  const [items, setItems] = useState<Entry[]>([]);
  const [cats, setCats] = useState<Category[]>(DEFAULT_CATS);
  const [cat, setCat] = useState("affix");
  const [subkind, setSubkind] = useState<string>("");
  const [level, setLevel] = useState<string | null>(null);
  const [q, setQ] = useState("");
  const [activeId, setActiveId] = useState<string>("");
  const [hideRu, setHideRu] = useState(true);
  const [holdingId, setHoldingId] = useState<string | null>(null);
  const [menuOpen, setMenuOpen] = useState(() => typeof window === "undefined" || window.innerWidth > 900);
  const [shown, setShown] = useState(PAGE_SIZE);
  const [target, setTarget] = useState<number>(5);
  const [scores, setScores] = useState<Record<string, number>>({});
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  useEffect(() => {
    let dead = false;
    setBusy(true);
    setErr("");
    void (async () => {
      try {
        const r = await fetch("/api/english/word-formation", { credentials: "include" });
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        const j = (await r.json()) as { entries?: Entry[]; categories?: Category[]; rep_target?: number };
        if (dead) return;
        setItems(Array.isArray(j.entries) ? j.entries : []);
        if (Array.isArray(j.categories) && j.categories.length) setCats(j.categories);
        const tg = Number(j.rep_target);
        setTarget(tg === 10 || tg === 15 || tg === 20 ? tg : 5);
      } catch (e) {
        if (!dead) setErr(String(e));
      } finally {
        if (!dead) setBusy(false);
      }
    })();
    return () => {
      dead = true;
    };
  }, []);

  const subkinds = useMemo(() => {
    const m = new Map<string, number>();
    for (const e of items) {
      if (e.category !== cat) continue;
      const s = e.subkind || "other";
      m.set(s, (m.get(s) || 0) + 1);
    }
    return Array.from(m.entries());
  }, [items, cat]);

  const needle = q.trim().toLowerCase();
  const filtered = useMemo(() => {
    const qq = q.trim().toLowerCase();
    return items.filter((e) => {
      if (!qq) {
        if (e.category !== cat) return false;
        if (subkind && (e.subkind || "") !== subkind) return false;
      }
      if (level && (e.level || "") !== level) return false;
      if (!qq) return true;
      const hay = [e.base, e.derived, e.meaning_ru, e.base_ru, e.rule, e.affix, e.example_en, e.example_ru, ...(e.family || [])]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();
      return hay.includes(qq);
    });
  }, [items, cat, subkind, level, q]);

  useEffect(() => {
    setShown(PAGE_SIZE);
  }, [cat, subkind, level, q]);

  const visible = filtered.slice(0, shown);
  const active = visible.find((e) => e.id === activeId) || filtered.find((e) => e.id === activeId) || visible[0] || null;
  const currentCat = cats.find((c) => c.id === cat);

  async function toggleKnown(entry: Entry) {
    const next = !entry.known;
    setItems((prev) => prev.map((x) => (x.id === entry.id ? { ...x, known: next } : x)));
    try {
      const r = await fetch("/api/english/word-formation/known", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ entry_id: entry.id, known: next }),
      });
      if (!r.ok) throw new Error(String(r.status));
    } catch {
      setItems((prev) => prev.map((x) => (x.id === entry.id ? { ...x, known: !next } : x)));
    }
  }

  async function recordRep(entry: Entry, score: number) {
    try {
      const r = await fetch("/api/english/word-formation/rep", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ entry_id: entry.id, score }),
      });
      if (!r.ok) return;
      const j = (await r.json()) as { reps?: number; counted?: boolean };
      if (typeof j.reps === "number") {
        setItems((prev) => prev.map((x) => (x.id === entry.id ? { ...x, reps: j.reps } : x)));
      }
    } catch {
      /* ignore */
    }
  }

  async function changeTarget(next: number) {
    const prev = target;
    setTarget(next);
    try {
      const r = await fetch("/api/english/word-formation/target", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ target: next }),
      });
      if (!r.ok) throw new Error(String(r.status));
    } catch {
      setTarget(prev);
    }
  }

  const releaseHint = (id: string) => setHoldingId((cur) => (cur === id ? null : cur));

  const catName = titleFor(currentCat || { id: cat, title: cat });
  const subName = subkind ? subkindTitle(subkind) : "Все подтипы";
  const ruleHint = needle
    ? "Поиск по базе, производному слову, переводу, правилу и примерам."
    : (filtered[0]?.rule || visible[0]?.rule || "");

  return (
    <div className={"en-wf" + (menuOpen ? "" : " is-menu-closed")} data-testid="wf-page">
      <div className="en-wf-toolbar">
        <button
          type="button"
          className={"hud-btn" + (menuOpen ? " on" : "")}
          data-wf-menu
          aria-pressed={menuOpen}
          onClick={() => setMenuOpen((o) => !o)}
        >
          ☰ {tr("en_wf_categories", "Категории")}
        </button>
        <h3 className="en-wf-title">{tr("en_word_formation", "Словообразование")}</h3>
        <span className="en-wf-cat-title">{needle ? "" : catName}</span>
        <div className="en-wf-toolbar-right">
          <div className="en-wf-rep-targets" role="group" aria-label="Повторы">
            <span className="muted en-wf-rep-label">Повторы:</span>
            {TARGETS.map((n) => (
              <button
                key={n}
                type="button"
                className={"hud-btn" + (target === n ? " amber" : "")}
                data-wf-rep-target={n}
                aria-pressed={target === n}
                onClick={() => void changeTarget(n)}
              >
                {n}
              </button>
            ))}
          </div>
          <label className="en-wf-hide-ru">
            <input
              type="checkbox"
              data-wf-hide-ru
              checked={hideRu}
              onChange={(e) => setHideRu(e.target.checked)}
            />
            <span>{tr("en_phrasal_hide_ru", "Скрыть перевод")}</span>
          </label>
        </div>
      </div>

      <div className="en-wf-search-row">
        <input
          className="en-sm-search en-wf-search"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder={tr("en_phrasal_search", "Поиск")}
          aria-label={tr("en_phrasal_search", "Поиск")}
        />
        <div className="en-wf-levels" role="group" aria-label="Уровень">
          <button
            type="button"
            className={"hud-btn" + (level === null ? " on" : "")}
            data-wf-level="all"
            onClick={() => setLevel(null)}
          >
            Все
          </button>
          {LEVELS.map((lv) => (
            <button
              key={lv}
              type="button"
              className={"hud-btn" + (level === lv ? " on" : "")}
              data-wf-level={lv}
              onClick={() => setLevel(lv)}
            >
              {lv}
            </button>
          ))}
        </div>
      </div>

      <div className="en-wf-body">
        <aside className="en-wf-left">
          <div className="en-wf-left-head">{tr("en_wf_categories", "Категории")}</div>
          <div className="en-wf-cat-panel">
            {cats.map((c) => (
              <button
                key={c.id}
                type="button"
                className={"hud-btn en-wf-cat-btn" + (cat === c.id ? " on" : "")}
                data-wf-cat={c.id}
                aria-pressed={cat === c.id}
                onClick={() => {
                  setCat(c.id);
                  setSubkind("");
                  setActiveId("");
                }}
              >
                {titleFor(c)}
              </button>
            ))}
          </div>
          <div className="en-wf-subkind-label">Подтип:</div>
          <div className="en-wf-subkinds">
            <button
              type="button"
              className={"hud-btn en-wf-subkind-btn" + (subkind === "" ? " on" : "")}
              data-wf-subkind="all"
              onClick={() => {
                setSubkind("");
                setActiveId("");
              }}
            >
              Все
            </button>
            {subkinds.map(([sk, n]) => (
              <button
                key={sk}
                type="button"
                className={"hud-btn en-wf-subkind-btn" + (subkind === sk ? " on" : "")}
                data-wf-subkind={sk}
                onClick={() => {
                  setSubkind(sk);
                  setActiveId("");
                }}
              >
                {subkindTitle(sk)} <span className="muted">{n}</span>
              </button>
            ))}
          </div>
        </aside>

        <section className="en-wf-right">
          <div className="en-wf-head">
            <div className="en-wf-head-title">{needle ? `${tr("en_phrasal_search", "Поиск")}: ${q.trim()}` : `${catName} — ${subName}`}</div>
            <div className="en-wf-count muted">Показано: {visible.length} из {filtered.length}</div>
            <div className="en-wf-head-rule">{ruleHint}</div>
          </div>

          <div className="en-wf-list">
            {err ? <p className="muted">Не удалось загрузить словообразование ({err})</p> : null}
            {busy ? <p className="muted">…</p> : null}
            {!busy && !err && visible.length === 0 ? <p className="muted">Ничего не найдено</p> : null}

            {visible.map((e) => {
              const isActive = active?.id === e.id;
              const holding = holdingId === e.id;
              const revealed = !hideRu || holding;
              const reps = Number(e.reps || 0);
              const tgt = target;
              const done = reps >= tgt;
              const best = scores[e.id];
              return (
                <article
                  key={e.id}
                  className={"en-wf-card" + (isActive ? " is-active" : "") + (e.known ? " is-known" : "")}
                  data-wf-entry={e.id}
                  data-wf-active={isActive ? "1" : undefined}
                  onClick={() => setActiveId(e.id)}
                >
                  <div className="en-wf-card-head">
                    <div className="en-wf-word-expr">
                      <ExprParts e={e} />
                      {e.level && <span className="en-wf-level">{e.level}</span>}
                      {e.ipa && <span className="en-wf-ipa">/{String(e.ipa).replace(/^\/|\/$/g, "")}/</span>}
                      {best != null && (
                        <span className={"en-wf-score" + (best >= 80 ? " ok" : best >= 60 ? " mid" : " low")}>
                          {best}%
                        </span>
                      )}
                    </div>
                    <div className="en-wf-card-actions">
                      <button
                        type="button"
                        className={"hud-btn en-sm-chip" + (isActive ? " on" : "")}
                        data-wf-mic={e.id}
                        aria-pressed={isActive}
                        title="Проверить произношение (нижняя панель)"
                        onClick={(ev) => {
                          ev.stopPropagation();
                          setActiveId(e.id);
                        }}
                      >
                        🎤
                      </button>
                      <label
                        className={"en-wf-know-label" + (e.known ? " is-known" : "")}
                        onClick={(ev) => ev.stopPropagation()}
                      >
                        <input
                          type="checkbox"
                          data-wf-known={e.id}
                          checked={!!e.known}
                          onChange={() => void toggleKnown(e)}
                        />
                        <span>Знаю</span>
                      </label>
                      <span
                        className={"en-wf-rep-badge" + (done ? " is-done" : reps > 0 ? " is-progress" : "")}
                        data-wf-rep={e.id}
                        title="Качественные повторения (>80%)"
                      >
                        {done ? "✓ " : ""}{reps}/{tgt}
                      </span>
                      <button
                        type="button"
                        className={"hud-btn en-sm-chip en-wf-hint-btn" + (holding ? " amber" : "")}
                        data-wf-hint={e.id}
                        aria-pressed={holding}
                        title="Удерживать для подсказки"
                        onPointerDown={(ev) => {
                          ev.stopPropagation();
                          setHoldingId(e.id);
                        }}
                        onPointerUp={(ev) => {
                          ev.stopPropagation();
                          releaseHint(e.id);
                        }}
                        onPointerLeave={() => releaseHint(e.id)}
                        onPointerCancel={() => releaseHint(e.id)}
                        onKeyDown={(ev) => {
                          if (ev.key === " " || ev.key === "Enter") {
                            ev.preventDefault();
                            setHoldingId(e.id);
                          }
                        }}
                        onKeyUp={(ev) => {
                          if (ev.key === " " || ev.key === "Enter") {
                            ev.preventDefault();
                            releaseHint(e.id);
                          }
                        }}
                      >
                        👁
                      </button>
                      <span className="en-wf-speak" onClick={(ev) => ev.stopPropagation()}>
                        <SpeakButton
                          text={targetText(e)}
                          lang="en-US"
                          rate={ttsRate}
                          onDuck={onDuck}
                          className="hud-btn en-sm-chip"
                          label="▶"
                        />
                      </span>
                    </div>
                  </div>

                  <div className={"en-wf-meaning" + (revealed ? "" : " is-hidden")}><Meaning e={e} /></div>
                  {e.rule && <div className="en-wf-rule">{e.rule}</div>}

                  {(e.example_ru || e.example_en) && (
                    <div className="en-wf-example-row">
                      <div className="en-wf-example-text">
                        {e.example_ru && <div className="en-wf-ex-ru"><Tr text={e.example_ru} /></div>}
                        {e.example_en && (
                          <div className={"en-wf-ex-en" + (revealed ? "" : " is-hidden")}>{e.example_en}</div>
                        )}
                      </div>
                      {e.example_en && (
                        <span className="en-wf-speak" onClick={(ev) => ev.stopPropagation()}>
                          <SpeakButton
                            text={e.example_en}
                            lang="en-US"
                            rate={ttsRate}
                            onDuck={onDuck}
                            className="hud-btn en-sm-chip"
                            label="▶"
                          />
                        </span>
                      )}
                    </div>
                  )}
                </article>
              );
            })}

            {shown < filtered.length ? (
              <div className="en-wf-more">
                <button type="button" className="hud-btn on" onClick={() => setShown((n) => n + PAGE_SIZE)}>
                  Показать ещё ({Math.min(PAGE_SIZE, filtered.length - shown)})
                </button>
              </div>
            ) : null}
          </div>

          {/* Нижняя панель проверки произношения — как SpeechCheck на десктопе */}
          <div
            className="en-wf-bottom-mic"
            data-wf-bottom-mic
            data-wf-bottom-active={active?.id ?? ""}
            data-wf-bottom-expected={active ? targetText(active) : ""}
          >
            <div className="en-wf-bottom-info">
              <span className="en-wf-bottom-icon" aria-hidden>🎤</span>
              {active ? (
                <>
                  <span className="en-wf-bottom-word" data-wf-bottom-word>{targetText(active)}</span>
                  <span className="muted en-wf-bottom-target">Произнесите: {targetText(active)}</span>
                  {scores[active.id] != null && (
                    <span
                      className={
                        "en-wf-score" +
                        (scores[active.id] >= 80 ? " ok" : scores[active.id] >= 60 ? " mid" : " low")
                      }
                      data-wf-bottom-score
                    >
                      {scores[active.id]}%
                    </span>
                  )}
                  <span
                    className={
                      "en-wf-rep-badge" +
                      (Number(active.reps || 0) >= target ? " is-done" : Number(active.reps || 0) > 0 ? " is-progress" : "")
                    }
                    data-wf-bottom-rep
                  >
                    {Number(active.reps || 0) >= target ? "✓ " : ""}{Number(active.reps || 0)}/{target}
                  </span>
                </>
              ) : (
                <span className="muted">Выберите карточку и потренируйте произношение производного слова.</span>
              )}
            </div>
            {active && (
              <MicTransmit
                key={active.id}
                expected={targetText(active)}
                targetWord={targetText(active)}
                mode="word"
                onDuck={onDuck}
                onResult={(score) => {
                  const id = active.id;
                  setScores((prev) => ({ ...prev, [id]: Math.max(prev[id] ?? 0, score) }));
                  void recordRep(active, score);
                }}
              />
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
