/** Права разработчика: вход через GitHub кодом устройства, соавтора проверяет сервер. */
import { useEffect, useState } from "react";
import { api, errorText, GITHUB, type Github } from "./api";
import { ta } from "./texts";

type Pending = { code: string; url: string; interval: number };

export default function GithubCard() {
  const [st, setSt] = useState<Github | null>(null);
  const [wait, setWait] = useState<Pending | null>(null);
  const [error, setError] = useState("");

  const done = (s: Github) => {
    setSt(s);
    setWait(null);
    window.dispatchEvent(new Event("st-xp")); // разделы и «Мобильный модуль» перечитают права
  };
  useEffect(() => {
    api<Github>(GITHUB).then(setSt, () => setSt(null));
  }, []);
  useEffect(() => {
    if (!wait) return;
    const id = window.setTimeout(() => {
      api<Github & { wait?: number }>(GITHUB + "/finish", {}).then(
        (r) => (r.wait ? setWait({ ...wait, interval: r.wait }) : done(r)),
        (e: unknown) => {
          setWait(null);
          setError(errorText(e));
        },
      );
    }, wait.interval * 1000);
    return () => window.clearTimeout(id);
  }, [wait]);

  const run = (p: Promise<void>) => {
    setError("");
    p.catch((e: unknown) => setError(errorText(e)));
  };
  if (!st || (!st.enabled && !st.login)) return null;
  return (
    <section className="inst-panel ach-section" data-acc="github">
      <h3>{ta("dev")}</h3>
      <p className="muted">{ta("dev_about", st.repo)}</p>
      {st.developer ? <p className="acc-ok">{ta("dev_yes")}</p> : st.login ? <p>{ta("dev_no", st.login)}</p> : null}
      {wait ? (
        <>
          <p className="acc-code">{wait.code}</p>
          <p>{ta("dev_code")}</p>
          <div className="acc-row">
            <a className="hud-btn amber" href={wait.url} target="_blank" rel="noreferrer">
              {ta("dev_open")}
            </a>
            <button type="button" className="hud-btn" onClick={() => setWait(null)}>
              {ta("cancel")}
            </button>
          </div>
        </>
      ) : (
        <div className="acc-row">
          {!st.login && st.enabled ? (
            <button type="button" className="hud-btn" onClick={() => run(api<Pending>(GITHUB + "/start", {}).then(setWait))}>
              {ta("dev_login")}
            </button>
          ) : null}
          {st.login ? (
            <>
              <span>GitHub: {st.login}</span>
              <button type="button" className="hud-btn" onClick={() => run(api<Github>(GITHUB, undefined, "DELETE").then(done))}>
                {ta("unlink")}
              </button>
            </>
          ) : null}
        </div>
      )}
      {error ? <p role="alert" className="acc-bad">{error}</p> : null}
    </section>
  );
}
