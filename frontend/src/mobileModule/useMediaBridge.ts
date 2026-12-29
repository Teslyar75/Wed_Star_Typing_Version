/**
 * Связь с модулями «Радио», «Проигрыватель» и «Читалка» (протокол v1, docs/web/INTEGRATION.md).
 * Программа даёт тему, язык, позывной и «Мои волны»; звук играет только в одном месте.
 * Читалке она ищет лишнее в книге бортовым ИИ: ключи к нему есть только у программы.
 */
import { useEffect, useRef, type RefObject } from "react";
import { getLang, onLangChange } from "../i18n";
import { findExtras } from "../library/bookTrim";
import type { Station } from "../radio/api";
import { useRadio } from "../radio/radioStore";
import { useSkin } from "../theme/skinStore";
import type { ModuleId } from "./mobileModuleStore";
import { parseModuleMessage, sendToModule } from "./moduleBridge";

/** Станция в модуле — как в radio.json десктопа. */
export type ModuleStation = {
  uuid: string; name: string; url: string; favicon: string; country: string;
  countrycode: string; language: string; tags: string; bitrate: number; codec: string;
};
export const toModule = (s: Station): ModuleStation => ({
  uuid: s.stationuuid || "", name: s.name, url: s.url_resolved, favicon: s.favicon || "", country: s.country || "",
  countrycode: "", language: s.language || "", tags: s.tags || "", bitrate: s.bitrate || 0, codec: "",
});
export function fromModule(raw: unknown): Station | null {
  const s = raw as Partial<ModuleStation> | null;
  if (!s || typeof s !== "object" || typeof s.url !== "string" || !/^https?:\/\//.test(s.url)) return null;
  const text = (v: unknown) => (typeof v === "string" && v ? v : undefined);
  return {
    name: text(s.name) || "—", url_resolved: s.url, stationuuid: text(s.uuid), favicon: text(s.favicon),
    country: text(s.country), language: text(s.language), tags: text(s.tags), bitrate: Number(s.bitrate) || undefined,
  };
}

/** Кто заиграл последним: остальным — тишина. */
const SOUND_EVENT = "st-module-sound";
const announce = (who: string) => window.dispatchEvent(new CustomEvent(SOUND_EVENT, { detail: who }));

type Options = { open: boolean; module: ModuleId; callsign: string | null };

export function useMediaBridge(frameRef: RefObject<HTMLIFrameElement | null>, { open, module, callsign }: Options) {
  const live = useRef(callsign);
  live.current = callsign;
  const push = useRef<() => void>(() => undefined);

  useEffect(() => {
    if (!open) return;
    let ready = false;
    const frame = () => frameRef.current?.contentWindow;
    const context = () => {
      if (!ready) return;
      sendToModule(frame(), "context", {
        skin: useSkin.getState().skin.id,
        uiLang: getLang(),
        callsign: live.current ?? "",
        ...(module === "radio" ? { favs: useRadio.getState().favs.map(toModule) } : {}),
      });
    };
    push.current = context;
    const searches = new Map<number, AbortController>();
    const trim = async (id: number, text: string, title: string) => {
      const ac = new AbortController();
      searches.set(id, ac);
      const answer = await findExtras({ text, title }, true, ac.signal).catch(() => null); // не вышло — модуль найдёт сам
      if (searches.delete(id)) sendToModule(frame(), "trim-plan", { ...answer, id });
    };
    const onMessage = (ev: MessageEvent) => {
      const m = parseModuleMessage(ev, frame(), `star-${module}-module`);
      if (!m) return;
      if (m.type === "ready") {
        ready = true;
        context();
      } else if (m.type === "playing") {
        useRadio.getState().pause();
        announce(module);
      } else if (m.type === "trim" && module === "reader" && typeof m.id === "number" && typeof m.text === "string") {
        void trim(m.id, m.text, String(m.title ?? ""));
      } else if (m.type === "trim-skip" && typeof m.id === "number") {
        searches.get(m.id)?.abort();
        searches.delete(m.id);
      } else if (m.type === "favs" && module === "radio" && Array.isArray(m.favs)) {
        useRadio.getState().setFavs(m.favs.map(fromModule).filter((s): s is Station => s !== null));
      }
    };
    const onSound = (e: Event) => {
      if ((e as CustomEvent<string>).detail !== module) sendToModule(frame(), "pause");
    };
    window.addEventListener("message", onMessage);
    window.addEventListener(SOUND_EVENT, onSound);
    const offLang = onLangChange(context);
    const offSkin = useSkin.subscribe((s, was) => { if (s.skin.id !== was.skin.id) context(); });
    const offRadio = useRadio.subscribe((s, was) => {
      if (s.playing && !was.playing) sendToModule(frame(), "pause");
      if (s.favs !== was.favs) context();
    });
    return () => {
      push.current = () => undefined;
      searches.forEach((ac) => ac.abort());
      searches.clear();
      window.removeEventListener("message", onMessage);
      window.removeEventListener(SOUND_EVENT, onSound);
      offLang();
      offSkin();
      offRadio();
    };
  }, [open, module, frameRef]);

  useEffect(() => push.current(), [callsign]);
}
