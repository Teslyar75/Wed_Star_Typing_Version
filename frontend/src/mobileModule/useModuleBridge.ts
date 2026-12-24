import { useEffect, useRef, type RefObject } from "react";
import { getLang, onLangChange, setLang } from "../i18n";
import { ALL_SKINS, useSkin } from "../theme/skinStore";
import { PROGRESS_EVENT, parseModuleMessage, sendToModule } from "./moduleBridge";

const UI_LANGS = ["ru", "uk", "en", "de", "es", "fr", "it"];
/** Не чаще: вернулись в окно модуля — он перечитывает данные, изменённые в основном приложении. */
const REFRESH_MS = 20_000;

type Options = {
  open: boolean;
  callsign: string | null;
  /** В модуле вошли, вышли или сменили пилота: перечитать профиль. */
  onPilotChanged: () => void;
};

/** Держит вход, тему, язык и счётчики основного приложения и модуля в согласии. */
export function useModuleBridge(frameRef: RefObject<HTMLIFrameElement | null>, opts: Options) {
  const { open, callsign } = opts;
  const skinId = useSkin((s) => s.skin.id);
  const ready = useRef(false);
  const live = useRef(opts);
  live.current = opts;

  useEffect(() => {
    if (!open) return;
    ready.current = false;
    let lastRefresh = Date.now();
    let stale = false;
    const frame = () => frameRef.current?.contentWindow;

    const onMessage = (ev: MessageEvent) => {
      const m = parseModuleMessage(ev, frame());
      if (!m) return;
      if (m.type === "ready") {
        ready.current = true;
        sendToModule(frame(), "context", { skin: useSkin.getState().skin.id, uiLang: getLang() });
      } else if (m.type === "pilot") {
        const theirs = typeof m.callsign === "string" ? m.callsign : "";
        if (theirs !== (live.current.callsign ?? "")) live.current.onPilotChanged();
      } else if (m.type === "skin" && ALL_SKINS.some((s) => s.id === m.skin)) {
        const skin = String(m.skin);
        if (skin === useSkin.getState().skin.id) return;
        useSkin.getState().setSkin(skin);
        if (live.current.callsign) {
          void fetch("/api/pilots/me", {
            method: "PATCH",
            credentials: "include",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ skin }),
          }).catch(() => undefined);
        }
      } else if (m.type === "ui-lang" && typeof m.uiLang === "string" && UI_LANGS.includes(m.uiLang)) {
        if (m.uiLang !== getLang()) setLang(m.uiLang);
      } else if (m.type === "progress") {
        window.dispatchEvent(new Event("st-xp"));
        window.dispatchEvent(new Event(PROGRESS_EVENT));
      }
    };
    // Занимались в основном приложении, потом вернулись в окно модуля.
    const markStale = () => {
      stale = true;
    };
    const onBlur = () => {
      if (!stale || !ready.current || document.activeElement !== frameRef.current) return;
      if (Date.now() - lastRefresh < REFRESH_MS) return;
      lastRefresh = Date.now();
      stale = false;
      sendToModule(frame(), "refresh");
    };
    const offLang = onLangChange(() => {
      if (ready.current) sendToModule(frame(), "context", { uiLang: getLang() });
    });
    window.addEventListener("message", onMessage);
    window.addEventListener("pointerdown", markStale, true);
    window.addEventListener("keydown", markStale, true);
    window.addEventListener("blur", onBlur);
    return () => {
      offLang();
      window.removeEventListener("message", onMessage);
      window.removeEventListener("pointerdown", markStale, true);
      window.removeEventListener("keydown", markStale, true);
      window.removeEventListener("blur", onBlur);
    };
  }, [open, frameRef]);

  useEffect(() => {
    if (open && ready.current) sendToModule(frameRef.current?.contentWindow, "context", { skin: skinId });
  }, [open, skinId, frameRef]);

  useEffect(() => {
    if (open && ready.current) sendToModule(frameRef.current?.contentWindow, "pilot");
  }, [open, callsign, frameRef]);
}
