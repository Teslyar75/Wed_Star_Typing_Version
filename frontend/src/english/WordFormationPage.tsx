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

export default function WordFormationPage({ onDuck, ttsRate = 1 }: Props) {
  const [items, setItems] = useState<Entry[]>([]);
  const [cats, setCats] = useState<Category[]>([]);
  const [cat, setCat] = useState("affix");
  const [subkind, setSubkind] = useState<string>("");
  const [level, setLevel] = useState<string>("");
  const [q, setQ] = useState("");
  const [activeId, setActiveId] = useState<string>("");
  const [showRu, setShowRu] = useState(false);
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
    return Array.from(m.entries());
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
      <div className="en-wf-top">
        <div className="en-wf-cats">
          {(cats.length ? cats : [{ id: "affix", title: "Affixes" }, { id: "conversion", title: "Conversion" }, { id: "compound", title: "Compounds" }, { id: "family", title: "Families" }]).map((c) => (
            <button key={c.id} type="button" className={"hud-btn" + (cat === c.id ? " amber" : "")} onClick={() => { setCat(c.id); setSubkind(""); setActiveId(""); }}>
              {titleFor(c)}
            </button>
          ))}
        </div>
        <label className="en-wf-toggle muted">
          <input type="checkbox" checked={showRu} onChange={(e) => setShowRu(e.target.checked)} /> {t("en_show_translation") === "en_show_translation" ? "Show translation" : t("en_show_translation")}
        </label>
      </div>

      <div className="en-wf-filters">
        <input className="en-scan-input" value={q} onChange={(e) => setQ(e.target.value)} placeholder={t("en_search_word") || "Search"} />
        <div className="en-wf-levels">
          <button type="button" className={"hud-btn" + (level === "" ? " cyan" : "")} onClick={() => setLevel("")}>{t("all") === "all" ? "All" : t("all")}</button>
          {LEVELS.map((lv) => (
            <button key={lv} type="button" className={"hud-btn" + (level === lv ? " cyan" : "")} onClick={() => setLevel(lv)}>{lv}</button>
          ))}
        </div>
        <div className="en-wf-targets muted">
          <span>{t("en_reps") === "en_reps" ? "Reps" : t("en_reps")}:</span>
          {TARGETS.map((n) => (
            <button key={n} type="button" className={"hud-btn" + (target === n ? " amber" : "")} onClick={() => void changeTarget(n)}>{n}</button>
          ))}
        </div>
      </div>

      <div className="en-wf-subkinds">
        <button type="button" className={"en-sm-chip" + (subkind === "" ? " on" : "")} onClick={() => setSubkind("")}>{t("all") === "all" ? "All" : t("all")}</button>
        {subkinds.map(([sk, n]) => (
          <button key={sk} type="button" className={"en-sm-chip" + (subkind === sk ? " on" : "")} onClick={() => setSubkind(sk)}>
            {sk} <span className="muted">({n})</span>
          </button>
        ))}
      </div>

      <div className="en-wf-head muted">
        <span>{currentCat?.desc || ""}</span>
        <span>{visible.length} / {filtered.length}</span>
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
            <article key={e.id} className={"inst-panel en-wf-card" + (isActive ? " tone-cyan" : "") + (e.known ? " is-known" : "")} onClick={() => setActiveId(e.id)}>
              <div className="en-wf-card-top">
                <div className="en-wf-main">
                  <strong className="en-wf-derived">{e.derived}</strong>
                  <span className="muted">{e.base && e.base !== e.derived ? `${e.base} ` : ""}{e.affix || ""}</span>
                  <span className="en-wf-pos muted">{e.pos_base || ""}{e.pos_base || e.pos_derived ? " → " : ""}{e.pos_derived || ""}</span>
                </div>
                <div className="en-wf-meta">
                  <span className="muted">{e.level || ""}</span>
                  <button type="button" className={"hud-btn" + (e.known ? " green" : "")} onClick={(ev) => { ev.stopPropagation(); void toggleKnown(e); }}>
                    {e.known ? "✓ " : ""}{t("en_know_word") === "en_know_word" ? "Know" : t("en_know_word")}
                  </button>
                </div>
              </div>
              <div className="en-wf-rule muted">{e.rule || ""}</div>
              <div className="en-wf-meaning">{showRu || isActive ? meaning : <span className="muted">…</span>}</div>
              {e.ipa ? <div className="en-wf-ipa muted">/{String(e.ipa).replace(/^\/|\/$/g, "")}/</div> : null}
              {e.example_en ? (
                <div className="en-wf-ex">
                  <div className="en-wf-ex-en">{e.example_en}</div>
                  {(showRu || isActive) && e.example_ru ? <div className="muted">{e.example_ru}</div> : null}
                </div>
              ) : null}
              <div className="en-wf-actions">
                <SpeakButton text={String(e.derived || e.base || "")} rate={ttsRate} onDuck={onDuck} className="hud-btn" label="▶" />
                <span className={reps >= tgt ? "en-wf-rep done" : "en-wf-rep muted"}>{reps >= tgt ? "✓ " : ""}{reps}/{tgt}</span>
                {isActive ? (
                  <div className="en-wf-mic" onClick={(ev) => ev.stopPropagation()}>
                    <MicTransmit
                      expected={String(e.derived || e.base || "")}
                      targetWord={String(e.derived || e.base || "")}
                      mode="word"
                      onDuck={onDuck}
                      onResult={(score) => { void recordRep(e, score); }}
                    />
                  </div>
                ) : <span className="muted">{t("en_pronounce") === "en_pronounce" ? "Click card to practice" : t("en_pronounce")}</span>}
              </div>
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
  );
}
