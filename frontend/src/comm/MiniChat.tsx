/** Личная переписка в окне поверх отсеков: остаётся на экране при переходах по кораблю. */
import { lazy, Suspense, useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { t } from "../i18n";
import { MINI_CHAT_EVENT } from "./commApi";
import { badge } from "./DmList";
import "./miniKeys";
import "./comm.css";

const MiniWindow = lazy(() => import("./MiniWindow"));

type Saved = { open: boolean; room: number };
const key = (pilot: string) => `st_mini_chat:${pilot}`;
function load(pilot: string): Saved {
  try {
    return { open: false, room: 0, ...(JSON.parse(localStorage.getItem(key(pilot)) || "{}") as Partial<Saved>) };
  } catch {
    return { open: false, room: 0 };
  }
}

/** `floating` — кнопке негде жить: в опытном виде нет шапки. */
export function MiniChatButton({ unread, floating }: { unread: number; floating?: boolean }) {
  const button = (
    <button
      type="button"
      className={`hud-btn mini-chat-btn${floating ? " floating" : ""}${unread ? " amber" : ""}`}
      data-testid="mini-chat-btn"
      title={t("Окно переписки поверх отсеков")}
      aria-label={t("Окно переписки поверх отсеков")}
      onClick={() => window.dispatchEvent(new CustomEvent(MINI_CHAT_EVENT))}
    >
      ✉{badge(unread)}
    </button>
  );
  return floating ? createPortal(button, document.body) : button;
}

export default function MiniChat({ pilot }: { pilot: string }) {
  const [s, setS] = useState(() => load(pilot));
  useEffect(() => localStorage.setItem(key(pilot), JSON.stringify(s)), [pilot, s]);
  useEffect(() => {
    const on = (e: Event) => {
      const room = Number((e as CustomEvent).detail) || 0;
      setS((x) => (room ? { open: true, room } : { ...x, open: !x.open }));
    };
    window.addEventListener(MINI_CHAT_EVENT, on);
    return () => window.removeEventListener(MINI_CHAT_EVENT, on);
  }, []);
  if (!s.open) return null;
  return (
    <Suspense fallback={null}>
      <MiniWindow room={s.room} onRoom={(room) => setS({ open: true, room })} onClose={() => setS((x) => ({ ...x, open: false }))} />
    </Suspense>
  );
}
