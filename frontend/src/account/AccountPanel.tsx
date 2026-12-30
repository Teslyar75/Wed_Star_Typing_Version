/** Бортжурнал → «Аккаунт»: вход с других устройств, пароль, почта, права разработчика, группы. */
import { useCallback, useEffect, useState } from "react";
import { getLang } from "../i18n";
import AccountForm from "./AccountForm";
import { api, ApiError, AUTH, errorText, fetchMe, type Info, type Me, type Session } from "./api";
import GithubCard from "./GithubCard";
import GoogleButton from "./GoogleButton";
import GoogleCard from "./GoogleCard";
import GroupsCard from "./GroupsCard";
import PasswordField from "./PasswordField";
import { ta } from "./texts";
import "./account.css";

type Mail = { email: string; email_verified: boolean };
type Open = "" | "pass" | "email";

export default function AccountPanel() {
  const [info, setInfo] = useState<Info | null>(null);
  const [me, setMe] = useState<Me | null>(null);
  const [mail, setMail] = useState<Mail>({ email: "", email_verified: false });
  const [sessions, setSessions] = useState<Session[]>([]);
  const [code, setCode] = useState<{ code: string; expires_minutes: number } | null>(null);
  const [open, setOpen] = useState<Open>("");
  const [old, setOld] = useState("");
  const [fresh, setFresh] = useState("");
  const [addr, setAddr] = useState("");
  const [mailCode, setMailCode] = useState("");
  const [note, setNote] = useState("");
  const [error, setError] = useState("");
  const [state, setState] = useState<"load" | "ok" | "out" | "fail">("load");

  const load = useCallback(async () => {
    try {
      const [i, m] = await Promise.all([api<Info>(AUTH + "info"), api<Me | null>("/api/pilots/me")]);
      setInfo(i);
      setMe(m);
      if (!m) return setState("out"); // без входа сервер отвечает null
      if (i.account) {
        const [s, sum] = await Promise.all([
          api<{ sessions: Session[] }>(AUTH + "sessions"),
          api<{ account: Mail }>("/api/v1/me/summary"),
        ]);
        setSessions(s.sessions);
        setMail(sum.account);
      }
      setState("ok");
    } catch (e) {
      setState(e instanceof ApiError && e.status === 401 ? "out" : "fail");
    }
  }, []);
  useEffect(() => void load(), [load]);

  const show = (o: Open) => {
    setOpen(o);
    setOld("");
    setFresh("");
    setAddr("");
    setError("");
    setNote("");
  };
  const run = async (work: () => Promise<unknown>, ok = "") => {
    setError("");
    setNote("");
    try {
      await work();
      await load();
      setNote(ok);
    } catch (e) {
      setError(errorText(e, info?.password_min));
    }
  };
  // Пароля нет — вместо него подтверждает свежий вход через Google.
  const save = (google = "") =>
    void run(async () => {
      if (open === "pass") await api(AUTH + "password", { old, new: fresh, google });
      else await api(AUTH + "email", { email: addr.trim(), password: old, google });
      show("");
    }, ta("ready"));

  if (state === "load") return <p className="muted">…</p>;
  if (state !== "ok" || !info || !me)
    return (
      <div className="inst-panel ach-section" role="alert">
        <p>{ta(state === "out" ? "need_login" : "e_net")}</p>
        {state === "fail" ? (
          <button type="button" className="hud-btn" onClick={() => void load()}>
            {ta("retry")}
          </button>
        ) : null}
      </div>
    );

  const when = (iso: string | null) => (iso ? new Date(iso + "Z").toLocaleDateString(getLang()) : "");
  return (
    <div className="ach-page">
      <section className="inst-panel ach-section" data-acc="account">
        {info.account ? (
          <>
            <h3>{info.account}</h3>
            <p className="muted">{ta("about")}</p>
            <div className="acc-row">
              <button
                type="button"
                className="hud-btn amber"
                onClick={() => void run(async () => setCode(await api(AUTH + "link-code", {})))}
              >
                {ta("other_device")}
              </button>
              <button type="button" className="hud-btn" aria-expanded={open === "pass"} onClick={() => show(open === "pass" ? "" : "pass")}>
                {ta(info.has_password ? "change_pass" : "set_pass")}
              </button>
            </div>
            {code ? (
              <>
                <p className="acc-code">{code.code}</p>
                <p className="muted">{ta("other_about", code.expires_minutes)}</p>
              </>
            ) : null}
            <p>
              {ta("email")}: {mail.email ? <strong>{mail.email}</strong> : <span className="muted">{ta(info.mail ? "email_none" : "mail_off")}</span>}{" "}
              {mail.email && mail.email_verified ? <span className="acc-ok">{ta("email_ok")}</span> : null}{" "}
              {info.mail ? (
                <button type="button" className="hud-btn" aria-expanded={open === "email"} onClick={() => show(open === "email" ? "" : "email")}>
                  {ta(mail.email ? "email_change" : "email_set")}
                </button>
              ) : null}
            </p>
            {mail.email && !mail.email_verified && open !== "email" ? (
              <form
                className="acc-row"
                onSubmit={(e) => {
                  e.preventDefault();
                  void run(() => api(AUTH + "email/confirm", { code: mailCode }), ta("ready"));
                }}
              >
                <label className="acc-inline">
                  {ta("email_wait")}
                  <input name="mail-code" value={mailCode} maxLength={16} autoComplete="one-time-code" onChange={(e) => setMailCode(e.target.value)} />
                </label>
                <button type="submit" className="hud-btn">
                  {ta("confirm")}
                </button>
              </form>
            ) : null}
            {open ? (
              <form
                className="acc-edit"
                onSubmit={(e) => {
                  e.preventDefault();
                  if (info.has_password) save();
                }}
              >
                {open === "email" ? (
                  <label className="ce-field">
                    <span>{ta("email")}</span>
                    <input type="email" name="email" autoComplete="email" maxLength={254} value={addr} onChange={(e) => setAddr(e.target.value)} />
                  </label>
                ) : null}
                {info.has_password ? <PasswordField name="old" label={ta("pass_now")} value={old} onChange={setOld} /> : null}
                {open === "pass" ? (
                  <>
                    <PasswordField name="new" fresh label={ta("pass_new", info.password_min)} value={fresh} onChange={setFresh} />
                    <p className="muted">{ta("change_about")}</p>
                  </>
                ) : null}
                {info.has_password ? null : (
                  <>
                    <p className="muted">{ta("google_confirm")}</p>
                    <GoogleButton clientId={info.google} onCredential={save} />
                  </>
                )}
                <div className="acc-row">
                  {info.has_password ? (
                    <button type="submit" className="hud-btn amber">
                      {ta("save")}
                    </button>
                  ) : null}
                  <button type="button" className="hud-btn" onClick={() => show("")}>
                    {ta("cancel")}
                  </button>
                </div>
              </form>
            ) : null}
          </>
        ) : (
          <>
            <h3>{ta("tab")}</h3>
            <p>{ta("no_account", me.callsign)}</p>
            <AccountForm
              only
              mode="reg"
              info={info}
              onDone={() => {
                window.dispatchEvent(new Event("st-xp"));
                void run(async () => undefined, ta("ready"));
              }}
            />
          </>
        )}
        {note ? <p role="status" className="acc-ok">{note}</p> : null}
        {error ? <p role="alert" className="acc-bad">{error}</p> : null}
      </section>
      {info.account ? <GoogleCard info={info} onChange={() => void run(async () => undefined, ta("ready"))} /> : null}
      {info.account && sessions.length ? (
        <section className="inst-panel ach-section" data-acc="devices">
          <h3>{ta("devices")}</h3>
          <ul className="acc-list">
            {sessions.map((s) => (
              <li key={s.sid}>
                <span>
                  <strong>{ta(`client_${["desktop", "mobile"].includes(s.client) ? s.client : "web"}`)}</strong>{" "}
                  <span className="muted">
                    {[s.device, when(s.last_seen_at)].filter(Boolean).join(" · ")}
                  </span>
                </span>
                {s.current ? (
                  <span className="acc-ok">{ta("this_one")}</span>
                ) : (
                  <button type="button" className="hud-btn" onClick={() => void run(() => api(`${AUTH}sessions/${s.sid}/revoke`, {}))}>
                    {ta("revoke")}
                  </button>
                )}
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      {me.is_guest ? null : (
        <>
          <GroupsCard teacher={me.is_teacher} />
          <GithubCard />
        </>
      )}
    </div>
  );
}
