/** Поле ввода: текст, картинки (файл, буфер, перетаскивание), голос, ответ и правка. */
import { useEffect, useRef, useState } from "react";
import { t } from "../i18n";
import { useDictation } from "../chat/crewChatUi";
import { CommHttpError, commApi, commErr, fileUrl, type CommFile, type CommLimits, type CommMsg } from "./commApi";
import { MINI_KEY } from "./miniKeys";

type Props = {
  room: number;
  limits: CommLimits;
  /** Язык диктовки: в языковой комнате говорят на её языке. */
  speech: string;
  pictures: boolean;
  reply: CommMsg | null;
  edit: CommMsg | null;
  dropped: File[];
  onDropped: () => void;
  onCancel: () => void;
  onSent: (m: CommMsg) => void;
};

export function Composer({ room, limits, speech, pictures, reply, edit, dropped, onDropped, onCancel, onSent }: Props) {
  const [text, setText] = useState("");
  const [files, setFiles] = useState<CommFile[]>([]);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");
  const input = useRef<HTMLTextAreaElement | null>(null);
  const pick = useRef<HTMLInputElement | null>(null);
  const key = useRef(""); // повтор после обрыва связи не создаст второе сообщение
  const dictation = useDictation({ onText: setText, onStatus: setNote, lang: speech });

  useEffect(() => {
    if (edit) setText(edit.text);
    if (edit || reply) input.current?.focus();
  }, [edit, reply]);

  const add = async (list: File[]) => {
    const pics = list.filter((f) => f.type.startsWith("image/"));
    if (!pics.length) return setNote(list.length ? t("Это не картинка (PNG, JPEG, WebP, GIF).") : "");
    const free = limits.max_images - files.length;
    setNote(pics.length > free ? t("Картинок в сообщении — не больше {0}.").replace("{0}", String(limits.max_images)) : "");
    setBusy(true);
    for (const f of pics.slice(0, Math.max(0, free))) {
      try {
        if (f.size > limits.max_image_bytes) throw new CommHttpError(413, "image_big");
        const up = await commApi.upload(room, f);
        setFiles((xs) => [...xs, up]);
      } catch (e) {
        setNote(commErr(e));
      }
    }
    setBusy(false);
  };

  useEffect(() => {
    if (!dropped.length) return;
    onDropped();
    if (pictures) void add(dropped);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dropped]);

  const drop = (f: CommFile) => {
    setFiles((xs) => xs.filter((x) => x.id !== f.id));
    commApi.dropFile(f.id).catch(() => undefined); // не вышло — сервер сам уберёт через сутки
  };

  const cancel = () => {
    if (edit) setText("");
    onCancel();
  };

  const send = async () => {
    const body = text.trim();
    if (busy || (!body && !files.length && !edit?.files.length)) return;
    if (body.length > limits.max_text) return setNote(t("Сообщение длиннее {0} знаков.").replace("{0}", String(limits.max_text)));
    dictation.stop();
    setBusy(true);
    setNote("");
    try {
      key.current ||= crypto.randomUUID?.() ?? `${Date.now()}-${Math.random()}`;
      const m = edit
        ? await commApi.edit(edit.id, body)
        : await commApi.send(room, { text: body, files: files.map((f) => f.id), reply_to: reply?.id ?? 0, client_id: key.current });
      key.current = "";
      setText("");
      setFiles([]);
      onSent(m);
    } catch (e) {
      if (e instanceof CommHttpError) key.current = "";
      setNote(commErr(e)); // текст и картинки остаются в поле
    } finally {
      setBusy(false);
      input.current?.focus();
    }
  };

  /** Клавиша в поле ввода: true — обработали, обычное действие не нужно. */
  const onKey = (key: string, shift: boolean): boolean => {
    if (key === "Enter" && !shift) void send();
    else if (key === "Escape" && (edit || reply)) cancel();
    else return false;
    return true;
  };
  const keyNow = useRef(onKey);
  keyNow.current = onKey;
  useEffect(() => {
    // окно поверх отсеков не пускает клавиши наружу и передаёт их сюда само (miniKeys.ts)
    const el = input.current;
    const fn = (e: Event) => {
      const d = (e as CustomEvent<{ key: string; shift: boolean }>).detail;
      if (keyNow.current(d.key, d.shift)) e.preventDefault();
    };
    el?.addEventListener(MINI_KEY, fn);
    return () => el?.removeEventListener(MINI_KEY, fn);
  }, []);

  return (
    <div className="comm-composer">
      {reply || edit ? (
        <div className="comm-about" data-testid="comm-about">
          <span>
            {edit ? t("Изменить") : `${t("Ответить")}: ${reply!.callsign}`} — {(edit ?? reply)!.text.slice(0, 80) || "🖼"}
          </span>
          <button type="button" className="hud-btn orion-mini" aria-label={t("Отмена")} onClick={cancel}>✕</button>
        </div>
      ) : null}
      {files.length ? (
        <div className="comm-tray" data-testid="comm-tray">
          {files.map((f) => (
            <span key={f.id} className="comm-tray-pic">
              <img src={fileUrl(f.id, "thumb")} alt="" />
              <button type="button" aria-label={t("Удалить")} onClick={() => drop(f)}>✕</button>
            </span>
          ))}
        </div>
      ) : null}
      {note ? <div className="orion-note" role="status" data-testid="comm-status">{note}</div> : null}
      <div className="orion-compose">
        <textarea
          ref={input}
          data-testid="comm-input"
          rows={2}
          value={text}
          placeholder={t("Новое сообщение… Enter — отправить, Shift+Enter — новая строка")}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing || !onKey(e.key, e.shiftKey)) return;
            e.preventDefault();
            e.stopPropagation();
          }}
          onPaste={(e) => {
            const list = Array.from(e.clipboardData.files);
            if (!list.length || edit || !pictures) return;
            e.preventDefault();
            void add(list);
          }}
        />
        <div className="orion-compose-side">
          {pictures && !edit ? (
            <>
              <input
                ref={pick}
                type="file"
                accept="image/png,image/jpeg,image/webp,image/gif"
                multiple
                hidden
                data-testid="comm-file"
                onChange={(e) => {
                  void add(Array.from(e.target.files ?? []));
                  e.target.value = "";
                }}
              />
              <button type="button" className="hud-btn" data-testid="comm-attach" title={t("Картинка")} aria-label={t("Картинка")} disabled={busy || files.length >= limits.max_images} onClick={() => pick.current?.click()}>
                📎
              </button>
            </>
          ) : null}
          <button type="button" className={"hud-btn" + (dictation.listening ? " listening" : "")} data-testid="comm-voice" onClick={() => dictation.toggle()}>
            {dictation.listening ? t("comm_voice_stop") : t("comm_voice")}
          </button>
          <button type="button" className="hud-btn" data-testid="comm-hold" onPointerDown={() => dictation.start(true)} onPointerUp={() => dictation.stop()} onPointerCancel={() => dictation.stop()} onPointerLeave={() => dictation.stop()}>
            {t("comm_hold")}
          </button>
          <button type="button" className="hud-btn amber" data-testid="comm-send" disabled={busy || (!text.trim() && !files.length)} onClick={() => void send()}>
            {t("comm_send")}
          </button>
        </div>
      </div>
    </div>
  );
}
