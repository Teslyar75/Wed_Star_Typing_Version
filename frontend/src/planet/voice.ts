/** Голос игры: микрофон слушает изучаемый язык, сервер решает, что прозвучало. */
import { listenOnce } from "../english/asr";

export const SPEECH: Record<string, string> = { en: "en-US", de: "de-DE", fr: "fr-FR", es: "es-ES", it: "it-IT" };

/** Одна фраза с микрофона: варианты распознавания; deaf — слушать нечем. */
export async function hear(lang: string, onStop: (stop: () => void) => void): Promise<{ heard: string[]; deaf: boolean }> {
  const r = await listenOnce({ expected: "", lang: SPEECH[lang], onReadyStop: onStop });
  return { heard: [...new Set([r.transcript, ...r.alternatives].map((s) => s.trim()).filter(Boolean))], deaf: r.engine === "none" };
}
