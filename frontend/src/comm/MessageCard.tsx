/** Одно сообщение: текст или его перевод, картинки, ответ, реакции и действия. */
import { memo, useState } from "react";
import { t } from "../i18n";
import { CopyBtn, SpeakBtn, fmtWhen } from "../chat/crewChatUi";
import { fileUrl, wantsTranslation, type CommMsg } from "./commApi";
import { richText } from "./richText";

export type MsgActions = {
  reply: (m: CommMsg) => void;
  edit: (m: CommMsg) => void;
  remove: (m: CommMsg) => void;
  report: (m: CommMsg) => void;
  react: (m: CommMsg, emoji: string) => void;
  translate: (m: CommMsg) => void;
  jump: (id: number) => void;
  open: (img: string) => void;
  dm?: (m: CommMsg) => void;
  block: (m: CommMsg) => void;
  modRemove?: (m: CommMsg) => void;
};

type Props = {
  m: CommMsg;
  lang: string;
  autoTr: boolean;
  canTranslate: boolean;
  canWrite: boolean;
  reactions: string[];
  marked?: boolean;
  on: MsgActions;
};

export const MessageCard = memo(function MessageCard({ m, lang, autoTr, canTranslate, canWrite, reactions, marked, on }: Props) {
  const [menu, setMenu] = useState<"" | "react" | "more">("");
  const [flip, setFlip] = useState<boolean | null>(null); // пилот сам выбрал: перевод или оригинал
  const wantTr = flip ?? autoTr;
  const done = m.tr?.state === "ok" ? m.tr.text : "";
  const text = wantTr && done ? done : m.text;
  const live = !m.deleted && !m.hidden;
  const askable = canTranslate && (Boolean(done) || m.tr?.state === "fail" || wantsTranslation(m, lang));
  const act = (fn: (x: CommMsg) => void) => () => {
    setMenu("");
    fn(m);
  };

  return (
    <article
      className={`orion-msg comm-msg${m.mine ? " mine" : ""}${marked ? " marked" : ""}`}
      data-testid="comm-msg"
      data-mine={m.mine ? "1" : "0"}
      data-id={m.id}
    >
      <div className="orion-msg-head">
        <b className={`comm-call comm-acc-${m.accent}`}>
          {m.callsign}
          {m.mine ? " ▸" : ""}
        </b>
        <span className="comm-when">
          {fmtWhen(m.ts)}
          {m.edited && live ? ` · ${t("изменено")}` : ""}
        </span>
        {live ? (
          <span className="orion-msg-tools">
            {askable ? (
              <button
                type="button"
                className="hud-btn orion-mini"
                data-testid="comm-tr"
                aria-pressed={wantTr && Boolean(done)}
                onClick={() => {
                  setFlip(!(wantTr && done));
                  if (!done) on.translate(m);
                }}
              >
                ⇄ {wantTr && done ? t("Оригинал") : t("Перевести")}
              </button>
            ) : null}
            {canWrite ? (
              <>
                <button type="button" className="hud-btn orion-mini" data-testid="comm-reply" title={t("Ответить")} aria-label={t("Ответить")} onClick={act(on.reply)}>
                  ↩
                </button>
                <button type="button" className="hud-btn orion-mini" title={t("Реакция")} aria-label={t("Реакция")} aria-expanded={menu === "react"} onClick={() => setMenu(menu === "react" ? "" : "react")}>
                  ☺
                </button>
              </>
            ) : null}
            <button type="button" className="hud-btn orion-mini" data-testid="comm-more" title={t("Ещё")} aria-label={t("Ещё")} aria-expanded={menu === "more"} onClick={() => setMenu(menu === "more" ? "" : "more")}>
              ⋯
            </button>
          </span>
        ) : null}
      </div>

      {menu === "react" ? (
        <div className="comm-menu" role="group" aria-label={t("Реакция")}>
          {reactions.map((e) => (
            <button key={e} type="button" className="comm-emoji" onClick={() => { setMenu(""); on.react(m, e); }}>
              {e}
            </button>
          ))}
        </div>
      ) : null}
      {menu === "more" ? (
        <div className="comm-menu" data-testid="comm-menu">
          {text ? <CopyBtn text={text} /> : null}
          {text ? <SpeakBtn text={text} /> : null}
          {m.mine ? (
            <>
              <button type="button" className="hud-btn orion-mini" onClick={act(on.edit)}>{t("Изменить")}</button>
              <button type="button" className="hud-btn orion-mini" onClick={act(on.remove)}>{t("Удалить")}</button>
            </>
          ) : (
            <>
              {on.dm ? <button type="button" className="hud-btn orion-mini" onClick={act(on.dm)}>{t("Написать лично")}</button> : null}
              <button type="button" className="hud-btn orion-mini" onClick={act(on.report)}>{t("Пожаловаться")}</button>
              <button type="button" className="hud-btn orion-mini" onClick={act(on.block)}>{t("Заблокировать")}</button>
              {on.modRemove ? <button type="button" className="hud-btn orion-mini" onClick={act(on.modRemove)}>{t("Удалить")}</button> : null}
            </>
          )}
        </div>
      ) : null}

      {m.deleted || (m.hidden && !m.mine) ? (
        <p className="comm-void">{m.deleted ? t("Сообщение удалено") : t("Скрыто до решения модератора")}</p>
      ) : (
        <>
          {m.hidden ? <p className="comm-void">{t("Скрыто до решения модератора")}</p> : null}
          {m.reply ? (
            <button type="button" className="comm-quote" disabled={m.reply.gone} onClick={() => on.jump(m.reply!.id)}>
              {m.reply.gone ? t("Сообщение удалено") : <><b>{m.reply.callsign}</b> {m.reply.text || "🖼"}</>}
            </button>
          ) : null}
          {text ? <div className="orion-msg-text comm-md">{richText(text)}</div> : null}
          {wantTr && canTranslate && m.tr?.state === "fail" ? <p className="comm-void">{t("Перевод недоступен")}</p> : null}
          {m.files.length || m.images.length ? (
            <div className="comm-pics">
              {m.files.map((f) => (
                <button key={f.id} type="button" className="comm-pic" data-testid="comm-pic" aria-label={t("Картинка")} onClick={() => on.open(fileUrl(f.id, "image"))}>
                  <img src={fileUrl(f.id, "thumb")} alt="" loading="lazy" style={{ aspectRatio: `${f.w} / ${f.h}` }} />
                </button>
              ))}
              {m.images.map((src, i) => (
                <button key={i} type="button" className="comm-pic" aria-label={t("Картинка")} onClick={() => on.open(src)}>
                  <img src={src} alt="" />
                </button>
              ))}
            </div>
          ) : null}
          {m.reactions.length ? (
            <div className="comm-reacts">
              {m.reactions.map((r) => (
                <button key={r.e} type="button" className={`comm-emoji${r.mine ? " mine" : ""}`} disabled={!canWrite} aria-pressed={r.mine} onClick={() => on.react(m, r.e)}>
                  {r.e} {r.n}
                </button>
              ))}
            </div>
          ) : null}
        </>
      )}
    </article>
  );
});
