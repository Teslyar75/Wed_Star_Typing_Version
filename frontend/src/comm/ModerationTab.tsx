/** Жалобы, запреты писать и назначение модераторов. */
import { useCallback, useEffect, useState } from "react";
import { t } from "../i18n";
import { fmtWhen } from "../chat/crewChatUi";
import { commApi, commErr, fileUrl, type CommModeration } from "./commApi";
import { roomName } from "./rooms";

export function ModerationTab({ onOpen }: { onOpen: (img: string) => void }) {
  const [d, setD] = useState<CommModeration | null>(null);
  const [note, setNote] = useState("");
  const [name, setName] = useState("");
  const run = useCallback((p: Promise<CommModeration>) => {
    p.then((x) => {
      setD(x);
      setNote("");
    }, (e) => setNote(commErr(e)));
  }, []);
  useEffect(() => run(commApi.moderation()), [run]);

  return (
    <div className="comm-mod" data-testid="comm-moderation">
      {note ? <div className="orion-note" role="status">{note}</div> : null}
      {d && !d.reports.length ? <p className="orion-empty">{t("Жалоб нет")}</p> : null}
      {d?.reports.map((r) => (
        <article key={r.id} className="orion-msg" data-testid="comm-report">
          <div className="orion-msg-head">
            <b>{r.callsign}</b>
            <span className="comm-when">
              {fmtWhen(r.ts)} · {r.room === "dm" ? t("личный диалог") : roomName(r.room)} · {t("Жалоб: {0}").replace("{0}", String(r.count))}
              {r.hidden ? ` · ${t("Скрыто до решения модератора")}` : ""}
            </span>
          </div>
          <div className="orion-msg-text">{r.text}</div>
          {r.deleted ? <p className="comm-void">{t("Сообщение удалено")}</p> : null}
          <div className="comm-pics">
            {r.files.map((f) => (
              <button key={f.id} type="button" className="comm-pic" aria-label={t("Картинка")} onClick={() => onOpen(fileUrl(f.id, "image"))}>
                <img src={fileUrl(f.id, "thumb")} alt="" />
              </button>
            ))}
          </div>
          {r.reasons.length ? <p className="comm-void">«{r.reasons.join("», «")}»</p> : null}
          <div className="comm-menu">
            <button type="button" className="hud-btn orion-mini" onClick={() => run(commApi.decide(r.id, "keep"))}>{t("Оставить")}</button>
            <button type="button" className="hud-btn orion-mini amber" onClick={() => run(commApi.decide(r.id, "delete"))}>{t("Удалить")}</button>
            <button type="button" className="hud-btn orion-mini" onClick={() => run(commApi.mute(r.author, 24))}>{t("Запретить писать на сутки")}</button>
            <button type="button" className="hud-btn orion-mini" onClick={() => run(commApi.mute(r.author, 24 * 7))}>{t("Запретить писать на неделю")}</button>
          </div>
        </article>
      ))}
      {d?.mutes.length ? <h3>{t("Не могут писать")}</h3> : null}
      {d?.mutes.map((m) => (
        <p key={m.id} className="comm-line">
          {m.callsign} — {new Date(m.until * 1000).toLocaleString()}
          <button type="button" className="hud-btn orion-mini" onClick={() => run(commApi.mute(m.id, 0))}>{t("Разрешить писать")}</button>
        </p>
      ))}
      {d?.admin ? (
        <>
          <h3>{t("Модераторы")}</h3>
          {d.moderators.map((m) => (
            <p key={m.id} className="comm-line">
              {m.callsign}
              <button type="button" className="hud-btn orion-mini" onClick={() => run(commApi.appoint(m.callsign, false))}>{t("Снять")}</button>
            </p>
          ))}
          <form
            className="comm-line"
            onSubmit={(e) => {
              e.preventDefault();
              if (name.trim()) run(commApi.appoint(name.trim(), true));
              setName("");
            }}
          >
            <input className="comm-search" value={name} placeholder={t("Позывной пилота")} aria-label={t("Позывной пилота")} onChange={(e) => setName(e.target.value)} />
            <button type="submit" className="hud-btn">{t("Назначить модератором")}</button>
          </form>
        </>
      ) : null}
    </div>
  );
}
