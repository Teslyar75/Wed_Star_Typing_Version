/** Группы: ученик вступает по коду и выходит сам; учитель заводит группу и раздаёт код. */
import { useCallback, useEffect, useState } from "react";
import { api, errorText, type Group, type OwnGroup } from "./api";
import { ta } from "./texts";

const T = "/api/teacher/";

export default function GroupsCard({ teacher }: { teacher: boolean }) {
  const [mine, setMine] = useState<Group[]>([]);
  const [own, setOwn] = useState<OwnGroup[]>([]);
  const [code, setCode] = useState("");
  const [ask, setAsk] = useState<Group | null>(null);
  const [name, setName] = useState("");
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    setMine((await api<{ groups: Group[] }>(T + "mine")).groups);
    if (teacher) setOwn((await api<{ groups: OwnGroup[] }>(T + "groups")).groups);
  }, [teacher]);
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
  const create = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    run(async () => {
      const g = await api<OwnGroup>(T + "groups", { name: name.trim() });
      await api(`${T}groups/${g.id}/code`, {});
      setName("");
    });
  };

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
              </li>
            ))}
          </ul>
        ) : (
          <p className="muted">{ta("groups_none")}</p>
        )}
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
          <h3>{ta("teach")}</h3>
          <p className="muted">{ta("teach_about")}</p>
          <ul className="acc-list">
            {own.map((g) => (
              <li key={g.id}>
                <span>
                  <strong>{g.name}</strong> <span className="muted">{ta("students", g.student_count)}</span>
                </span>
                {g.join_code ? <span className="acc-code small">{g.join_code}</span> : null}
                <button type="button" className="hud-btn" onClick={() => run(() => api(`${T}groups/${g.id}/code`, {}))}>
                  {ta("new_code")}
                </button>
              </li>
            ))}
          </ul>
          <form className="acc-row" onSubmit={create}>
            <label className="acc-inline">
              {ta("new_group")}
              <input name="group-name" value={name} maxLength={128} onChange={(e) => setName(e.target.value)} />
            </label>
            <button type="submit" className="hud-btn">
              {ta("create")}
            </button>
          </form>
        </section>
      ) : null}
    </>
  );
}
