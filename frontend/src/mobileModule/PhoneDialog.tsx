/** «На телефон»: QR-код страницы установки. Одно окно на все мобильные приложения. */
import { useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import { getLang, t } from "../i18n";
import APPS from "./phoneApps.json";
import { MODULES, usePhone, type ModuleId } from "./mobileModuleStore";

const IDS: ModuleId[] = ["radio", "player", "reader", "courses", "languages"];

/** Строки кода — шестнадцатеричные числа шириной size бит (старший бит слева). */
export function qrPath(size: number, rows: string[]): string {
  return rows.map((hex, y) => {
    const bits = [...hex].map((c) => parseInt(c, 16).toString(2).padStart(4, "0")).join("").slice(-size);
    return [...bits].map((b, x) => (b === "1" ? `M${x} ${y}h1v1h-1z` : "")).join("");
  }).join("");
}

export function QrCode({ url, size, rows }: { url: string; size: number; rows: string[] }) {
  return (
    <svg className="phone-qr" viewBox={`-3 -3 ${size + 6} ${size + 6}`} role="img" aria-label={`QR: ${url}`} shapeRendering="crispEdges">
      <rect x="-3" y="-3" width={size + 6} height={size + 6} fill="#fff" />
      <path d={qrPath(size, rows)} fill="#000" />
    </svg>
  );
}

export default function PhoneDialog() {
  const { app, show } = usePhone();
  const box = useRef<HTMLDivElement>(null);
  const open = app !== null;
  useEffect(() => {
    if (!open) return;
    const back = document.activeElement as HTMLElement | null;
    box.current?.focus();
    return () => back?.focus?.();
  }, [open]);
  if (!app) return null;
  const { url, size, rows } = APPS[app];
  const link = `${url}&lang=${getLang()}`;
  return createPortal(
    <div className="phone-back" onPointerDown={(e) => { if (e.target === e.currentTarget) show(null); }}>
      <div
        ref={box}
        className="phone-box"
        role="dialog"
        aria-modal="true"
        aria-labelledby="phone-title"
        tabIndex={-1}
        data-testid="phone-dialog"
        onKeyDown={(e) => {
          e.stopPropagation(); // клавиши программы под окном молчат
          if (e.key === "Escape") show(null);
        }}
      >
        <div className="phone-head">
          <h3 id="phone-title">📲 {t("phone_get")}</h3>
          <button type="button" className="mm-btn" aria-label={t("phone_close")} title={t("phone_close")} onClick={() => show(null)}>✕</button>
        </div>
        <div className="phone-apps">
          {IDS.map((id) => (
            <button key={id} type="button" className={`hud-btn ${id === app ? "amber" : ""}`} aria-pressed={id === app} onClick={() => show(id)}>
              {MODULES[id].icon} {t(id === "languages" ? "languages" : MODULES[id].label)}
            </button>
          ))}
        </div>
        <QrCode url={url} size={size} rows={rows} />
        <ol>
          <li>{t("phone_step1")}</li>
          <li>{t("phone_step2")}</li>
          <li>{t("phone_step3")}</li>
        </ol>
        <a className="hud-btn ok" href={link} target="_blank" rel="noopener noreferrer">{t("phone_open")}</a>
      </div>
    </div>,
    document.body,
  );
}
