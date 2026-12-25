/** Состояние «Эфира»: списки, открытая комната и опрос нового. */
import { useCallback, useEffect, useRef, useState } from "react";
import { getLang } from "../i18n";
import { isAbortError } from "../shell/requestEpoch";
import {
  CommHttpError,
  commApi,
  commErr,
  emitCommUnread,
  mergeMessages,
  wantsTranslation,
  type CommLists,
  type CommMsg,
  type CommState,
  type CommTr,
  type CommUpdates,
} from "./commApi";

const POLL = 3000;
const POLL_WAIT = 1000; // ждём перевод
const POLL_MAX = 30_000;
const ASK_AGAIN = 20_000;

export function useComm(room: number, autoTr: boolean) {
  const [state, setState] = useState<CommState | null>(null);
  const [items, setItems] = useState<CommMsg[]>([]);
  const [edge, setEdge] = useState({ older: false, newer: false });
  const [loaded, setLoaded] = useState(0); // комната, чья лента сейчас в items
  const [guest, setGuest] = useState(false);
  const [online, setOnline] = useState<boolean | null>(null);
  const lang = getLang().slice(0, 2);

  const cursor = useRef(-1);
  const now = useRef({ room, lang, newer: false, items });
  now.current = { room, lang, newer: edge.newer, items };
  const asked = useRef(new Map<string, number>());
  const waiting = useRef(new Set<number>());
  const kick = useRef<() => void>(() => {});

  const lists = useCallback((x: Partial<CommLists>) => {
    if (!x.rooms) return;
    setState((s) => (s ? { ...s, rooms: x.rooms!, dms: x.dms!, unread: x.unread!, dm: x.dm! } : s));
    emitCommUnread(x as CommLists);
  }, []);

  const fail = useCallback((e: unknown) => {
    if (isAbortError(e)) return;
    if (e instanceof CommHttpError && e.status === 401) {
      setGuest(true);
      emitCommUnread({ unread: 0, dm: 0 });
    } else if (!(e instanceof CommHttpError) || e.status >= 500) setOnline(false);
  }, []);

  const loadState = useCallback(async () => {
    try {
      const s = await commApi.state();
      if (cursor.current < 0) cursor.current = s.cursor;
      setState(s);
      setGuest(false);
      setOnline(true);
      emitCommUnread(s);
    } catch (e) {
      fail(e);
    }
  }, [fail]);

  const show = useCallback(
    async (at: { before?: number; after?: number; around?: number } = {}) => {
      const mine = now.current.room;
      if (!mine) return;
      try {
        const p = await commApi.page(mine, now.current.lang, at);
        if (now.current.room !== mine) return;
        setItems((xs) => {
          if (!at.before && !at.after) {
            // опрос мог принести новое раньше, чем дошла сама страница
            const top = p.items.length ? p.items[p.items.length - 1].id : 0;
            return p.newer ? p.items : [...p.items, ...xs.filter((m) => m.room === mine && m.id > top)];
          }
          const map = new Map([...xs, ...p.items].map((m) => [m.id, m]));
          return [...map.values()].sort((a, b) => a.id - b.id);
        });
        setEdge((e) => (at.before ? { ...e, older: p.older } : at.after ? { ...e, newer: p.newer } : { older: p.older, newer: p.newer }));
        setLoaded(mine);
      } catch (e) {
        fail(e);
      }
    },
    [fail],
  );

  useEffect(() => void loadState(), [loadState]);

  useEffect(() => {
    setItems([]);
    setLoaded(0);
    setEdge({ older: false, newer: false });
    waiting.current.clear();
    if (room) void show();
  }, [room, lang, show]);

  // --- опрос
  const ready = state !== null && !guest;
  useEffect(() => {
    if (!ready) return;
    let timer = 0;
    let stop = false;
    let pause = POLL;
    let busy = false;
    const ctl = new AbortController();
    const tick = async () => {
      window.clearTimeout(timer);
      if (stop || busy) return;
      if (!document.hidden) {
        busy = true;
        const { room: r, lang: l } = now.current;
        try {
          const u: CommUpdates = await commApi.updates(cursor.current, r, l, ctl.signal);
          if (stop) return;
          setOnline(true);
          pause = POLL;
          lists(u);
          if (now.current.room === r) {
            cursor.current = u.cursor;
            if (u.reset) void show();
            else if (u.messages) {
              u.messages.forEach((m) => m.tr && waiting.current.delete(m.id));
              setItems((xs) => mergeMessages(xs, u.messages!, u.gone, !now.current.newer));
            }
          } // комнату сменили на ходу: тот же отрезок спросим ещё раз, уже для новой
        } catch (e) {
          if (stop) return;
          fail(e);
          pause = Math.min(POLL_MAX, pause * 2);
          if (e instanceof CommHttpError && e.status === 404) void loadState();
        } finally {
          busy = false;
        }
      }
      if (!stop) timer = window.setTimeout(tick, waiting.current.size ? Math.min(pause, POLL_WAIT) : pause);
    };
    const wake = () => void tick();
    kick.current = wake;
    document.addEventListener("visibilitychange", wake);
    timer = window.setTimeout(tick, POLL);
    return () => {
      stop = true;
      ctl.abort();
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", wake);
    };
  }, [ready, fail, lists, loadState, show]);

  // не вышло войти в раздел — пробуем, пока не появится связь
  useEffect(() => {
    if (state || guest || online !== false) return;
    const id = window.setInterval(() => void loadState(), 5000);
    return () => window.clearInterval(id);
  }, [state, guest, online, loadState]);

  // --- прочитано
  const last = items.length ? items[items.length - 1].id : 0;
  const readTo = useRef(0);
  useEffect(() => {
    readTo.current = 0;
  }, [room]);
  useEffect(() => {
    if (!room || loaded !== room || edge.newer || !last || last <= readTo.current) return;
    const mark = () => {
      if (document.hidden || last <= readTo.current) return;
      readTo.current = last;
      setState((s) => s && { ...s, rooms: s.rooms.map((r) => (r.id === room ? { ...r, unread: 0 } : r)), dms: s.dms.map((d) => (d.id === room ? { ...d, unread: 0 } : d)) });
      commApi.read(room, last).then(emitCommUnread, fail);
    };
    mark();
    document.addEventListener("visibilitychange", mark);
    return () => document.removeEventListener("visibilitychange", mark);
  }, [room, loaded, last, edge.newer, fail]);

  // --- перевод
  const translate = useCallback(
    async (ids: number[]) => {
      const { room: r, lang: l } = now.current;
      if (!ids.length || !r) return;
      ids.forEach((id) => asked.current.set(`${id}:${l}`, Date.now()));
      const res = await commApi.translate(r, ids, l);
      if (now.current.room !== r || now.current.lang !== l) return;
      res.wait.forEach((id) => waiting.current.add(id));
      const got = new Map<number, CommTr>(Object.entries(res.tr).map(([id, tr]) => [Number(id), tr]));
      if (got.size) setItems((xs) => xs.map((m) => (got.has(m.id) ? { ...m, tr: got.get(m.id)! } : m)));
      if (res.wait.length) kick.current();
    },
    [],
  );
  useEffect(() => {
    if (!autoTr || loaded !== room) return;
    const run = () => {
      const fresh = Date.now() - ASK_AGAIN;
      const ids = now.current.items
        .filter((m) => wantsTranslation(m, lang) && (asked.current.get(`${m.id}:${lang}`) ?? 0) < fresh)
        .map((m) => m.id)
        .slice(-50);
      if (ids.length) translate(ids).catch(fail);
    };
    run();
    const id = window.setInterval(run, ASK_AGAIN + 1000); // процесс сервера перезапустился, работа потерялась
    return () => window.clearInterval(id);
  }, [items, autoTr, lang, loaded, room, translate, fail]);

  const put = useCallback((m: CommMsg) => setItems((xs) => mergeMessages(xs, [m])), []);
  return { state, setState, items, setItems, edge, loaded, guest, online, lang, lists, loadState, show, translate, put, commErr };
}

export type Comm = ReturnType<typeof useComm>;
