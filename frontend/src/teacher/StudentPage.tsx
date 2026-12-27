/** Страница ученика и одно его задание: недели, трудное, история, принять или вернуть. */
import { useCallback, useEffect, useState } from "react";
import { T, api, day, langName, minutes, moment, today, why, type Detail, type Report } from "./api";
import { StateMark } from "./TaskBoard";
import { tt } from "./texts";

const SECTION: Record<string, string> = {
  typing: "typing", speaking: "speaking", speech: "speaking", review: "words", warehouse: "words", practice: "words",
  phrasal: "words", formation: "words", verbs: "words", word: "words", grammar: "grammar", speedread: "reading",
  reading: "reading", book: "reading", drills: "drills", path: "drills",
  dictation: "drills", gender: "drills", sounds: "drills", meaning: "drills", shadow: "speaking",
};

export function Received({ done, got }: { done: string; got: string }) {
  if (!done) return null;
  const far = Math.abs(Date.parse(got) - Date.parse(done)) > 10 * 60_000;
  return (
    <span className="muted">
      {tt("done_at", moment(done))}
      {far ? `. ${tt("received", moment(got))}` : ""}
    </span>
  );
}

export function TaskDetail({ id, onBack }: { id: number; onBack: () => void }) {
  const [task, setTask] = useState<Detail | null>(null);
  const [back, setBack] = useState(false);
  const [note, setNote] = useState("");
  const [deadline, setDeadline] = useState("");
  const [error, setError] = useState("");
  const load = useCallback(async () => {
    try {
      setTask(await api<Detail>(`${T}tasks/${id}`));
      setError("");
    } catch (e) {
      setError(why(e));
    }
  }, [id]);
  useEffect(() => void load(), [load]);
  const decide = async (action: "accept" | "return") => {
    try {
      await api(`${T}tasks/${id}/review`, { action, note: note.trim(), deadline: action === "return" ? deadline : "" });
      setBack(false);
      setNote("");
      await load();
    } catch (e) {
      setError(why(e));
    }
  };
  return (
    <section className="inst-panel ach-section" data-tch="detail">
      <header className="tch-head">
        <button type="button" className="hud-btn" onClick={onBack}>← {tt("back")}</button>
        <h3>{task ? `${task.student.name}: ${task.title}` : tt("loading")}</h3>
      </header>
      {error ? <p role="alert" className="acc-bad">{error}</p> : null}
      {task ? (
        <>
          <p>
            {task.kind === "check" ? `${tt("kind_check")} · ` : ""}
            <StateMark state={task.state} late={task.late} /> · {tt("left", task.done_items, task.total_items)}
            {task.kind === "check" && task.done_items ? <strong> · {tt("result", task.result ?? 0)}</strong> : null}
            {task.deadline ? ` · ${tt("due", day(task.deadline))}` : ""} <Received done={task.done_at} got={task.received_at} />
          </p>
          <ul className="tch-items">
            {task.items.map((i) => (
              <li key={i.key}>
                <span><strong>{i.label}</strong> <span className="muted">{i.detail}</span></span>
                <span>
                  {task.kind !== "check" ? tt("reps", Math.min(i.good, task.goal), task.goal)
                    : i.attempts ? <span className={i.passed ? "acc-ok" : "acc-bad"}>{i.last_score}%</span> : tt("no_answer")}
                  {i.misses && task.kind !== "check" ? ` · ${tt("misses", i.misses, i.attempts)}` : ""}
                  {i.good > i.checked ? <em> · {tt("device")}</em> : null}
                </span>
              </li>
            ))}
          </ul>
          {task.state === "done" && !back ? (
            <div className="acc-row">
              <button type="button" className="hud-btn amber" onClick={() => void decide("accept")}>{tt("accept")}</button>
              <button type="button" className="hud-btn" onClick={() => setBack(true)}>{tt("return")}</button>
            </div>
          ) : null}
          {back ? (
            <form className="acc-edit" onSubmit={(e) => { e.preventDefault(); void decide("return"); }}>
              <label className="acc-inline">
                {tt("return_note")}
                <textarea name="note" required autoFocus rows={3} maxLength={400} value={note} onChange={(e) => setNote(e.target.value)} />
              </label>
              <label className="acc-inline">
                {tt("new_deadline")}
                <input name="deadline" type="date" min={today()} value={deadline} onChange={(e) => setDeadline(e.target.value)} />
              </label>
              <p className="muted">{tt("return_about")}</p>
              <div className="acc-row">
                <button type="submit" className="hud-btn amber" disabled={!note.trim()}>{tt("return")}</button>
                <button type="button" className="hud-btn" onClick={() => setBack(false)}>{tt("cancel")}</button>
              </div>
            </form>
          ) : null}
          <h4>{tt("history")}</h4>
          <ul className="tch-items">
            {task.events.map((e, n) => (
              <li key={n}>
                <span>{tt(`ev_${e.kind}`)}{e.detail ? `: ${e.detail}` : ""}</span>
                <span className="muted">{moment(e.at)}</span>
              </li>
            ))}
          </ul>
        </>
      ) : null}
    </section>
  );
}

export default function StudentPage({ id, onBack, onTask }: { id: number; onBack: () => void; onTask: (id: number) => void }) {
  const [rep, setRep] = useState<Report | null>(null);
  const [pick, setPick] = useState<string[] | null>(null);
  const [title, setTitle] = useState(() => tt("extra_title"));
  const [deadline, setDeadline] = useState(today(7));
  const [error, setError] = useState("");
  const [ok, setOk] = useState("");
  const load = useCallback(async () => {
    try {
      setRep(await api<Report>(`${T}students/${id}/report`));
      setError("");
    } catch (e) {
      setError(why(e));
    }
  }, [id]);
  useEffect(() => void load(), [load]);
  const extra = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await api(`${T}students/${id}/extra`, { keys: pick, title: title.trim(), deadline });
      setPick(null);
      setOk(tt("given", 1));
      await load();
    } catch (err) {
      setError(why(err));
    }
  };
  const outside = new Map<string, { items: number; good: number; seconds: number }>();
  for (const o of rep?.outside ?? []) {
    const name = [tt(`sec_${SECTION[o.section] ?? "other"}`), o.lang ? langName(o.lang) : ""].filter(Boolean).join(" · ");
    const row = outside.get(name) ?? { items: 0, good: 0, seconds: 0 };
    outside.set(name, { items: row.items + o.items, good: row.good + o.good, seconds: row.seconds + o.seconds });
  }
  const weeks = rep?.weeks.filter((w) => w.items).reverse() ?? [];
  const numbers = (r: { items: number; good: number; seconds: number }) => (
    <>
      <td>{r.items}</td>
      <td>{r.items ? `${Math.round((100 * r.good) / r.items)}%` : ""}</td>
      <td>{minutes(r.seconds)}</td>
    </>
  );
  const heads = (<><th scope="col">{tt("answers")}</th><th scope="col">{tt("good")}</th><th scope="col">{tt("time")}</th></>);
  return (
    <div className="tch-stack" data-tch="student">
      <header className="tch-head">
        <button type="button" className="hud-btn" onClick={onBack}>← {tt("back")}</button>
        <h3>{rep?.student.name ?? tt("loading")}</h3>
        <span className="muted">{rep?.student.groups.join(", ")}</span>
      </header>
      {error ? <p role="alert" className="acc-bad">{error}</p> : null}
      {ok ? <p role="status" className="acc-ok">{ok}</p> : null}
      {rep ? (
        <>
          <section className="inst-panel ach-section">
            <h3>{tt("tasks")}</h3>
            {rep.tasks.length ? (
              <ul className="tch-items">
                {rep.tasks.map((x) => (
                  <li key={x.task_id}>
                    <button type="button" className="acc-link" onClick={() => onTask(x.task_id)}>{x.title}</button>
                    <span>
                      <StateMark state={x.state} late={x.late} /> · {tt("left", x.done_items, x.total_items)}
                      {x.kind === "check" && x.attempts ? ` · ${tt("result", x.result ?? 0)}` : ""}
                      {x.device ? <em> · {tt("device")}</em> : null}
                    </span>
                  </li>
                ))}
              </ul>
            ) : <p className="muted">{tt("table_none")}</p>}
          </section>
          <section className="inst-panel ach-section">
            <h3>{tt("weeks")}</h3>
            {weeks.length ? (
              <>
                <table className="tch-table small">
                  <thead><tr><th scope="col" />{heads}</tr></thead>
                  <tbody>
                    {weeks.map((w) => (
                      <tr key={w.week}><th scope="row">{tt("week_of", day(w.week))}</th>{numbers(w)}</tr>
                    ))}
                  </tbody>
                </table>
                {rep.totals.checked < rep.totals.items
                  ? <p className="muted">{tt("checked", rep.totals.checked, rep.totals.items)}</p> : null}
              </>
            ) : <p className="muted">{tt("no_work")}</p>}
          </section>
          <section className="inst-panel ach-section">
            <h3>{tt("hard")}</h3>
            {rep.hard.length ? (
              <form onSubmit={extra}>
                {pick ? <p>{tt("extra_pick")}</p> : null}
                <ul className="tch-items">
                  {rep.hard.map((h) => (
                    <li key={h.lang + h.key}>
                      <label>
                        {pick ? (
                          <input type="checkbox" checked={pick.includes(h.key)}
                            onChange={() => setPick(pick.includes(h.key) ? pick.filter((k) => k !== h.key) : [...pick, h.key])} />
                        ) : null}
                        <strong>{h.label}</strong> <span className="muted">{h.detail}</span>
                      </label>
                      <span className="muted">{tt("misses", h.misses, h.attempts)}</span>
                    </li>
                  ))}
                </ul>
                {pick ? (
                  <div className="acc-row">
                    <label className="acc-inline tch-wide">{tt("title_f")}
                      <input name="title" required maxLength={120} value={title} onChange={(e) => setTitle(e.target.value)} /></label>
                    <label className="acc-inline">{tt("deadline_f")}
                      <input name="deadline" type="date" min={today()} value={deadline} onChange={(e) => setDeadline(e.target.value)} /></label>
                    <button type="submit" className="hud-btn amber" disabled={!pick.length}>{tt("give")}</button>
                    <button type="button" className="hud-btn" onClick={() => setPick(null)}>{tt("cancel")}</button>
                  </div>
                ) : (
                  <button type="button" className="hud-btn amber" onClick={() => { setOk(""); setPick(rep.hard.map((h) => h.key)); }}>
                    {tt("extra")}
                  </button>
                )}
              </form>
            ) : <p className="muted">{tt("hard_none")}</p>}
            {rep.topics.length ? (
              <>
                <h4>{tt("topics")}</h4>
                <ul className="tch-items">
                  {rep.topics.map((x) => (
                    <li key={x.lang + x.lesson_id}><span>{x.title}</span><span className="muted">{tt("misses", x.misses, x.answers)}</span></li>
                  ))}
                </ul>
              </>
            ) : null}
          </section>
          <section className="inst-panel ach-section">
            <h3>{tt("outside")}</h3>
            {!rep.shares_activity ? <p className="muted">{tt("outside_off")}</p>
              : !outside.size ? <p className="muted">{tt("outside_none")}</p> : (
                <table className="tch-table small">
                  <thead><tr><th scope="col" />{heads}</tr></thead>
                  <tbody>{[...outside].map(([name, r]) => <tr key={name}><th scope="row">{name}</th>{numbers(r)}</tr>)}</tbody>
                </table>
              )}
          </section>
        </>
      ) : null}
    </div>
  );
}
