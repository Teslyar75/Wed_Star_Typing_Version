/** Новое задание: материал, срок, кому. */
import { useEffect, useState } from "react";
import { LANGS, T, api, langName, today, why, type Kind as Work, type Lang, type Pick, type Table } from "./api";
import { tt } from "./texts";

type Kind = "word" | "grammar" | "verb" | "list";
const LEVELS = ["", "A1", "A2", "B1", "B2", "C1", "C2"];

export default function AssignForm({ table, onDone, onCancel }: { table: Table; onDone: (n: number) => void; onCancel: () => void }) {
  const [title, setTitle] = useState("");
  const [note, setNote] = useState("");
  const [lang, setLang] = useState<Lang>("en");
  const [deadline, setDeadline] = useState(today(7));
  const [goal, setGoal] = useState(2);
  const [work, setWork] = useState<Work>("homework");
  const [who, setWho] = useState<number[]>([]);
  const [chosen, setChosen] = useState<Pick[]>([]);
  const [kind, setKind] = useState<Kind>("word");
  const [q, setQ] = useState("");
  const [level, setLevel] = useState("");
  const [found, setFound] = useState<{ total: number; items: Pick[] } | null>(null);
  const [list, setList] = useState("");
  const [missing, setMissing] = useState<string[]>([]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const id = (x: Pick) => `${x.type}:${x.word_id ?? x.source_id}`;
  const url = (offset: number) => `${T}pick?${new URLSearchParams({ lang, kind, q: q.trim(), level, offset: String(offset) })}`;
  useEffect(() => {
    if (kind === "list") return;
    let live = true;
    const timer = window.setTimeout(() => {
      api<{ total: number; items: Pick[] }>(url(0))
        .then((r) => live && (setFound(r), setError("")))
        .catch((e: unknown) => live && setError(why(e)));
    }, 250);
    return () => {
      live = false;
      clearTimeout(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lang, kind, q, level]);

  const add = (more: Pick[]) =>
    setChosen((old) => [...old, ...more.filter((x) => !old.some((y) => id(y) === id(x)))].slice(0, 50));
  const changeLang = (code: Lang) => {
    setLang(code);
    setChosen([]);                                    // слова другого языка в этом задании не нужны
    setFound(null);
    if (code !== "en" && kind === "verb") setKind("word");
  };
  const addList = async () => {
    try {
      const r = await api<{ items: Pick[]; missing: string[] }>(T + "pick", {
        lang, words: list.split(/[\n,;]+/).map((w) => w.trim()).filter(Boolean).slice(0, 100) });
      add(r.items);
      setMissing(r.missing);
      setList(r.missing.join("\n"));
      setError("");
    } catch (e) {
      setError(why(e));
    }
  };
  const give = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const r = await api<{ tasks: number }>(`${T}groups/${table.id}/assign`, {
        title: title.trim(), note: note.trim(), lang, deadline, goal, kind: work, student_ids: who,
        items: chosen.map(({ translation, ...x }) => ({ ...x, detail: translation })) });
      onDone(r.tasks);
    } catch (err) {
      setError(why(err));
      setBusy(false);
    }
  };

  return (
    <form className="inst-panel ach-section tch-assign" onSubmit={give} data-tch="assign">
      <h3>{tt("assign")}</h3>
      <div className="tch-tabs" role="group" aria-label={tt("kind_f")}>
        {(["homework", "check"] as const).map((k) => (
          <button key={k} type="button" aria-pressed={work === k} className={`hud-btn ${work === k ? "amber" : ""}`} onClick={() => setWork(k)}>
            {tt(`kind_${k}`)}
          </button>
        ))}
      </div>
      {work === "check" ? <p className="muted">{tt("check_about")}</p> : null}
      <div className="acc-row">
        <label className="acc-inline tch-wide">
          {tt("title_f")}
          <input name="title" required maxLength={120} value={title} onChange={(e) => setTitle(e.target.value)} />
        </label>
        <label className="acc-inline">
          {tt("deadline_f")}
          <input name="deadline" type="date" min={today()} value={deadline} onChange={(e) => setDeadline(e.target.value)} />
        </label>
        <label className="acc-inline">
          {tt("lang_f")}
          <select name="lang" value={lang} onChange={(e) => changeLang(e.target.value as Lang)}>
            {LANGS.map((x) => (
              <option key={x} value={x}>{langName(x)}</option>
            ))}
          </select>
        </label>
        {work === "check" ? null : <label className="acc-inline">
          {tt("goal_f")}
          <input name="goal" type="number" min={1} max={20} value={goal} onChange={(e) => setGoal(Math.max(1, Math.min(20, Number(e.target.value) || 1)))} />
        </label>}
      </div>
      <label className="acc-inline">
        {tt("note_f")}
        <textarea name="note" rows={2} maxLength={400} value={note} onChange={(e) => setNote(e.target.value)} />
      </label>

      <div className="tch-tabs" role="group">
        {([["word", "words"], ["grammar", "lessons"], ...(lang === "en" ? [["verb", "verbs"]] : []), ["list", "own_list"]] as [Kind, string][]).map(([k, label]) => (
          <button key={k} type="button" aria-pressed={kind === k} className={`hud-btn ${kind === k ? "amber" : ""}`}
            onClick={() => { setKind(k); setFound(null); }}>
            {tt(label)}
          </button>
        ))}
      </div>
      {kind === "list" ? (
        <div>
          <label className="acc-inline">
            {tt("list_about")}
            <textarea name="list" rows={5} lang={lang} value={list} onChange={(e) => setList(e.target.value)} />
          </label>
          {missing.length ? <p className="acc-bad">{tt("missing", missing.join(", "))}</p> : null}
          <button type="button" className="hud-btn" disabled={!list.trim()} onClick={() => void addList()}>
            {tt("add_list")}
          </button>
        </div>
      ) : (
        <>
          <div className="acc-row">
            <label className="acc-inline tch-wide">
              {tt("find")}
              <input name="q" type="search" maxLength={64} value={q} onChange={(e) => setQ(e.target.value)} />
            </label>
            <label className="acc-inline">
              {tt("level")}
              <select name="level" value={level} onChange={(e) => setLevel(e.target.value)}>
                {LEVELS.map((x) => (
                  <option key={x} value={x}>{x || tt("any")}</option>
                ))}
              </select>
            </label>
          </div>
          <ul className="tch-pick" aria-busy={!found}>
            {found?.items.map((x) => {
              const on = chosen.some((y) => id(y) === id(x));
              return (
                <li key={id(x)}>
                  <label>
                    <input type="checkbox" checked={on}
                      onChange={() => (on ? setChosen(chosen.filter((y) => id(y) !== id(x))) : add([x]))} />
                    <span><strong>{x.label}</strong> <span className="muted">{x.translation}</span></span>
                  </label>
                </li>
              );
            })}
          </ul>
          {found && !found.items.length ? <p className="muted">{tt("nothing")}</p> : null}
          {found && found.items.length < found.total ? (
            <button type="button" className="hud-btn" onClick={() =>
              void api<{ total: number; items: Pick[] }>(url(found.items.length))
                .then((r) => setFound({ total: r.total, items: [...found.items, ...r.items] })).catch((e: unknown) => setError(why(e)))}>
              {tt("more")}
            </button>
          ) : null}
        </>
      )}

      <h4>{chosen.length ? tt("chosen", chosen.length) : tt("chosen_none")}</h4>
      <ul className="tch-chips">
        {chosen.map((x) => (
          <li key={id(x)}>
            <button type="button" className="hud-btn" aria-label={tt("remove", x.label)} title={tt("remove", x.label)}
              onClick={() => setChosen(chosen.filter((y) => y !== x))}>
              {x.label} ✕
            </button>
          </li>
        ))}
      </ul>

      <fieldset className="tch-who">
        <legend>{tt("who")}</legend>
        <label>
          <input type="checkbox" checked={!who.length} onChange={() => setWho([])} /> {tt("whole_group")}
        </label>
        {table.students.map((s) => (
          <label key={s.id}>
            <input type="checkbox" checked={who.includes(s.id)}
              onChange={() => setWho(who.includes(s.id) ? who.filter((x) => x !== s.id) : [...who, s.id])} /> {s.name}
          </label>
        ))}
        {who.length ? null : <p className="muted">{tt("newcomers")}</p>}
      </fieldset>
      {error ? <p role="alert" className="acc-bad">{error}</p> : null}
      <div className="acc-row">
        <button type="submit" className="hud-btn amber" disabled={busy || !chosen.length || !title.trim()}>{tt("give")}</button>
        <button type="button" className="hud-btn" onClick={onCancel}>{tt("cancel")}</button>
      </div>
    </form>
  );
}
