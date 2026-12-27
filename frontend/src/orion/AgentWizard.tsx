/** «Заселить ИИ-агента» в вебе — порт stamina/agent_wizard.py.
 *
 * Те же три выбора и одна главная кнопка на экране. Отличие сайта: чужую программу он не
 * запускает, поэтому подписка и бесплатный OpenCode ведут к скачиванию десктопной версии.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { orionApi } from "./orionApi";
import { board, SERVICES, useAgentWizard, type Service } from "./agentWizardStore";
import { exchange, loginUrl } from "./openrouterLogin";
import { aw } from "./agentWizardI18n";
import "./agentWizard.css";

const ZIP = "https://github.com/Teslyar75/My_Stamina/archive/refs/heads/master.zip";
const GUIDE = "https://github.com/Teslyar75/My_Stamina#readme";

type Page = "home" | "online" | "keys" | "key" | "desktop" | "done";

/** Причина словами — как problem_text на десктопе. */
export function problemText(code: string): string {
  if (code === "rate" || code === "http_429") return aw("p_rate");
  if (["bad_key", "no_key", "denied", "http_400", "http_401", "http_403"].includes(code)) return aw("p_auth");
  if (["timeout", "network", "provider_error", "Failed to fetch"].includes(code) || /^http_5/.test(code)) return aw("p_net");
  if (code === "insecure") return aw("p_insecure");
  return aw("p_other", code);
}

export default function AgentWizard({ pilot, onLogin }: { pilot: string; onLogin: () => void }) {
  const { back, close } = useAgentWizard();
  const [page, setPage] = useState<Page>(back ? "online" : "home");
  const [service, setService] = useState<Service>(SERVICES.openrouter);
  const [key, setKey] = useState("");
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ text: string; bad?: boolean } | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const taken = useRef(false);

  const go = (p: Page) => {
    setNote(null);
    setKey("");
    setPage(p);
  };

  const connect = useCallback(async (s: Service, getKey: () => Promise<string>) => {
    setBusy(true);
    setNote({ text: aw("checking") });
    try {
      // после возврата с чужого сайта имя пилота берём у сервера: шапка могла ещё не загрузиться
      const cfg = await orionApi.config();
      if (!cfg.logged_in) throw new Error("login");
      await board(cfg.pilot, s, await getKey());
      setService(s);
      setNote(null);
      setPage("done");
    } catch (e) {
      const code = (e as Error).message;
      setNote({ text: code === "login" ? aw("need_pilot") : problemText(code), bad: true });
    } finally {
      setBusy(false);
    }
  }, []);

  useEffect(() => {
    if (!back || taken.current) return;
    taken.current = true; // код одноразовый, а StrictMode запускает эффект дважды
    if (back === "denied") setNote({ text: problemText("denied"), bad: true });
    else void connect(SERVICES.openrouter, () => exchange(back));
  }, [back, connect]);

  useEffect(() => {
    box.current?.querySelector<HTMLElement>("[data-main], button")?.focus();
  }, [page]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // окно входа и горячие клавиши отсеков под мастером молчат
      e.stopPropagation();
      if (e.key === "Escape") {
        e.preventDefault();
        close();
      } else if (e.key === "Tab") {
        const all = [...(box.current?.querySelectorAll<HTMLElement>("button:not(:disabled), a, input") ?? [])];
        const edge = e.shiftKey ? all[0] : all[all.length - 1];
        if (document.activeElement === edge || !box.current?.contains(document.activeElement)) {
          e.preventDefault();
          (e.shiftKey ? all[all.length - 1] : all[0])?.focus();
        }
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [close]);

  const openrouter = async () => {
    setBusy(true);
    try {
      window.location.assign(await loginUrl());
    } catch (e) {
      setBusy(false);
      setNote({ text: problemText((e as Error).message), bad: true });
    }
  };

  const choice = (id: string, title: string, text: string, run: () => void) => (
    <div className="aw-choice">
      <button type="button" className="hud-btn" data-testid={"aw-" + id} onClick={run}>{title}</button>
      <p>{text}</p>
    </div>
  );
  const foot = (prev: Page | null, extra?: { text: string; to: Page }) => (
    <div className="aw-foot">
      {prev ? <button type="button" className="hud-btn" onClick={() => go(prev)}>‹ {aw("back")}</button> : null}
      {extra ? <button type="button" className="hud-btn" data-testid={"aw-" + extra.to} onClick={() => go(extra.to)}>{extra.text}</button> : null}
      <button type="button" className="hud-btn aw-later" data-testid="aw-later" onClick={close}>{aw("later")}</button>
    </div>
  );
  const status = note ? <p className={"aw-note" + (note.bad ? " bad" : "")} role={note.bad ? "alert" : "status"}>{note.text}</p> : null;

  return createPortal(
    <div className="aw-host" data-testid="agent-wizard">
      <div className="aw-box inst-panel" ref={box} role="dialog" aria-modal="true" aria-label={aw("title")}>
        <div className="aw-kicker">{aw("title")}</div>

        {!pilot && !back ? (
          <>
            <h2>{aw("need_pilot_h")}</h2>
            <p className="aw-text">{aw("need_pilot")}</p>
            <button type="button" data-main className="hud-btn amber aw-main" onClick={() => { close(); onLogin(); }}>{aw("to_login")}</button>
            {foot(null)}
          </>
        ) : page === "home" ? (
          <>
            <h2>{aw("home_h")}</h2>
            <p className="aw-text">{aw("home")}</p>
            {choice("online", aw("c_online"), aw("c_online_d"), () => go("online"))}
            {choice("sub", aw("c_sub"), aw("c_sub_d"), () => go("desktop"))}
            {choice("change", aw("c_change"), aw("c_change_d"), () => go("desktop"))}
            {foot(null)}
          </>
        ) : page === "online" ? (
          <>
            <h2>OpenRouter</h2>
            <p className="aw-text">{aw("online")}</p>
            <button type="button" data-main data-testid="aw-openrouter" className="hud-btn amber aw-main" disabled={busy} onClick={() => void openrouter()}>
              {aw("openrouter")}
            </button>
            {status}
            {foot("home", { text: aw("other_key"), to: "keys" })}
          </>
        ) : page === "keys" ? (
          <>
            <h2>{aw("keys_h")}</h2>
            <p className="aw-text">{aw("keys")}</p>
            {choice("gemini", "GOOGLE GEMINI", aw("gemini_d"), () => { setService(SERVICES.gemini); go("key"); })}
            {choice("groq", "GROQ", aw("groq_d"), () => { setService(SERVICES.groq); go("key"); })}
            {foot("online")}
          </>
        ) : page === "key" ? (
          <form onSubmit={(e) => {
            e.preventDefault();
            const k = key.trim();
            if (k) void connect(service, async () => k);
            else setNote({ text: aw("paste"), bad: true });
          }}>
            <h2>{service.name}</h2>
            <p className="aw-text">{aw("key_1")}<br />{aw("key_2")}</p>
            <a className="hud-btn" data-main href={service.page} target="_blank" rel="noreferrer">{aw("open_page")}</a>
            <input type="password" autoComplete="off" value={key} aria-label={aw("key_2")} data-testid="aw-key" onChange={(e) => setKey(e.target.value)} />
            <button type="submit" className="hud-btn amber aw-main" data-testid="aw-check" disabled={busy}>{aw("check")}</button>
            {status}
            {foot("keys")}
          </form>
        ) : page === "desktop" ? (
          <>
            <h2>{aw("desk_h")}</h2>
            <p className="aw-text">{aw("desk")}</p>
            <ol className="aw-steps">
              <li>{aw("desk_1")}</li>
              <li>{aw("desk_2")}</li>
              <li>{aw("desk_3")}</li>
            </ol>
            <a className="hud-btn amber aw-main" data-main data-testid="aw-download" href={ZIP}>{aw("download")}</a>
            <a className="aw-link" href={GUIDE} target="_blank" rel="noreferrer">{aw("desk_help")}</a>
            {foot("home")}
          </>
        ) : (
          <>
            <h2>{aw("done_h", service.name)}</h2>
            <p className="aw-text">{aw("done")}</p>
            <button type="button" data-main className="hud-btn amber aw-main" data-testid="aw-done" onClick={close}>{aw("ok")}</button>
          </>
        )}
      </div>
    </div>,
    document.body, // раскладка кабины меняет position у своих детей
  );
}
