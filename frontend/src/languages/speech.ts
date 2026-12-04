/** Минимальные типы Web Speech API: в lib.dom браузерного распознавания нет. */

export type LangRecognitionAlternative = { transcript: string };

export type LangRecognitionResult = {
  length: number;
  [index: number]: LangRecognitionAlternative;
};

export type LangRecognitionEvent = {
  results: {
    length: number;
    [index: number]: LangRecognitionResult;
  };
};

export type LangRecognitionErrorEvent = { error: string };

export interface LangRecognition {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  continuous: boolean;
  start(): void;
  stop(): void;
  abort(): void;
  onresult: ((event: LangRecognitionEvent) => void) | null;
  onerror: ((event: LangRecognitionErrorEvent) => void) | null;
  onend: (() => void) | null;
}

type LangRecognitionCtor = new () => LangRecognition;

/** Конструктор распознавания речи (Chrome/Edge), иначе null. */
export function speechRecognitionCtor(): LangRecognitionCtor | null {
  const w = window as unknown as {
    SpeechRecognition?: LangRecognitionCtor;
    webkitSpeechRecognition?: LangRecognitionCtor;
  };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}
