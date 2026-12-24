/** Кнопка «Войти через Google». Рисует её сам Google; нам отдаёт подписанный пропуск, его проверяет сервер. */
import { useEffect, useRef, useState } from "react";
import { getLang } from "../i18n";
import { api, AUTH } from "./api";
import { ta } from "./texts";

type Gsi = {
  initialize(o: { client_id: string; nonce: string; callback: (r: { credential?: string }) => void }): void;
  renderButton(el: HTMLElement, o: Record<string, unknown>): void;
};
const gsi = () => (window as { google?: { accounts?: { id?: Gsi } } }).google?.accounts?.id;

let loading: Promise<Gsi> | null = null;
/** Скрипт Google грузим, только когда кнопка нужна: до этого Google о посетителе не знает. */
function load(): Promise<Gsi> {
  const ready = gsi();
  if (ready) return Promise.resolve(ready);
  loading ??= new Promise<Gsi>((ok, fail) => {
    // Так Google просит для http://localhost: иначе он не узнаёт адрес страницы.
    if (location.protocol === "http:" && !document.querySelector("meta[name=referrer]")) {
      const m = document.head.appendChild(document.createElement("meta"));
      m.name = "referrer";
      m.content = "no-referrer-when-downgrade";
    }
    const s = document.createElement("script");
    s.src = "https://accounts.google.com/gsi/client";
    s.async = true;
    s.onload = () => (gsi() ? ok(gsi()!) : fail(new Error("gsi")));
    s.onerror = () => {
      s.remove();
      fail(new Error("gsi"));
    };
    document.head.appendChild(s);
  }).catch((e: unknown) => {
    loading = null; // без сети не получилось — в следующий раз попробуем снова
    throw e;
  });
  return loading;
}

let asking: Promise<{ nonce: string }> | null = null;
/** Две кнопки сразу просят одну метку: иначе cookie от одной не подойдёт к другой. */
const askNonce = () => (asking ??= api<{ nonce: string }>(AUTH + "google/nonce").finally(() => (asking = null)));

type Props = { clientId: string; text?: "signin_with" | "signup_with" | "continue_with"; onCredential: (c: string) => void };

export default function GoogleButton({ clientId, text = "continue_with", onCredential }: Props) {
  const box = useRef<HTMLDivElement>(null);
  const got = useRef(onCredential);
  got.current = onCredential;
  const [off, setOff] = useState(false);
  const lang = getLang();
  useEffect(() => {
    let live = true;
    setOff(false);
    Promise.all([load(), askNonce()]).then(
      ([g, { nonce }]) => {
        if (!live || !box.current) return;
        g.initialize({ client_id: clientId, nonce, callback: (r) => void (live && r.credential && got.current(r.credential)) });
        box.current.replaceChildren();
        g.renderButton(box.current, { theme: "filled_black", size: "large", text, locale: lang, width: 260 });
      },
      () => live && setOff(true),
    );
    return () => {
      live = false;
    };
  }, [clientId, text, lang]);
  return off ? <p className="muted ce-muted">{ta("google_net")}</p> : <div className="acc-google" ref={box} />;
}
