/** Открытая комната или диалог: поиск, лента, действия с сообщениями и поле ввода. Общая для «Эфира» и окна. */
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { t } from "../i18n";
import { speakUtterance, stopSpeaking } from "../english/speak";
import { MediaViewer } from "../chat/crewChatUi";
import { commApi, commErr, exportCommBlob, openMiniChat, type CommDm, type CommExportFmt, type CommMsg } from "./commApi";
import { Composer } from "./Composer";
import { MessageCard, type MsgActions } from "./MessageCard";
import { isLanguageRoom, speechOf } from "./rooms";
import type { Comm } from "./useComm";

type Props = {
  c: Comm;
  room: number;
  /** Общая комната; у личного диалога пусто. */
  slug: string;
  dm?: CommDm;
  auto: boolean;
  onAuto?: () => void;
  /** Строка поиска, озвучки и выгрузки; в маленьком окне её нет. */
  tools?: boolean;
  onDm?: (pilotId: number) => void;
};

/** Монтируется заново на каждую комнату (`key={room}`): черновик и поиск не переезжают в чужую. */
export function ChatView({ c, room, slug, dm, auto, onAuto, tools = true, onDm }: Props) {
  const { state, items, edge, lang, show } = c;
  const moderator = Boolean(state?.me.moderator);
  const [note, setNote] = useState("");
  const [query, setQuery] = useState("");
  const [found, setFound] = useState<CommMsg[] | null>(null);
  const [reply, setReply] = useState<CommMsg | null>(null);
  const [edit, setEdit] = useState<CommMsg | null>(null);
  const [asking, setAsking] = useState<{ kind: "remove" | "report" | "block"; m: CommMsg } | null>(null);
  const [reason, setReason] = useState("");
  const [img, setImg] = useState("");
  const [mark, setMark] = useState(0);
  const [dropped, setDropped] = useState<File[]>([]);
  const [over, setOver] = useState(false);
  const [ttsOn, setTtsOn] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);

  // --- прокрутка: внизу держимся внизу, при подгрузке истории остаёмся на месте
  const list = useRef<HTMLDivElement | null>(null);
  const stick = useRef(true);
  const keep = useRef(0); // высота ленты до подгрузки старых
  useEffect(() => {
    stick.current = true;
  }, [room]);
  useLayoutEffect(() => {
    const el = list.current;
    if (!el) return;
    if (keep.current) {
      el.scrollTop += el.scrollHeight - keep.current;
      keep.current = 0;
    } else if (mark) el.querySelector(`[data-id="${mark}"]`)?.scrollIntoView({ block: "center" });
    else if (stick.current && !found) el.scrollTop = el.scrollHeight;
  }, [items, found, mark]);
  const loading = useRef(false);
  const more = async (dir: "before" | "after") => {
    if (loading.current || !items.length || found) return;
    loading.current = true;
    if (dir === "before") keep.current = list.current?.scrollHeight ?? 0;
    setMark(0);
    await show(dir === "before" ? { before: items[0].id } : { after: items[items.length - 1].id });
    loading.current = false;
  };
  const onScroll = () => {
    const el = list.current;
    if (!el || found) return;
    stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 60;
    if (el.scrollTop < 80 && edge.older) void more("before");
    if (stick.current && edge.newer) void more("after");
  };
  const toEnd = () => {
    setMark(0);
    setFound(null);
    setQuery("");
    stick.current = true;
    void show();
  };

  // --- поиск на сервере
  useEffect(() => {
    if (query.trim().length < 2 || !room) return setFound(null);
    const ctl = new AbortController();
    const id = window.setTimeout(() => {
      commApi.search(room, query, lang, ctl.signal).then(
        (r) => setFound([...r.items].reverse()),
        (e) => !ctl.signal.aborted && setNote(commErr(e)),
      );
    }, 300);
    return () => {
      ctl.abort();
      window.clearTimeout(id);
    };
  }, [query, room, lang]);

  // --- озвучка новых чужих сообщений
  const spoken = useRef(0);
  useEffect(() => {
    const last = items[items.length - 1];
    if (!last) return;
    if (!ttsOn || !spoken.current) {
      spoken.current = last.id;
      return;
    }
    if (last.id <= spoken.current) return;
    spoken.current = last.id;
    if (last.mine || !last.text) return;
    stopSpeaking();
    speakUtterance({ text: last.text.slice(0, 1000), lang: last.lang || undefined });
  }, [items, ttsOn]);

  // --- действия
  const go = useCallback(async (work: () => Promise<unknown>) => {
    setNote("");
    try {
      await work();
    } catch (e) {
      setNote(commErr(e));
    }
  }, []);
  const { put, translate, lists, setState, setItems } = c;
  const actions = useMemo<MsgActions>(
    () => ({
      reply: (m) => (setEdit(null), setReply(m)),
      edit: (m) => (setReply(null), setEdit(m)),
      remove: (m) => setAsking({ kind: "remove", m }),
      report: (m) => (setReason(""), setAsking({ kind: "report", m })),
      block: (m) => setAsking({ kind: "block", m }),
      react: (m, e) => void go(async () => put(await commApi.react(m.id, e))),
      translate: (m) => void go(() => translate([m.id])),
      jump: (id) => {
        setFound(null);
        setQuery("");
        stick.current = false;
        setMark(id);
        void show({ around: id });
      },
      open: setImg,
      dm: onDm ? (m) => onDm(m.author) : undefined,
      modRemove: moderator && slug ? (m) => void go(() => commApi.decide(m.id, "delete")) : undefined,
    }),
    [go, put, translate, show, onDm, moderator, slug],
  );
  const confirm = () => {
    if (!asking) return;
    const { kind, m } = asking;
    setAsking(null);
    void go(async () => {
      if (kind === "remove") {
        await commApi.remove(m.id);
        put({ ...m, deleted: true, text: "", files: [], images: [], reactions: [], reply: null, tr: null });
      } else if (kind === "report") {
        await commApi.report(m.id, reason);
        setNote(t("Жалоба отправлена модераторам."));
      } else {
        setState(await commApi.block(m.author, true));
        if (slug) setItems((xs) => xs.filter((x) => x.author !== m.author));
      }
    });
  };
  const doExport = (fmt: CommExportFmt) => {
    const { blob, name } = exportCommBlob(found ?? items, fmt);
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = name;
    a.click();
    URL.revokeObjectURL(a.href);
    setExportOpen(false);
  };

  const open = !dm || (!dm.blocked && (dm.status === "ok" || (dm.status === "sent" && c.loaded === room && !items.length)));
  const canTranslate = Boolean(slug) || Boolean(dm?.tr_mine && dm.tr_other);
  const shown = found ?? items;

  return (
    <div
      className="comm-main"
      onDragOver={(e) => {
        if (!open || !e.dataTransfer.types.includes("Files")) return;
        e.preventDefault();
        setOver(true);
      }}
      onDragLeave={(e) => !e.currentTarget.contains(e.relatedTarget as Node) && setOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setOver(false);
        if (open) setDropped(Array.from(e.dataTransfer.files));
      }}
    >
      {tools ? (
        <div className="comm-tools">
          <input className="comm-search" data-testid="comm-search" value={query} placeholder={t("Поиск в этом чате")} aria-label={t("Поиск в этом чате")} onChange={(e) => setQuery(e.target.value)} />
          {slug && !isLanguageRoom(slug) ? (
            <button
              type="button"
              className={"hud-btn" + (auto ? " amber" : "")}
              data-testid="comm-autotr"
              aria-pressed={auto}
              onClick={onAuto}
            >
              ⇄ {t("Автоперевод")}
            </button>
          ) : null}
          <button type="button" className={"hud-btn" + (ttsOn ? " amber" : "")} data-testid="comm-tts" aria-pressed={ttsOn} onClick={() => setTtsOn((v) => !v)}>
            {ttsOn ? t("comm_tts_on") : t("comm_tts_off")}
          </button>
          {dm ? (
            <button type="button" className="hud-btn" data-testid="comm-pop" title={t("Окно переписки поверх отсеков")} onClick={() => openMiniChat(room)}>↗ {t("В окне")}</button>
          ) : null}
          <div className="comm-export-wrap">
            <button type="button" className="hud-btn" data-testid="comm-export" aria-expanded={exportOpen} onClick={() => setExportOpen((v) => !v)}>{t("comm_export")}</button>
            {exportOpen ? (
              <div className="comm-export-menu" data-testid="comm-export-menu">
                {(["txt", "md", "html"] as CommExportFmt[]).map((f) => (
                  <button key={f} type="button" data-testid={`comm-export-${f}`} onClick={() => doExport(f)}>{f.toUpperCase()}</button>
                ))}
              </div>
            ) : null}
          </div>
        </div>
      ) : null}
      {dm ? <DmBar dm={dm} go={go} lists={lists} /> : null}
      <div className="orion-list" ref={list} data-testid="comm-list" onScroll={onScroll}>
        {edge.older && !found ? (
          <button type="button" className="hud-btn comm-more" data-testid="comm-older" onClick={() => void more("before")}>{t("Показать более ранние")}</button>
        ) : null}
        {!shown.length && (found || c.loaded === room) ? (
          <p className="orion-empty">{found ? t("Ничего не найдено") : t("Здесь пока нет сообщений. Напишите первым.")}</p>
        ) : null}
        {shown.map((m) => (
          <MessageCard key={m.id} m={m} lang={lang} autoTr={auto} canTranslate={canTranslate} canWrite={open} reactions={state?.limits.reactions ?? []} marked={m.id === mark} on={actions} />
        ))}
      </div>
      {edge.newer || found ? (
        <button type="button" className="hud-btn comm-more" data-testid="comm-end" onClick={toEnd}>{t("К новым сообщениям")} ↓</button>
      ) : null}
      {note ? <div className="orion-note" role="status" data-testid="comm-note">{note}</div> : null}
      {open && state ? (
        <Composer
          key={room}
          room={room}
          limits={state.limits}
          speech={speechOf(slug, lang)}
          pictures={state.limits.images && dm?.status !== "sent"}
          reply={reply}
          edit={edit}
          dropped={dropped}
          onDropped={() => setDropped([])}
          onCancel={() => (setReply(null), setEdit(null))}
          onSent={(m) => {
            setReply(null);
            setEdit(null);
            if (!edit) stick.current = true;
            if (found || edge.newer) toEnd();
            else put(m);
          }}
        />
      ) : null}
      {over ? <div className="comm-drop">{t("Отпустите картинку, чтобы приложить")}</div> : null}
      {asking ? (
        <div className="orion-viewer" onClick={() => setAsking(null)}>
          <div className="orion-viewer-box comm-ask" role="dialog" aria-modal="true" onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.key === "Escape" && setAsking(null)}>
            <p>
              {asking.kind === "remove"
                ? t("Удалить сообщение?")
                : asking.kind === "report"
                  ? t("Пожаловаться на сообщение пилота {0}? Модератор увидит его текст и картинки.").replace("{0}", asking.m.callsign)
                  : t("Заблокировать пилота {0}? Вы не увидите друг друга в личных, а его сообщения в общих чатах скроются.").replace("{0}", asking.m.callsign)}
            </p>
            {asking.kind === "report" ? (
              <input className="comm-search" autoFocus maxLength={300} value={reason} placeholder={t("Что не так? (необязательно)")} aria-label={t("Что не так? (необязательно)")} onChange={(e) => setReason(e.target.value)} />
            ) : null}
            <div className="comm-line">
              <button type="button" className="hud-btn amber" autoFocus={asking.kind !== "report"} data-testid="comm-confirm" onClick={confirm}>
                {asking.kind === "remove" ? t("Удалить") : asking.kind === "report" ? t("Пожаловаться") : t("Заблокировать")}
              </button>
              <button type="button" className="hud-btn" onClick={() => setAsking(null)}>{t("Отмена")}</button>
            </div>
          </div>
        </div>
      ) : null}
      {img ? <MediaViewer img={img} onClose={() => setImg("")} /> : null}
    </div>
  );
}

/** Состояние диалога: запрос, ожидание ответа, согласие на перевод. */
function DmBar({ dm, go, lists }: { dm: CommDm; go: (w: () => Promise<unknown>) => Promise<void>; lists: (x: Awaited<ReturnType<typeof commApi.answer>>) => void }) {
  const say = (s: string) => t(s).replace("{0}", dm.pilot.callsign);
  const set = (p: Promise<Parameters<typeof lists>[0]>) => void go(async () => lists(await p));
  if (dm.blocked) return null;
  if (dm.status === "request")
    return (
      <div className="comm-bar" data-testid="comm-request">
        <span>{say("{0} хочет написать вам. Ответить и обменяться картинками можно после согласия.")}</span>
        <button type="button" className="hud-btn amber" data-testid="comm-accept" onClick={() => set(commApi.answer(dm.id, true))}>{t("Принять")}</button>
        <button type="button" className="hud-btn" data-testid="comm-decline" onClick={() => set(commApi.answer(dm.id, false))}>{t("Отклонить")}</button>
      </div>
    );
  if (dm.status === "sent")
    return <div className="comm-bar">{say(dm.last_ts ? "Ждём, когда пилот {0} примет запрос." : "Напишите первое сообщение: пилот {0} получит его как запрос на переписку.")}</div>;
  const text = dm.tr_mine
    ? dm.tr_other
      ? "Перевод включён: тексты этого диалога уходят в Google."
      : "Вы разрешили перевод. Ждём согласия пилота {0}."
    : dm.tr_other
      ? "{0} предлагает включить перевод. Тексты этого диалога будут уходить в Google."
      : "Перевод выключен. Он заработает, если согласятся оба: тексты будут уходить в Google.";
  return (
    <div className="comm-bar" data-testid="comm-consent">
      <span>{say(text)}</span>
      <button type="button" className="hud-btn orion-mini" data-testid="comm-allow-tr" onClick={() => set(commApi.allowTranslation(dm.id, !dm.tr_mine))}>
        {dm.tr_mine ? t("Запретить перевод") : t("Разрешить перевод")}
      </button>
    </div>
  );
}
