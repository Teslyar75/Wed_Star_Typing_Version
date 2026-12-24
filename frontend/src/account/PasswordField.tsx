import { useState } from "react";
import { ta } from "./texts";

type Props = { label: string; value: string; onChange: (v: string) => void; fresh?: boolean; name: string };

/** Пароль с «глазом»; у нового — подсказка браузеру предложить надёжный. */
export default function PasswordField({ label, value, onChange, fresh = false, name }: Props) {
  const [open, setOpen] = useState(false);
  return (
    <label className="ce-field">
      <span>{label}</span>
      <div className="ce-pin-wrap">
        <input
          type={open ? "text" : "password"}
          name={name}
          autoComplete={fresh ? "new-password" : "current-password"}
          maxLength={128}
          value={value}
          onChange={(e) => onChange(e.target.value)}
        />
        <button
          type="button"
          className="ce-btn ghost ce-pin-eye"
          onClick={() => setOpen(!open)}
          title={ta(open ? "hide" : "show")}
          aria-label={ta(open ? "hide" : "show")}
        >
          {open ? "🙈" : "👁"}
        </button>
      </div>
    </label>
  );
}
