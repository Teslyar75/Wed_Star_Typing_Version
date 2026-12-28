/**
 * Голосовой ввод «Ориона»: пишем PCM в браузере → WAV → POST /api/orion/asr.
 * Работает в Brave/Chrome/Firefox без облачного Web Speech (локальный Vosk на сервере).
 */

export type VoiceCapture = {
  /** Остановить запись, отправить WAV на сервер и вернуть распознанный текст. */
  stop: () => Promise<string>;
  /** Отменить запись без отправки. */
  cancel: () => void;
};

export type VoiceCaptureOpts = {
  maxMs?: number;
  onAutoStop?: () => void;
  onLevel?: (rms: number) => void;
};

const DEFAULT_MAX_MS = 60_000;
const TARGET_RATE = 16000;

function encodeWav(pcm: Int16Array, sampleRate: number): Blob {
  const dataSize = pcm.length * 2;
  const buf = new ArrayBuffer(44 + dataSize);
  const view = new DataView(buf);
  const writeStr = (off: number, s: string) => {
    for (let i = 0; i < s.length; i++) view.setUint8(off + i, s.charCodeAt(i));
  };
  writeStr(0, "RIFF");
  view.setUint32(4, 36 + dataSize, true);
  writeStr(8, "WAVE");
  writeStr(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeStr(36, "data");
  view.setUint32(40, dataSize, true);
  let o = 44;
  for (let i = 0; i < pcm.length; i++, o += 2) view.setInt16(o, pcm[i]!, true);
  return new Blob([buf], { type: "audio/wav" });
}

function downsampleTo16k(input: Float32Array, srcRate: number): Int16Array {
  if (srcRate === TARGET_RATE) {
    const out = new Int16Array(input.length);
    for (let i = 0; i < input.length; i++) {
      const s = Math.max(-1, Math.min(1, input[i]!));
      out[i] = s < 0 ? s * 0x8000 : s * 0x7fff;
    }
    return out;
  }
  const ratio = srcRate / TARGET_RATE;
  const nOut = Math.max(1, Math.floor(input.length / ratio));
  const out = new Int16Array(nOut);
  for (let i = 0; i < nOut; i++) {
    const srcI = Math.floor(i * ratio);
    const s = Math.max(-1, Math.min(1, input[srcI] ?? 0));
    out[i] = s < 0 ? s * 0x8000 : s * 0x7fff;
  }
  return out;
}

export async function startVoiceCapture(opts: VoiceCaptureOpts = {}): Promise<VoiceCapture> {
  if (!navigator.mediaDevices?.getUserMedia) throw new Error("mic_none");
  const AC = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AC) throw new Error("mic_none");

  let stream: MediaStream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        channelCount: 1,
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
      },
    });
  } catch (e) {
    const name = (e as { name?: string })?.name || "";
    if (name === "NotAllowedError" || name === "SecurityError" || name === "PermissionDeniedError") {
      throw new Error("mic_denied");
    }
    throw new Error("mic_none");
  }

  const ctx = new AC();
  const inputRate = ctx.sampleRate || 48000;
  const source = ctx.createMediaStreamSource(stream);
  const processor = ctx.createScriptProcessor(4096, 1, 1);
  const silent = ctx.createGain();
  silent.gain.value = 0;
  source.connect(processor);
  processor.connect(silent);
  silent.connect(ctx.destination);

  const chunks: Float32Array[] = [];
  let closed = false;
  let stopPromise: Promise<string> | null = null;

  processor.onaudioprocess = (ev) => {
    if (closed) return;
    const input = ev.inputBuffer.getChannelData(0);
    const copy = new Float32Array(input.length);
    copy.set(input);
    chunks.push(copy);
    if (opts.onLevel) {
      let sum = 0;
      for (let i = 0; i < copy.length; i += 4) sum += copy[i]! * copy[i]!;
      opts.onLevel(Math.sqrt(sum / Math.max(1, Math.floor(copy.length / 4))));
    }
  };

  const teardown = () => {
    if (closed) return;
    closed = true;
    window.clearTimeout(maxTimer);
    processor.onaudioprocess = null;
    try { processor.disconnect(); } catch { /* */ }
    try { source.disconnect(); } catch { /* */ }
    try { silent.disconnect(); } catch { /* */ }
    stream.getTracks().forEach((tr) => tr.stop());
    void ctx.close().catch(() => undefined);
  };

  const maxTimer = window.setTimeout(() => {
    if (!closed) opts.onAutoStop?.();
  }, opts.maxMs ?? DEFAULT_MAX_MS);

  const cancel = () => {
    teardown();
  };

  const stop = (): Promise<string> => {
    if (stopPromise) return stopPromise;
    teardown();
    stopPromise = (async () => {
      let total = 0;
      for (const c of chunks) total += c.length;
      const merged = new Float32Array(total);
      let off = 0;
      for (const c of chunks) {
        merged.set(c, off);
        off += c.length;
      }
      if (total === 0) throw new Error("mic_silent");
      const pcm = downsampleTo16k(merged, inputRate);
      if (pcm.length < TARGET_RATE * 0.2) throw new Error("mic_silent");
      const wav = encodeWav(pcm, TARGET_RATE);
      const fd = new FormData();
      fd.append("audio", wav, "orion-voice.wav");
      let r: Response;
      try {
        r = await fetch("/api/orion/asr", { method: "POST", credentials: "include", body: fd });
      } catch {
        throw new Error("network");
      }
      let text: string;
      if (r.status === 503) {
        text = await (await import("./browserVosk")).recognizeRussian(pcm); // у сервера нет модели речи
      } else if (!r.ok) {
        throw new Error(`http-${r.status}`);
      } else {
        text = (((await r.json()) as { text?: string }).text || "").trim();
      }
      if (!text) throw new Error("mic_silent");
      return text;
    })();
    return stopPromise;
  };

  return { stop, cancel };
}
