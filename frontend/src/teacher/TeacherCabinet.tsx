/** Кабинет учителя: «Требуют внимания», группы, письма. */
import { useCallback, useEffect, useState } from "react";
import { getLang } from "../i18n";
import AssignForm from "./AssignForm";
import StudentPage, { TaskDetail } from "./StudentPage";
import { T, api, day, today, why, type Column, type Digest, type Group, type Signal, type Table } from "./api";
import { StateMark } from "./TaskBoard";
import { tt } from "./texts";
import "./teacher.css";

function Confirm({ text, yes, onYes, onNo }: { text: string; yes: string; onYes: () => void; onNo: () => void }) {
  return (
    <div role="alertdialog" aria-label={text} className="tch-confirm">
      <p>{text}</p>
      <div className="acc-row">
        <button type="button" className="hud-btn danger" onClick={onYes}>{yes}</button>
        <button type="button" className="hud-btn" autoFocus onClick={onNo}>{tt("cancel")}</button>
      </div>
    </div>
  );
}

type Go = { student?: number; task?: number };

function Attention({ groups, go }: { groups: Group[]; go: (x: Go) => void }) {
  const [group, setGroup] = useState("");
  const [data, setData] = useState<{ signals: Signal[]; counts: Record<string, number> } | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    let live = true;
    api<{ signals: Signal[]; counts: Record<string, number> }>(`${T}attention${group ? `?group_id=${group}` : ""}`)
      .then((r) => live && (setData(r), setError("")))
      .catch((e: unknown) => live && setError(why(e)));
    return () => void (live = false);
  }, [group]);
  if (error) return <p role="alert" className="acc-bad">{error}</p>;
  if (!data) return <p className="muted">{tt("loading")}</p>;
  const kinds = (["overdue", "soon", "stuck", "idle", "review"] as const).filter((k) => data.counts[k]);
  return (
    <div className="tch-stack" data-tch="attention">
      {groups.length > 1 ? (
        <label className="acc-inline">
          {tt("groups")}
          <select value={group} onChange={(e) => setGroup(e.target.value)}>
            <option value="">{tt("all_groups")}</option>
            {groups.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
          </select>
        </label>
      ) : null}
      {!kinds.length ? <p className="acc-ok">{tt(groups.length ? "calm" : "no_groups")}</p> : null}
      {kinds.map((k) => (
        <section key={k} className="inst-panel ach-section" data-signal={k}>
          <h3>{tt(`k_${k}`)}: {data.counts[k]}</h3>
          <ul className="tch-items">
            {data.signals.filter((s) => s.kind === k).map((s, n) => (
              <li key={n}>
                <span>
                  <button type="button" className="acc-link" onClick={() => go({ student: s.student.id })}>{s.student.name}</button>{" "}
                  <button type="button" className="acc-link" onClick={() => go({ task: s.task.id })}>{s.task.title}</button>
                </span>
                <span className="muted">
                  {s.item ? tt("stuck_on", s.item, s.attempts) : s.task.deadline ? tt("due", day(s.task.deadline)) : ""}
                </span>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}

function BatchEdit({ col, onDone }: { col: Column; onDone: (changed: boolean) => void }) {
  const [title, setTitle] = useState(col.title);
  const [note, setNote] = useState(col.note);
  const [deadline, setDeadline] = useState(col.deadline);
  const [ask, setAsk] = useState(false);
  const [error, setError] = useState("");
  const run = (work: Promise<unknown>) => void work.then(() => onDone(true)).catch((e: unknown) => setError(why(e)));
  if (ask)
    return <Confirm text={tt("del_task_ask", col.title)} yes={tt("delete")} onNo={() => setAsk(false)}
      onYes={() => run(api(`${T}batches/${col.batch}`, undefined, "DELETE"))} />;
  return (
    <form className="inst-panel ach-section" onSubmit={(e) => {
      e.preventDefault();
      run(api(`${T}batches/${col.batch}`, { title: title.trim(), note: note.trim(), deadline }, "PATCH"));
    }}>
      <div className="acc-row">
        <label className="acc-inline tch-wide">{tt("title_f")}
          <input required autoFocus maxLength={120} value={title} onChange={(e) => setTitle(e.target.value)} /></label>
        <label className="acc-inline">{tt("deadline_f")}
          <input type="date" value={deadline} onChange={(e) => setDeadline(e.target.value)} /></label>
      </div>
      <label className="acc-inline">{tt("note_f")}
        <textarea rows={2} maxLength={400} value={note} onChange={(e) => setNote(e.target.value)} /></label>
      {error ? <p role="alert" className="acc-bad">{error}</p> : null}
      <div className="acc-row">
        <button type="submit" className="hud-btn amber">{tt("save")}</button>
        <button type="button" className="hud-btn" onClick={() => onDone(false)}>{tt("cancel")}</button>
        <button type="button" className="hud-btn danger" onClick={() => setAsk(true)}>{tt("delete")}</button>
      </div>
    </form>
  );
}

function GroupView({ id, onBack, go }: { id: number; onBack: () => void; go: (x: Go) => void }) {
  const [table, setTable] = useState<Table | null>(null);
  const [mode, setMode] = useState<"" | "assign" | "rename" | "delete">("");
  const [edit, setEdit] = useState<Column | null>(null);
  const [kick, setKick] = useState<{ id: number; name: string } | null>(null);
  const [name, setName] = useState("");
  const [ok, setOk] = useState("");
  const [error, setError] = useState("");
  const load = useCallback(async () => {
    try {
      setTable(await api<Table>(`${T}groups/${id}/table`));
      setError("");
    } catch (e) {
      setError(why(e));
    }
  }, [id]);
  useEffect(() => void load(), [load]);
  const run = (work: () => Promise<unknown>, then: () => unknown = load) =>
    void work().then(then).catch((e: unknown) => setError(why(e)));

  if (!table) return error ? <p role="alert" className="acc-bad">{error}</p> : <p className="muted">{tt("loading")}</p>;
  if (mode === "assign")
    return <AssignForm table={table} onCancel={() => setMode("")} onDone={(n) => {
      setMode("");
      setOk(tt("given", n));
      void load();
    }} />;
  const personal = table.students.some((s) => s.personal.length);
  return (
    <div className="tch-stack" data-tch="group">
      <header className="tch-head">
        <button type="button" className="hud-btn" onClick={onBack}>← {tt("back")}</button>
        <h3>{table.name}</h3>
        {table.join_code ? <span className="acc-code small" title={tt("code")}>{table.join_code}</span> : null}
        <button type="button" className="hud-btn" onClick={() => run(() => api(`${T}groups/${id}/code`, {}))}>{tt("new_code")}</button>
        <button type="button" className="hud-btn" onClick={() => { setName(table.name); setMode("rename"); }}>{tt("rename")}</button>
        <button type="button" className="hud-btn danger" onClick={() => setMode("delete")}>{tt("del_group")}</button>
      </header>
      {error ? <p role="alert" className="acc-bad">{error}</p> : null}
      {ok ? <p role="status" className="acc-ok">{ok}</p> : null}
      {mode === "rename" ? (
        <form className="acc-row" onSubmit={(e) => {
          e.preventDefault();
          run(() => api(`${T}groups/${id}`, { name: name.trim() }, "PATCH"), () => { setMode(""); return load(); });
        }}>
          <label className="acc-inline">{tt("group_name")}
            <input autoFocus required maxLength={128} value={name} onChange={(e) => setName(e.target.value)} /></label>
          <button type="submit" className="hud-btn amber" disabled={!name.trim()}>{tt("save")}</button>
          <button type="button" className="hud-btn" onClick={() => setMode("")}>{tt("cancel")}</button>
        </form>
      ) : null}
      {mode === "delete" ? (
        <Confirm text={tt("del_group_ask", table.name)} yes={tt("delete")} onNo={() => setMode("")}
          onYes={() => run(() => api(`${T}groups/${id}`, undefined, "DELETE"), onBack)} />
      ) : null}
      {kick ? (
        <Confirm text={tt("kick_ask", kick.name)} yes={tt("kick")} onNo={() => setKick(null)}
          onYes={() => run(() => api(`${T}groups/${id}/members/${kick.id}`, undefined, "DELETE"), () => { setKick(null); return load(); })} />
      ) : null}
      {edit ? <BatchEdit key={edit.batch} col={edit} onDone={(changed) => { setEdit(null); if (changed) void load(); }} /> : null}
      <div>
        <button type="button" className="hud-btn amber" disabled={!table.students.length} onClick={() => { setOk(""); setMode("assign"); }}>
          {tt("assign")}
        </button>
      </div>
      {!table.students.length ? <p className="muted">{tt("table_empty")} {tt("code_about")}</p> : (
        <div className="tch-scroll" tabIndex={0} role="region" aria-label={table.name}>
          <table className="tch-table">
            <thead>
              <tr>
                <th scope="col">{tt("student")}</th>
                {table.columns.map((c) => (
                  <th key={c.batch} scope="col">
                    <button type="button" className="acc-link" title={tt("edit")} onClick={() => setEdit(c)}>{c.title}</button>
                    {c.kind === "check" ? <small className="muted">{tt("kind_check")}</small> : null}
                    {c.deadline ? <small className={c.deadline < today() ? "acc-bad" : "muted"}>{tt("due", day(c.deadline))}</small> : null}
                  </th>
                ))}
                {personal ? <th scope="col">{tt("personal")}</th> : null}
                <th scope="col"><span className="tch-sr">{tt("kick")}</span></th>
              </tr>
            </thead>
            <tbody>
              {table.students.map((s) => (
                <tr key={s.id}>
                  <th scope="row"><button type="button" className="acc-link" onClick={() => go({ student: s.id })}>{s.name}</button></th>
                  {table.columns.map((c) => {
                    const x = s.cells[c.batch];
                    return (
                      <td key={c.batch}>
                        {x ? (
                          <button type="button" className="tch-cell" onClick={() => go({ task: x.task_id })}>
                            <StateMark state={x.state} late={x.late} />
                            {x.kind === "check" && x.attempts ? <strong>{x.result}%</strong> : null}
                            {x.state === "done" || x.state === "accepted" ? null : <small>{x.done_items}/{x.total_items}</small>}
                            {x.device ? <small className="muted">{tt("device")}</small> : null}
                          </button>
                        ) : "—"}
                      </td>
                    );
                  })}
                  {personal ? (
                    <td>
                      {s.personal.map((x) => (
                        <button key={x.task_id} type="button" className="tch-cell" onClick={() => go({ task: x.task_id })}>
                          {x.title} <StateMark state={x.state} late={x.late} />
                        </button>
                      ))}
                    </td>
                  ) : null}
                  <td>
                    <button type="button" className="hud-btn" title={tt("kick")} aria-label={`${tt("kick")}: ${s.name}`} onClick={() => setKick(s)}>✕</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {table.columns.length ? null : <p className="muted">{tt("table_none")}</p>}
        </div>
      )}
    </div>
  );
}

function Letters() {
  const [d, setD] = useState<Digest | null>(null);
  const [letter, setLetter] = useState<{ subject: string; text: string } | null>(null);
  const [error, setError] = useState("");
  const fail = (e: unknown) => setError(why(e));
  useEffect(() => void api<Digest>(T + "digest").then(setD).catch(fail), []);
  if (!d) return error ? <p role="alert" className="acc-bad">{error}</p> : <p className="muted">{tt("loading")}</p>;
  const lang = getLang();
  return (
    <section className="inst-panel ach-section" data-tch="letters">
      <h3>{tt("letters")}</h3>
      <p>{tt("d_about")}</p>
      {!d.mail ? <p className="acc-bad">{tt("d_no_mail")}</p> : !d.email ? <p className="acc-bad">{tt("d_no_email")}</p> : null}
      <fieldset className="tch-who">
        <legend className="tch-sr">{tt("letters")}</legend>
        {(["off", "daily", "weekly"] as const).map((m) => (
          <label key={m}>
            <input type="radio" name="digest" checked={d.mode === m}
              onChange={() => void api<Digest>(T + "digest", { mode: m, lang }, "PUT").then(setD).catch(fail)} /> {tt(`d_${m}`)}
          </label>
        ))}
      </fieldset>
      {error ? <p role="alert" className="acc-bad">{error}</p> : null}
      <button type="button" className="hud-btn" onClick={() =>
        void api<{ subject: string; text: string }>(`${T}digest/preview?mode=${d.mode}&lang=${lang}`).then(setLetter).catch(fail)}>
        {tt("d_preview")}
      </button>
      {letter ? letter.text ? (
        <article className="tch-letter"><strong>{letter.subject}</strong><pre>{letter.text}</pre></article>
      ) : <p className="muted">{tt("d_empty")}</p> : null}
    </section>
  );
}

export default function TeacherCabinet() {
  const [page, setPage] = useState<"attention" | "groups" | "letters">("attention");
  const [groups, setGroups] = useState<Group[] | null>(null);
  const [group, setGroup] = useState(0);
  const [where, setWhere] = useState<Go>({});
  const [name, setName] = useState("");
  const [error, setError] = useState("");
  const load = useCallback(async () => {
    try {
      setGroups((await api<{ groups: Group[] }>(T + "groups")).groups);
      setError("");
    } catch (e) {
      setError(why(e));
    }
  }, []);
  useEffect(() => void load(), [load, group]);
  const create = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const g = await api<Group>(T + "groups", { name: name.trim() });
      await api(`${T}groups/${g.id}/code`, {});
      setName("");
      setGroup(g.id);
    } catch (err) {
      setError(why(err));
    }
  };
  // Задание открывают и со страницы ученика: «Назад» возвращает туда, откуда пришли.
  if (where.task) return <TaskDetail id={where.task} onBack={() => setWhere({ student: where.student })} />;
  if (where.student) return <StudentPage id={where.student} onBack={() => setWhere({})} onTask={(task) => setWhere({ ...where, task })} />;
  return (
    <div className="ach-page" data-tch="cabinet">
      <div className="tch-tabs" role="group" aria-label={tt("teacher")}>
        {(["attention", "groups", "letters"] as const).map((p) => (
          <button key={p} type="button" aria-pressed={page === p} className={`hud-btn ${page === p ? "amber" : ""}`}
            onClick={() => { setPage(p); setGroup(0); }}>
            {tt(p)}
          </button>
        ))}
      </div>
      {error ? (
        <p role="alert" className="acc-bad">{error} <button type="button" className="hud-btn" onClick={() => void load()}>{tt("retry")}</button></p>
      ) : null}
      {!groups ? (error ? null : <p className="muted">{tt("loading")}</p>)
        : page === "attention" ? <Attention groups={groups} go={setWhere} />
        : page === "letters" ? <Letters />
        : group ? <GroupView id={group} onBack={() => setGroup(0)} go={setWhere} />
        : (
          <section className="inst-panel ach-section" data-tch="groups">
            {groups.length ? (
              <ul className="acc-list">
                {groups.map((g) => (
                  <li key={g.id}>
                    <span><strong>{g.name}</strong> <span className="muted">{tt("students_n", g.student_count)}</span></span>
                    {g.join_code ? <span className="acc-code small" title={tt("code")}>{g.join_code}</span> : null}
                    <button type="button" className="hud-btn amber" onClick={() => setGroup(g.id)}>{tt("open")}</button>
                  </li>
                ))}
              </ul>
            ) : <p className="muted">{tt("no_groups")}</p>}
            <p className="muted">{tt("code_about")}</p>
            <form className="acc-row" onSubmit={create}>
              <label className="acc-inline">{tt("new_group")}
                <input name="group-name" value={name} maxLength={128} onChange={(e) => setName(e.target.value)} /></label>
              <button type="submit" className="hud-btn" disabled={!name.trim()}>{tt("create")}</button>
            </form>
          </section>
        )}
    </div>
  );
}
