/** «Аккаунт» → вход через Google: привязать к своему аккаунту или отвязать. */
import { useState } from "react";
import { api, AUTH, errorText, type Info } from "./api";
import GoogleButton from "./GoogleButton";
import PasswordField from "./PasswordField";
import { ta } from "./texts";

export default function GoogleCard({ info, onChange }: { info: Info; onChange: () => void }) {
  const [open, setOpen] = useState(false);
  const [pass, setPass] = useState("");
  const [error, setError] = useState("");
  if (!info.google && !info.google_as) return null;

  const run = (url: string, body: object) => {
    setError("");
    api(AUTH + url, { ...body, password: pass }).then(
      () => {
        setOpen(false);
        setPass("");
        onChange();
      },
      (e: unknown) => setError(errorText(e)),
    );
  };
  const linked = !!info.google_as;
  return (
    <section className="inst-panel ach-section" data-acc="google">
      <h3>Google</h3>
      <p>{linked ? <strong>{info.google_as}</strong> : ta("google_about")}</p>
      {linked && !info.has_password ? <p className="muted">{ta("e_need_password")}</p> : null}
      {open ? (
        <form
          className="acc-edit"
          onSubmit={(e) => {
            e.preventDefault();
            if (linked) run("google/unlink", {});
          }}
        >
          <PasswordField name="google-pass" label={ta("pass_now")} value={pass} onChange={setPass} />
          {linked ? (
            <button type="submit" className="hud-btn amber">
              {ta("unlink")}
            </button>
          ) : (
            <GoogleButton clientId={info.google} onCredential={(credential) => run("google/link", { credential })} />
          )}
          <button type="button" className="hud-btn" onClick={() => setOpen(false)}>
            {ta("cancel")}
          </button>
        </form>
      ) : linked && !info.has_password ? null : (
        <button type="button" className="hud-btn" onClick={() => setOpen(true)}>
          {ta(linked ? "unlink" : "google_link")}
        </button>
      )}
      {error ? (
        <p role="alert" className="acc-bad">
          {error}
        </p>
      ) : null}
    </section>
  );
}
