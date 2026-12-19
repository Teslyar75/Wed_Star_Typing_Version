import { useEffect, useMemo, useState } from "react";
import { t } from "../i18n";
import MicTransmit from "./MicTransmit";
import SpeakButton from "./SpeakButton";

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

function titleFor(cat: Category): string {
  const key = `en_wf_cat_${cat.id}`;
  const v = t(key);
  return v === key ? (cat.title || cat.id) : v;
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

export default function WordFormationPage({ onDuck, ttsRate = 1 }: Props) {
  const [items, setItems] = useState<Entry[]>([]);
  const [cats, setCats] = useState<Category[]>([
    { id: "affix", title: "Аффиксация" },
    { id: "conversion", title: "Конверсия" },
    { id: "compound", title: "Словосложение" },
    { id: "family", title: "Семейства слов" },
  ]);
  const [cat, setCat] = useState("affix");
  const [subkind, setSubkind] = useState<string>("");
  const [level, setLevel] = useState<string>("");
  const [q, setQ] = useState("");
  const [activeId, setActiveId] = useState<string>("");
  const [showRu, setShowRu] = useState(true);
  const [shown, setShown] = useState(PAGE_SIZE);
  const [target, setTarget] = useState<number>(5);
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
        setItems(j.entries || []);
        setCats(j.categories || []);
        setTarget(Number(j.rep_target) || 5);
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
    return Array.from(m.entries()).sort((a, b) => b[1] - a[1]);
  }, [items, cat]);

  const filtered = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return items.filter((e) => {
      if (!needle && e.category !== cat) return false;
      if (!needle && subkind && (e.subkind || "") !== subkind) return false;
      if (level && (e.level || "") !== level) return false;
      if (!needle) return true;
      const hay = [e.base, e.derived, e.meaning_ru, e.base_ru, e.rule, e.affix, e.example_en, e.example_ru, ...(e.family || [])]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();
      return hay.includes(needle);
    });
  }, [items, cat, subkind, level, q]);

  useEffect(() => {
    setShown(PAGE_SIZE);
  }, [cat, subkind, level, q]);

  const visible = filtered.slice(0, shown);
  const active = visible.find((e) => e.id === activeId) || filtered.find((e) => e.id === activeId) || visible[0] || null;

  async function toggleKnown(entry: Entry) {
    const next = !entry.known;
    setItems((prev) => prev.map((x) => (x.id === entry.id ? { ...x, known: next } : x)));
    try {
      await fetch("/api/english/word-formation/known", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ entry_id: entry.id, known: next }),
      });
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
    setTarget(next);
    try {
      await fetch("/api/english/word-formation/target", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ target: next }),
      });
    } catch {
      /* ignore */
    }
  }

  const currentCat = cats.find((c) => c.id === cat);

  return (
    <div className="en-wf">
      {/* Left sidebar - desktop style */}
      <div className="en-wf-left">
        <div className="en-wf-cat-panel">
          {cats.map((c) => (
            <button
              key={c.id}
              type="button"
              className={`en-wf-cat-btn ${cat === c.id ? "en-wf-cat-btn-active" : ""}`}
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
        <div className="en-wf-subkinds">
          <button type="button" className={"en-sm-chip" + (subkind === "" ? " on" : "")} onClick={() => setSubkind("")}>
            {t("all") === "all" ? "Все" : t("all")}
          </button>
          {subkinds.map(([sk, n]) => (
            <button key={sk} type="button" className={"en-sm-chip" + (subkind === sk ? " on" : "")} onClick={() => setSubkind(sk)}>
              {subkindTitle(sk)} <span className="muted">({n})</span>
            </button>
          ))}
        </div>
      </div>

      {/* Right main content area */}
      <div className="en-wf-right">
        <div className="en-wf-toolbar">
          <div className="en-wf-toolbar-left">
            <div className="en-wf-section-heading">
              {titleFor(currentCat || { id: cat, title: cat })}
              <small>{subkind ? subkindTitle(subkind) : "Все подтипы"}</small>
            </div>
          </div>
          <div className="en-wf-toolbar-right">
            <div className="en-wf-pill-group">
              <span className="muted">Повторы:</span>
              {TARGETS.map((n) => (
                <button key={n} type="button" className={"en-wf-pill-btn" + (target === n ? " active" : "")} onClick={() => void changeTarget(n)}>
                  {n}
                </button>
              ))}
            </div>
            <div className="en-wf-pill-group">
              <button type="button" className={"en-wf-pill-btn" + (level === "" ? " active" : "")} onClick={() => setLevel("")}>
                Все
              </button>
              {LEVELS.map((lv) => (
                <button key={lv} type="button" className={"en-wf-pill-btn" + (level === lv ? " active" : "")} onClick={() => setLevel(lv)}>
                  {lv}
                </button>
              ))}
            </div>
            <label className="en-wf-toggle">
              <input type="checkbox" checked={!showRu} onChange={(e) => setShowRu(!e.target.checked)} />
              Скрыть перевод
            </label>
          </div>
        </div>

        <div className="en-wf-filters">
          <input className="en-scan-input" value={q} onChange={(e) => setQ(e.target.value)} placeholder={t("en_search_word") || "СКАНИРОВАТЬ СЛ..."} />
          <div className="en-wf-subkinds">
            <button type="button" className={"en-sm-chip" + (subkind === "" ? " on" : "")} onClick={() => setSubkind("")}>
              {t("all") === "all" ? "Все" : t("all")}
            </button>
            {subkinds.map(([sk, n]) => (
              <button key={sk} type="button" className={"en-sm-chip" + (subkind === sk ? " on" : "")} onClick={() => setSubkind(sk)}>
                {subkindTitle(sk)} <span className="muted">({n})</span>
              </button>
            ))}
          </div>
        </div>

        <div className="en-wf-head muted">
          <span>Показано: {visible.length} из {filtered.length}</span>
          {active && active.rule && <span className="en-wf-formula">{active.rule}</span>}
        </div>

        {err ? <p className="muted">{err}</p> : null}
        {busy ? <p className="muted">...</p> : null}

        <div className="en-wf-list">
          {visible.map((e) => {
            const isActive = active?.id === e.id;
            const reps = Number(e.reps || 0);
            const tgt = Number(e.rep_target || target || 5);
            const meaning = e.base_ru && e.meaning_ru && e.base_ru.toLowerCase() !== e.meaning_ru.toLowerCase() ? `${e.base_ru} → ${e.meaning_ru}` : (e.meaning_ru || e.base_ru || "");
            return (
              <article key={e.id} className={"en-wf-card" + (isActive ? " active" : "") + (e.known ? " is-known" : "")} onClick={() => setActiveId(e.id)}>
                <div className="en-wf-card-top">
                  <div className="en-wf-word-expr">
                    {e.affix && <span className="en-wf-affix">{e.affix}</span>}
                    {e.base && <span className="en-wf-base">{e.base}</span>}
                    {(e.affix || e.base) && <span className="en-wf-arrow">→</span>}
                    {e.derived && <span className="en-wf-derived">{e.derived}</span>}
                    {e.level && <span className="en-wf-cefr">{e.level}</span>}
                    {e.ipa && <span className="en-wf-ipa">/{String(e.ipa).replace(/^\/|\/$/g, "")}/</span>}
                  </div>
                  <div className="en-wf-card-actions">
                    <button className="en-wf-icon-btn" title="Микрофон">🎤</button>
                    <label className="en-wf-know-label">
                      <input type="checkbox" checked={!!e.known} onChange={(ev) => { ev.stopPropagation(); void toggleKnown(e); }} />
                      Знаю
                    </label>
                    <span className="en-wf-count-pill">{reps}/{tgt}</span>
                    <button className="en-wf-icon-btn" title="Склад">◎</button>
                    <SpeakButton text={String(e.derived || e.base || "")} rate={ttsRate} onDuck={onDuck} className="en-wf-icon-btn" label="▶" />
                  </div>
                </div>
                <div className="en-wf-card-body">
                  {e.rule && <div className="en-wf-formula">{e.rule}</div>}
                  <div className="en-wf-example-row">
                    <span className={"en-wf-translation" + (!showRu && !isActive ? " hidden" : "")}>{e.example_ru || meaning}</span>
                    {e.example_en && <button className="en-wf-icon-btn" title="Озвучить пример">▶</button>}
                  </div>
                </div>
                {isActive && (
                  <div className="en-wf-mic" onClick={(ev) => ev.stopPropagation()}>
                    <MicTransmit
                      expected={String(e.derived || e.base || "")}
                      targetWord={String(e.derived || e.base || "")}
                      mode="word"
                      onDuck={onDuck}
                      onResult={(score) => { void recordRep(e, score); }}
                    />
                  </div>
                )}
              </article>
            );
          })}
        </div>

        {shown < filtered.length ? (
          <div className="en-wf-more">
            <button type="button" className="hud-btn cyan" onClick={() => setShown((n) => n + PAGE_SIZE)}>
              {(t("show_more") === "show_more" ? "Show more" : t("show_more")) + ` (${Math.min(PAGE_SIZE, filtered.length - shown)})`}
            </button>
          </div>
        ) : null}
      </div>
    </div>
  );
}