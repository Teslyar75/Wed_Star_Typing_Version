/** Вход, регистрация, вход по коду и новый пароль. Живёт в «Входе в кабину» и в «Аккаунте». */
import { useState } from "react";
import { generatePinCode } from "../auth/pinCode";
import { api, ApiError, AUTH, errorText, fetchMe, PASSWORD_MIN, type Info, type Me } from "./api";
import GoogleButton from "./GoogleButton";
import PasswordField from "./PasswordField";
import { ta } from "./texts";

export type FormMode = "login" | "reg" | "code" | "forgot" | "reset" | "google";
type Props = {
  info: Info | null;
  mode?: FormMode;
  /** только создать аккаунт для вошедшего пилота */
  only?: boolean;
  onDone: (me: Me) => void;
  onBack?: () => void;
};

export default function AccountForm({ info, mode: first = "login", only = false, onDone, onBack }: Props) {
  const [mode, setMode] = useState<FormMode>(first);
  const [nick, setNick] = useState(only ? (info?.pilot ?? "") : "");
  const [pass, setPass] = useState("");
  const [code, setCode] = useState("");
  const [pin, setPin] = useState<string | null>(null); // null — код доступа не нужен
  const [keep, setKeep] = useState(true);
  const [consent, setConsent] = useState("");
  const [note, setNote] = useState<{ text: string; bad?: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const [google, setGoogle] = useState({ credential: "", email: "" }); // Google подтвердил, осталось выбрать ник

  const mine = info?.pilot && !info.account ? info.pilot : "";
  const go = (m: FormMode) => {
    setMode(m);
    setNote(null);
    setPass("");
    setCode("");
    setPin(null);
  };

  const enter = async () => {
    const who = nick.trim();
    if (mode === "reg")
      return api(AUTH + "register", {
        nickname: who, password: pass, keep_current: !!mine && keep, pin: pin ?? "", consent, client: "web",
      });
    if (mode === "google")
      return api(AUTH + "google", {
        credential: google.credential, nickname: who, keep_current: !!mine && (only || keep), pin: pin ?? "", consent, client: "web",
      });
    if (mode === "code") return api(AUTH + "link", { code, client: "web" });
    if (mode === "reset") return api(AUTH + "reset", { nickname: who, code, password: pass });
    try {
      return await api(AUTH + "login", { nickname: who, password: pass, client: "web" });
    } catch (e) {
      // Пилот без аккаунта входит здесь же — позывным и кодом доступа.
      if (!(e instanceof ApiError) || e.code !== "bad_credentials") throw e;
      try {
        return await api("/api/pilots/login", { callsign: who, pin: pass });
      } catch (e2) {
        throw e2 instanceof ApiError && e2.status === 429 ? new ApiError(429, "pin_locked", e2.wait || 30) : e;
      }
    }
  };

  const byGoogle = async (credential: string) => {
    if (busy) return;
    setBusy(true);
    setNote(null);
    try {
      const r = await api<{ new?: boolean; nickname: string; email: string }>(AUTH + "google", { credential, keep_current: only, client: "web" });
      if (r.new) {
        go("google");
        setGoogle({ credential, email: r.email });
        if (!only) setNick(r.nickname);
      } else onDone(await fetchMe());
    } catch (e) {
      setNote({ text: errorText(e, info?.password_min), bad: true });
    } finally {
      setBusy(false);
    }
  };

  const submit = async (ev: React.FormEvent) => {
    ev.preventDefault();
    if (busy) return;
    setBusy(true);
    setNote(null);
    try {
      if (mode === "forgot") {
        const r = await api<{ expires_minutes: number }>(AUTH + "forgot", { nickname: nick.trim() });
        go("reset");
        setNote({ text: ta("sent", r.expires_minutes) });
        return;
      }
      await enter();
      onDone(await fetchMe());
    } catch (e) {
      if (e instanceof ApiError && e.code === "pin_needed") setPin("");
      else setNote({ text: errorText(e, info?.password_min), bad: true });
    } finally {
      setBusy(false);
    }
  };

  const tabs = only || mode === "google" ? [] : (["login", "reg", "code"] as const);
  const mailOff = mode === "forgot" && !info?.mail;
  const button = { login: "login", reg: only ? "make" : "reg", code: "login", forgot: "send_code", reset: "save_pass", google: "make" }[mode];
  return (
    <form className="ce-account" onSubmit={(e) => void submit(e)}>
      {tabs.length ? (
        <div className="ce-modes" role="tablist">
          {tabs.map((m) => (
            <button
              key={m}
              type="button"
              role="tab"
              aria-selected={mode === m}
              className={`ce-btn ${mode === m ? "sel" : "ghost"}`}
              onClick={() => go(m)}
            >
              {ta(m === "code" ? "by_code" : m)}
            </button>
          ))}
        </div>
      ) : null}
      {mode === "forgot" ? <p className="ce-muted">{ta(mailOff ? "forgot_off" : "forgot_about")}</p> : null}
      {mode === "google" ? <p className="ce-muted">{ta("google_nick", google.email || "Google")}</p> : null}
      {mode !== "code" ? (
        <label className="ce-field">
          <span>{ta("nick")}</span>
          <input type="text" autoComplete="username" maxLength={32} value={nick} onChange={(e) => setNick(e.target.value)} autoFocus />
        </label>
      ) : null}
      {mode === "code" || mode === "reset" ? (
        <label className="ce-field">
          <span>{ta("code")}</span>
          <input type="text" name="code" autoComplete="one-time-code" maxLength={16} value={code} onChange={(e) => setCode(e.target.value)} />
        </label>
      ) : null}
      {mode === "login" || mode === "reg" || mode === "reset" ? (
        <PasswordField
          key={mode}
          name="password"
          label={mode === "login" ? ta("pass_login") : ta("pass_new", info?.password_min ?? PASSWORD_MIN)}
          fresh={mode !== "login"}
          value={pass}
          onChange={setPass}
        />
      ) : null}
      {mode === "reg" || mode === "reset" ? (
        <button
          type="button"
          className="ce-btn ghost"
          onClick={() => {
            const p = generatePinCode(12);
            setPass(p);
            setNote({ text: `${p} — ${ta("gen_note")}` });
          }}
        >
          🎲 {ta("gen")}
        </button>
      ) : null}
      {(mode === "reg" || mode === "google") && mine && !only ? (
        <label className="acc-check">
          <input type="checkbox" checked={keep} onChange={(e) => setKeep(e.target.checked)} />
          {ta("keep", mine)}
        </label>
      ) : null}
      {(mode === "reg" || mode === "google") && info?.public ? (
        <fieldset className="acc-consent">
          <legend>{ta("consent")}</legend>
          {["self", "parent"].map((c) => (
            <label key={c} className="acc-check">
              <input type="radio" name="consent" value={c} checked={consent === c} onChange={() => setConsent(c)} />
              {ta(`consent_${c}`)}
            </label>
          ))}
        </fieldset>
      ) : null}
      {(mode === "reg" || mode === "google") && pin !== null ? (
        <>
          <p role="status">{ta("pin_about", nick.trim())}</p>
          <PasswordField name="pin" label={ta("pin")} value={pin} onChange={setPin} />
        </>
      ) : null}
      {note ? (
        <p className={note.bad ? "acc-bad" : "acc-note"} role={note.bad ? "alert" : "status"}>
          {note.text}
        </p>
      ) : null}
      <div className="ce-wiz-nav">
        {onBack || mode === "forgot" || mode === "reset" || mode === "google" ? (
          <button
            type="button"
            className="ce-btn ghost"
            onClick={() => (mode === "google" ? go(first) : mode === "forgot" || mode === "reset" ? go("login") : onBack?.())}
          >
            ‹ {ta("back")}
          </button>
        ) : null}
        {mailOff ? null : (
          <button type="submit" className="ce-btn primary" disabled={busy}>
            {ta(button)} <kbd>Enter</kbd>
          </button>
        )}
      </div>
      {mode === "login" ? (
        <button type="button" className="acc-link" onClick={() => go("forgot")}>
          {ta("forgot")}
        </button>
      ) : null}
      {info?.google && (mode === "login" || mode === "reg") ? (
        <GoogleButton clientId={info.google} text={mode === "reg" ? "signup_with" : "signin_with"} onCredential={(c) => void byGoogle(c)} />
      ) : null}
    </form>
  );
}
