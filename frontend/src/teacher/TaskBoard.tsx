/** Доска заданий ученика: что сделать, что сдано, замечания учителя. */
import { useCallback, useEffect, useState } from "react";
import { P, api, day, langName, why, type State, type Task } from "./api";
import TaskRunner from "./TaskRunner";
import { tt } from "./texts";
import "./teacher.css";

export function StateMark({ state, late }: { state: State; late?: boolean }) {
  return (
    <span className={`tch-state is-${state}`}>
      {tt(`st_${state}`)}
      {late ? `, ${tt("late")}` : ""}
    </span>
  );
}

function Card({ task, onOpen }: { task: Task; onOpen: () => void }) {
  const closed = task.state === "done" || task.state === "accepted";
  return (
    <li className={`tch-task is-${task.state}`}>
      <div>
        <strong>{task.title}</strong>
        <span className="muted">
          {[task.kind === "check" ? tt("kind_check") : "", langName(task.lang), task.role === "own" ? tt("own") : task.teacher, task.group].filter(Boolean).join(" · ")}
        </span>
        {task.note ? <p>{task.note}</p> : null}
        {task.review_note ? <p className="tch-note">{tt("note_t", task.review_note)}</p> : null}
        <span>
          <StateMark state={task.state} late={task.late} /> · {tt("left", task.done_items, task.total_items)}
          {task.kind === "check" && closed ? ` · ${tt("result", task.result ?? 0)}` : ""}
          {task.deadline ? ` · ${tt("due", day(task.deadline))}` : ""}
        </span>
      </div>
      {closed ? null : (
        <button type="button" className="hud-btn amber" onClick={onOpen}>
          {tt(task.items.some((i) => i.attempts) ? "go_on" : "start")}
        </button>
      )}
    </li>
  );
}

export default function TaskBoard({ onCount }: { onCount?: (n: number) => void }) {
  const [tasks, setTasks] = useState<Task[] | null>(null);
  const [open, setOpen] = useState<Task | null>(null);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    try {
      const got = (await api<{ tasks: Task[] }>(P + "tasks")).tasks.filter((x) => x.role !== "created");
      setTasks(got);
      setError("");
      onCount?.(got.filter((x) => x.role === "assigned" && x.state !== "done" && x.state !== "accepted").length);
    } catch (e) {
      setError(why(e));
    }
  }, [onCount]);
  useEffect(() => void load(), [load]);

  if (open)
    return (
      <TaskRunner
        task={open}
        onExit={() => {
          setOpen(null);
          void load();
        }}
      />
    );
  if (error)
    return (
      <section className="inst-panel ach-section">
        <p role="alert">{error}</p>
        <button type="button" className="hud-btn" onClick={() => void load()}>
          {tt("retry")}
        </button>
      </section>
    );
  if (!tasks) return <p className="muted">{tt("loading")}</p>;
  const closed = tasks.filter((x) => x.state === "done" || x.state === "accepted");
  const rank = (x: Task) => (x.state === "overdue" ? 0 : x.state === "returned" ? 1 : 2);
  const todo = tasks
    .filter((x) => !closed.includes(x))
    .sort((a, b) => rank(a) - rank(b) || (a.deadline || "9999").localeCompare(b.deadline || "9999"));
  return (
    <div className="ach-page" data-tch="board">
      <section className="inst-panel ach-section">
        <h3>{tt("b_open")}</h3>
        {todo.length ? (
          <ul className="tch-list">
            {todo.map((x) => (
              <Card key={x.id} task={x} onOpen={() => setOpen(x)} />
            ))}
          </ul>
        ) : (
          <p className="muted">{tt("b_none")}</p>
        )}
      </section>
      {closed.length ? (
        <section className="inst-panel ach-section">
          <h3>{tt("b_closed")}</h3>
          <ul className="tch-list">
            {closed.map((x) => (
              <Card key={x.id} task={x} onOpen={() => setOpen(x)} />
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  );
}
