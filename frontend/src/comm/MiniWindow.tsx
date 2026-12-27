import { useEffect, useRef, useState, type PointerEvent } from "react";
import { createPortal } from "react-dom";
import { onLangChange, t } from "../i18n";
import { ChatView } from "./ChatView";
import { DmList } from "./DmList";
import { MINI_CLASS, MINI_KEY } from "./miniKeys";
import { useComm } from "./useComm";
import "../orion/orion.css";
import "./comm.css";

const PLACE = "st_mini_chat_place";
type Place = { x: number; y: number } | null;

/** Окно целиком остаётся на экране: иначе после смены размера браузера его не достать. */
export function fit(p: { x: number; y: number }, w: number, h: number, vw = innerWidth, vh = innerHeight) {
  return { x: Math.max(0, Math.min(p.x, vw - w)), y: Math.max(0, Math.min(p.y, vh - h)) };
}

export default function MiniWindow({ room, onRoom, onClose }: { room: number; onRoom: (id: number) => void; onClose: () => void }) {
  const c = useComm(room, false);
  const box = useRef<HTMLElement | null>(null);
  const [place, setPlace] = useState<Place>(() => {
    try {
      return JSON.parse(localStorage.getItem(PLACE) || "null") as Place;
    } catch {
      return null;
    }
  });
  const [, repaint] = useState(0);
  useEffect(() => onLangChange(() => repaint((n) => n + 1)), []);
  const dm = c.state?.dms.find((d) => d.id === room);
  useEffect(() => {
    if (c.state && room && !dm) onRoom(0); // диалог исчез или это окно другого пилота
  }, [c.state, room, dm, onRoom]);

  useEffect(() => {
    const el = box.current!;
    const keep = () => setPlace((p) => p && fit(p, el.offsetWidth, el.offsetHeight));
    keep();
    window.addEventListener("resize", keep);
    const esc = (e: Event) => {
      if ((e as CustomEvent<{ key: string }>).detail.key !== "Escape" || e.defaultPrevented) return;
      e.preventDefault();
      const top = el.querySelector<HTMLElement>(".orion-viewer"); // вопрос или картинка поверх ленты
      if (top) top.click();
      else onClose();
    };
    el.addEventListener(MINI_KEY, esc);
    return () => {
      window.removeEventListener("resize", keep);
      el.removeEventListener(MINI_KEY, esc);
    };
  }, [onClose]);

  const drag = (e: PointerEvent<HTMLElement>) => {
    if ((e.target as Element).closest("button")) return;
    const el = box.current!;
    const r = el.getBoundingClientRect();
    const [dx, dy] = [e.clientX - r.left, e.clientY - r.top];
    const bar = e.currentTarget;
    bar.setPointerCapture(e.pointerId);
    let last: Place = null;
    const move = (m: globalThis.PointerEvent) => setPlace((last = fit({ x: m.clientX - dx, y: m.clientY - dy }, r.width, r.height)));
    const up = () => {
      bar.removeEventListener("pointermove", move);
      if (last) localStorage.setItem(PLACE, JSON.stringify(last));
    };
    bar.addEventListener("pointermove", move);
    bar.addEventListener("lostpointercapture", up, { once: true });
  };

  // вне разметки корабля: её общие стили вернули бы окно в поток страницы
  return createPortal(
    <section
      ref={box}
      className={`${MINI_CLASS} comm-panel`}
      data-testid="mini-chat"
      aria-label={t("Личные")}
      style={place ? { left: place.x, top: place.y, right: "auto", bottom: "auto" } : undefined}
    >
      <header className="mini-chat-bar" onPointerDown={drag}>
        {dm ? <button type="button" className="hud-btn orion-mini" data-testid="mini-back" aria-label={t("Личные")} title={t("Личные")} onClick={() => onRoom(0)}>‹</button> : null}
        <b className={dm ? `comm-acc-${dm.pilot.accent}` : ""}>{dm ? dm.pilot.callsign : `✉ ${t("Личные")}`}</b>
        {c.online === false ? <span className="comm-link err">{t("comm_link_off")}</span> : null}
        <button type="button" className="hud-btn orion-mini" data-testid="mini-close" aria-label={t("Свернуть")} title={t("Свернуть")} onClick={onClose}>—</button>
      </header>
      {c.guest ? (
        <p className="orion-empty">{t("comm_need_crew")}</p>
      ) : dm ? (
        <ChatView key={room} c={c} room={room} slug="" dm={dm} auto={false} tools={false} />
      ) : (
        <div className="comm-side"><DmList c={c} room={0} onPick={onRoom} /></div>
      )}
    </section>,
    document.body,
  );
}
