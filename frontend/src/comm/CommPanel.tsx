/** «Эфир»: общий чат, комнаты по языкам, личные диалоги. Пишут люди, не ИИ. */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { usePlace } from "../shell/place";
import { onLangChange, t } from "../i18n";
import { registerGoHandler, setDeepRoute, setZoneScreens } from "../shell/routeStore";
import { MediaViewer } from "../chat/crewChatUi";
import { ChatView } from "./ChatView";
import { commApi, commErr } from "./commApi";
import { DmList, badge } from "./DmList";
import { ModerationTab } from "./ModerationTab";
import { isLanguageRoom, roomName } from "./rooms";
import { useComm } from "./useComm";
import "../orion/orion.css";
import "./comm.css";

type Tab = "general" | "rooms" | "dm" | "moderation";
const AUTO_KEY = "st_comm_autotr";

export default function CommPanel() {
  const [tab, setTab] = useState<Tab>("general");
  const [picked, setPicked] = useState<{ rooms: number; dm: number }>({ rooms: 0, dm: 0 });
  const [autoTr, setAutoTr] = useState(() => localStorage.getItem(AUTO_KEY) !== "0");
  const [room, setRoom] = useState(0);
  const [, repaint] = useState(0);
  useEffect(() => onLangChange(() => repaint((n) => n + 1)), []);

  const slugNow = useRef("");
  const auto = autoTr && tab !== "dm" && !isLanguageRoom(slugNow.current);
  const c = useComm(tab === "moderation" ? 0 : room, auto);
  const { state, lang } = c;

  const rooms = useMemo(() => state?.rooms ?? [], [state]);
  const dms = useMemo(() => state?.dms ?? [], [state]);
  const general = rooms.find((r) => r.slug === "general")?.id ?? 0;
  const others = rooms.filter((r) => r.slug !== "general");
  const want =
    tab === "general" ? general : tab === "rooms" ? picked.rooms || (others[0]?.id ?? 0) : tab === "dm" ? picked.dm : 0;
  useEffect(() => setRoom(want), [want]);
  const slug = rooms.find((r) => r.id === room)?.slug ?? "";
  slugNow.current = slug;
  const dm = tab === "dm" ? dms.find((d) => d.id === room) : undefined;

  const [note, setNote] = useState("");
  const [img, setImg] = useState("");
  useEffect(() => setNote(""), [room, tab]);

  // --- вкладки в шапке корабля
  const moderatorHere = Boolean(state?.me.moderator);
  const tabs = useMemo(() => {
    const list: { id: Tab; label: string; n: number }[] = [
      { id: "general", label: t("Общий чат"), n: rooms.find((r) => r.slug === "general")?.unread ?? 0 },
      { id: "rooms", label: t("Комнаты"), n: rooms.reduce((s, r) => s + (r.slug === "general" ? 0 : r.unread), 0) },
      { id: "dm", label: t("Личные"), n: dms.reduce((s, d) => s + (d.blocked ? 0 : d.unread), 0) },
    ];
    if (moderatorHere) list.push({ id: "moderation", label: t("Модерация"), n: 0 });
    return list;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rooms, dms, moderatorHere, lang]);
  useEffect(() => {
    setZoneScreens("comm", tabs.map((x) => ({ slug: x.id, label: x.label })));
    setDeepRoute([{ slug: tab, label: tabs.find((x) => x.id === tab)?.label ?? "" }]);
  }, [tabs, tab]);
  usePlace("comm", ([id]) => setTab(id as Tab));
  useEffect(() => {
    registerGoHandler((s) => {
      if (["general", "rooms", "dm", "moderation"].includes(s[0])) setTab(s[0] as Tab);
    });
    return () => registerGoHandler(null);
  }, []);

  const { lists } = c;
  const openDm = useCallback(
    (pilotId: number) => {
      commApi.dm({ pilot_id: pilotId }).then((r) => {
        lists(r);
        setPicked((p) => ({ ...p, dm: r.id }));
        setTab("dm");
      }, (e) => setNote(commErr(e)));
    },
    [lists],
  );
  const online = c.online !== false;

  const roomList = (
    <nav className="comm-side" aria-label={tab === "dm" ? t("Личные") : t("Комнаты")}>
      {tab === "dm" ? (
        <DmList c={c} room={room} onPick={(id) => setPicked((p) => ({ ...p, dm: id }))} />
      ) : (
        others.map((r) => (
          <button key={r.id} type="button" className={`comm-room${r.id === room ? " on" : ""}`} data-testid={`comm-room-${r.slug}`} onClick={() => setPicked((p) => ({ ...p, rooms: r.id }))}>
            <b>{roomName(r.slug)}</b>
            {badge(r.unread)}
          </button>
        ))
      )}
    </nav>
  );

  return (
    <section className="orion-panel comm-panel" data-testid="comm-panel">
      <header className="comm-head">
        <h2>{t("comm_title")}</h2>
        <span className={`comm-link ${online ? "ok" : "err"}`} data-testid="comm-link">
          {c.guest ? t("comm_need_crew") : online ? t("comm_link_on") : t("comm_link_off")}
        </span>
        <button type="button" className="hud-btn" data-testid="comm-refresh" onClick={() => { void c.loadState(); void c.show(); }}>
          {t("comm_refresh")}
        </button>
      </header>
      {c.guest ? (
        <p className="orion-empty" data-testid="comm-status">{t("comm_need_crew")}</p>
      ) : (
        <>
          <nav className="tabs comm-tabs" aria-label={t("comm_title")}>
            {tabs.map((x) => (
              <button key={x.id} type="button" className={`tab ${tab === x.id ? "on" : ""}`} data-testid={`comm-tab-${x.id}`} aria-current={tab === x.id ? "page" : undefined} onClick={() => setTab(x.id)}>
                <span>{x.label} {badge(x.n)}</span>
              </button>
            ))}
          </nav>
          {note ? <div className="orion-note" role="status" data-testid="comm-note">{note}</div> : null}
          {tab === "moderation" ? (
            <ModerationTab onOpen={setImg} />
          ) : (
            <div className={`comm-body${tab === "general" ? "" : " with-side"}`}>
              {tab === "general" ? null : roomList}
              {room && (tab !== "dm" || dm) ? (
                <ChatView
                  key={`${tab}:${room}`}
                  c={c}
                  room={room}
                  slug={slug}
                  dm={dm}
                  auto={auto}
                  onAuto={() => {
                    localStorage.setItem(AUTO_KEY, autoTr ? "0" : "1");
                    setAutoTr(!autoTr);
                  }}
                  onDm={tab !== "dm" && state?.me.dm ? openDm : undefined}
                />
              ) : (
                <div className="comm-main">
                  {tab === "dm" ? <p className="orion-empty">{t("Введите точный позывной или нажмите ⋯ у сообщения в общем чате и выберите «Написать лично».")}</p> : null}
                </div>
              )}
            </div>
          )}
        </>
      )}
      {img ? <MediaViewer img={img} onClose={() => setImg("")} /> : null}
    </section>
  );
}
