/** Группы ученика: вступает по коду, сам решает, что показывать учителю, и выходит сам. */
import { useCallback, useEffect, useState } from "react";
import { openLog } from "../teacher/api";
import { tt } from "../teacher/texts";
import { api, errorText, type Group } from "./api";
import { ta } from "./texts";

const T = "/api/teacher/";

export default function GroupsCard({ teacher }: { teacher: boolean }) {
  const [mine, setMine] = useState<Group[]>([]);
  const [code, setCode] = useState("");
  const [ask, setAsk] = useState<Group | null>(null);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    setMine((await api<{ groups: Group[] }>(T + "mine")).groups);
  }, []);
  const run = (work: () => Promise<unknown>) => {
    setError("");
    work().then(load).catch((e: unknown) => setError(errorText(e)));
  };
  useEffect(() => {
    load().catch((e: unknown) => setError(errorText(e)));
  }, [load]);

  const look = (e: React.FormEvent) => {
    e.preventDefault();
    if (code.trim()) run(async () => setAsk(await api<Group>(T + "join", { code })));
  };
  const join = () =>
    run(async () => {
      await api(T + "join", { code, agree: true });
      setAsk(null);
      setCode("");
    });
  return (
    <>
      <section className="inst-panel ach-section" data-acc="groups">
        <h3>{ta("groups")}</h3>
        {mine.length ? (
          <ul className="acc-list">
            {mine.map((g) => (
              <li key={g.id}>
                <span>
                  <strong>{g.name}</strong> <span className="muted">{ta("teacher_l", g.teacher)}</span>
                </span>
                <button type="button" className="hud-btn" onClick={() => run(() => api(`${T}groups/${g.id}/leave`, {}))}>
                  {ta("leave")}
                </button>
                <label className="acc-check acc-share">
                  <input type="checkbox" checked={!!g.share_activity}
                    onChange={(e) => {
                      const on = e.target.checked;
                      run(() => api(`${T}groups/${g.id}/share`, { on }));
                    }} />
                  <span>{tt("share")}</span>
                </label>
              </li>
            ))}
          </ul>
        ) : (
          <p className="muted">{ta("groups_none")}</p>
        )}
        {mine.length ? <p className="muted">{tt("share_about")}</p> : null}
        {ask ? (
          <div role="group" aria-label={ask.name}>
            <p>{ta("join_ask", ask.name, ask.teacher)}</p>
            <div className="acc-row">
              <button type="button" className="hud-btn amber" onClick={join}>
                {ta("join")}
              </button>
              <button type="button" className="hud-btn" onClick={() => setAsk(null)}>
                {ta("cancel")}
              </button>
            </div>
          </div>
        ) : (
          <form className="acc-row" onSubmit={look}>
            <label className="acc-inline">
              {ta("group_code")}
              <input name="group-code" value={code} maxLength={16} autoComplete="off" onChange={(e) => setCode(e.target.value)} />
            </label>
            <button type="submit" className="hud-btn">
              {ta("join")}
            </button>
          </form>
        )}
        {error ? <p role="alert" className="acc-bad">{error}</p> : null}
      </section>
      {teacher ? (
        <section className="inst-panel ach-section" data-acc="teach">
          <p>{tt("teach_moved")}</p>
          <button type="button" className="hud-btn" onClick={() => openLog("teach")}>
            {tt("teacher")}
          </button>
        </section>
      ) : null}
    </>
  );
}
