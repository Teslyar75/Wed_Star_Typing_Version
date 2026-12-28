/**
 * Русская речь → текст внутри браузера: для сервера без своей модели (версии на Go).
 * Модель та же, что у десктопа (stamina/voice/stt.py, LANG = "ru"), лежит в /models/.
 */
import type { Model } from "vosk-browser";

const RATE = 16000;
const MODEL_PATH = "/models/vosk-model-small-ru.tar.gz";
const LOAD_MS = 60_000;
const FINAL_MS = 60_000;

let model: Promise<Model> | null = null;

function within<T>(work: Promise<T>, ms: number): Promise<T> {
  let timer = 0;
  const late = new Promise<never>((_, reject) => {
    timer = window.setTimeout(() => reject(new Error("no-asr")), ms);
  });
  return Promise.race([work, late]).finally(() => window.clearTimeout(timer));
}

async function load(): Promise<Model> {
  const r = await fetch(MODEL_PATH, { method: "HEAD" }).catch(() => null);
  // Страница сайта вместо файла — это не модель: Vosk ждал бы её вечно.
  if (!r?.ok || /text\/html/i.test(r.headers.get("content-type") || "")) throw new Error("no-asr");
  const { createModel } = await import("vosk-browser");
  return within(createModel(new URL(MODEL_PATH, window.location.origin).href), LOAD_MS);
}

/** Звук — моно 16 кГц. Нет модели — ошибка "no-asr". */
export async function recognizeRussian(pcm: Int16Array): Promise<string> {
  model ??= load().catch(() => {
    model = null;
    throw new Error("no-asr");
  });
  const m = await model;
  const rec = new m.KaldiRecognizer(RATE);
  try {
    const parts: string[] = [];
    const pieces = Math.ceil(pcm.length / RATE);
    const done = new Promise<void>((resolve) => {
      let answered = 0;
      // На каждый кусок приходит один ответ, на последний запрос — итоговый.
      const next = () => {
        answered += 1;
        if (answered === pieces) rec.retrieveFinalResult();
        else if (answered > pieces) resolve();
      };
      rec.on("partialresult", next);
      rec.on("result", (msg) => {
        const text = (msg as unknown as { result: { text?: string } }).result.text?.trim();
        if (text) parts.push(text);
        next();
      });
    });
    for (let i = 0; i < pieces; i++) {
      const part = pcm.subarray(i * RATE, (i + 1) * RATE);
      rec.acceptWaveformFloat(Float32Array.from(part, (v) => v / 0x8000), RATE);
    }
    await within(done, FINAL_MS);
    return parts.join(" ");
  } finally {
    rec.remove();
  }
}
