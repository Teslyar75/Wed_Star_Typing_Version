/** Список личных диалогов: начать новый по позывному, выбрать, снять блокировку. */
import { useState } from "react";
import { t } from "../i18n";
import { commApi, commErr } from "./commApi";
import type { Comm } from "./useComm";

export const badge = (n: number) => (n ? <span className="comm-badge">{n > 99 ? "99+" : n}</span> : null);

export function DmList({ c, room, onPick }: { c: Comm; room: number; onPick: (id: number) => void }) {
  const [callsign, setCallsign] = useState("");
  const [note, setNote] = useState("");
  const s = c.state;
  const open = async () => {
    if (!callsign.trim()) return;
    setNote("");
    try {
      const r = await commApi.dm({ callsign: callsign.trim() });
      c.lists(r);
      setCallsign("");
      onPick(r.id);
    } catch (e) {
      setNote(commErr(e));
    }
  };
  return (
    <>
      {s?.me.dm ? (
        <form
          className="comm-line"
          onSubmit={(e) => {
            e.preventDefault();
            void open();
          }}
        >
          <input className="comm-search" data-testid="comm-dm-name" value={callsign} placeholder={t("Позывной пилота")} aria-label={t("Позывной пилота")} onChange={(e) => setCallsign(e.target.value)} />
          <button type="submit" className="hud-btn" data-testid="comm-dm-open" title={t("Начать диалог")} aria-label={t("Начать диалог")}>＋</button>
        </form>
      ) : s ? (
        <p className="comm-void">{t("Личные сообщения для этого аккаунта отключены.")}</p>
      ) : null}
      {note ? <div className="orion-note" role="status">{note}</div> : null}
      {s?.dms.map((d) => (
        <button key={d.id} type="button" className={`comm-room${d.id === room ? " on" : ""}`} data-testid="comm-dm" onClick={() => onPick(d.id)}>
          <span>
            <b className={`comm-acc-${d.pilot.accent}`}>{d.pilot.callsign}</b>
            <small>{d.status === "request" ? t("Запрос на переписку") : d.last || (d.last_ts ? "🖼" : "")}</small>
          </span>
          {badge(d.blocked ? 0 : d.unread)}
        </button>
      ))}
      {s?.blocked.length ? <h3>{t("Заблокированные")}</h3> : null}
      {s?.blocked.map((b) => (
        <p key={b.id} className="comm-line">
          {b.callsign}
          <button type="button" className="hud-btn orion-mini" onClick={() => commApi.block(b.id, false).then(c.setState, (e) => setNote(commErr(e)))}>{t("Разблокировать")}</button>
        </p>
      ))}
    </>
  );
}
