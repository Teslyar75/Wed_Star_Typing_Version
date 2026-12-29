/**
 * Живой MP3 в Edge и WebView2. Edge 159 получает поток, но обычный <audio> на нём молчит: ждёт
 * конца файла, которого у эфира нет. Тот же поток через MediaSource играет. Остальные браузеры
 * и форматы идут прежним путём. Файл общий: My_Lab_Star_GO radio/src/liveMp3.ts и
 * Star Typing Web frontend/src/radio/liveMp3.ts.
 */
export type Live = {
  /** Адрес для <audio>: сам поток или blob: от MediaSource. */
  uri: string;
  /** Поток идёт через MediaSource: на паузе его надо закрыть, иначе он копится в памяти. */
  piped: boolean;
  stop: () => void;
};

const KEEP_S = 20;
const CONNECT_MS = 8000;

export const needsPipe = (agent: string): boolean => /\bEdg\//.test(agent);
export const isMp3 = (type: string | null): boolean => /^audio\/(mpeg|mp3|x-mpeg|mpeg3)\b/i.test(type ?? "");

const plain = (url: string): Live => ({ uri: url, piped: false, stop: () => undefined });

export async function openLive(url: string): Promise<Live> {
  if (typeof navigator === "undefined" || typeof MediaSource === "undefined") return plain(url);
  if (!needsPipe(navigator.userAgent) || !MediaSource.isTypeSupported("audio/mpeg")) return plain(url);
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), CONNECT_MS);
  try {
    const r = await fetch(url, { signal: ac.signal, cache: "no-store", credentials: "omit" });
    if (r.ok && r.body && isMp3(r.headers.get("content-type"))) return pipe(r.body.getReader(), ac);
    ac.abort();
  } catch {
    /* станция не разрешает читать поток странице: остаётся обычный путь */
  } finally {
    clearTimeout(timer);
  }
  return plain(url);
}

function pipe(reader: ReadableStreamDefaultReader<Uint8Array>, ac: AbortController): Live {
  const media = new MediaSource();
  const uri = URL.createObjectURL(media);
  let stopped = false;
  const stop = () => {
    if (stopped) return;
    stopped = true;
    ac.abort();
    URL.revokeObjectURL(uri);
  };
  const end = (why?: "network") => {
    if (media.readyState === "open") media.endOfStream(why);
  };
  const run = async () => {
    const buf = media.addSourceBuffer("audio/mpeg");
    const idle = () => new Promise<void>((ok) => buf.addEventListener("updateend", () => ok(), { once: true }));
    /** Сыгранное не храним: эфир идёт часами. */
    const trim = async (keep: number) => {
      const b = buf.buffered;
      if (!b.length) return;
      const till = b.end(b.length - 1) - keep;
      if (till <= b.start(0)) return;
      const done = idle();
      buf.remove(b.start(0), till);
      await done;
    };
    while (!stopped) {
      const { done, value } = await reader.read();
      if (done) return end();
      for (let tries = 0; !stopped; tries++) {
        try {
          const ready = idle();
          buf.appendBuffer(value as BufferSource);
          await ready;
          break;
        } catch (e) {
          if ((e as Error).name !== "QuotaExceededError" || tries) throw e;
          await trim(KEEP_S / 2);
        }
      }
      const b = buf.buffered;
      if (b.length && b.end(b.length - 1) - b.start(0) > KEEP_S * 6) await trim(KEEP_S * 3);
    }
  };
  media.addEventListener("sourceopen", () => {
    void run().catch(() => {
      if (!stopped) end("network");
    });
  }, { once: true });
  return { uri, piped: true, stop };
}
