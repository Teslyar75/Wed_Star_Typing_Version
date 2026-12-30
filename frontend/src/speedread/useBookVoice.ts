/** Чтение книги вслух: живой голос с сервера, следующие фразы загружаются заранее.
 *  Сбой голоса: повтор, второй голос того же языка, затем голос браузера (десктоп — edge_engine.py). */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { speakUtterance, stopSpeaking } from "../english/speak";
import { useRadio } from "../radio/radioStore";
import { segAt, segments } from "./bookText";

export type Voice = { id: string; lang: string; accent: string; gender: "F" | "M"; name: string };
/** Первый голос языка — по умолчанию: русский Дмитрий отвечает надёжнее Светланы. */
const FIRST: Record<string, string> = { ru: "ru-RU-DmitryNeural", en: "en-US-AvaNeural", uk: "uk-UA-OstapNeural" };
const AHEAD = 3;
const KEY = "st_book_voice";
export const RATES = [0.55, 0.7, 0.85, 1, 1.15, 1.3, 1.45, 1.6, 1.75, 1.9];

type Prefs = { voice: Record<string, string>; rate: number };
const load = (): Prefs => {
  try {
    return { voice: {}, rate: 1, ...(JSON.parse(localStorage.getItem(KEY) || "{}") as Partial<Prefs>) };
  } catch {
    return { voice: {}, rate: 1 };
  }
};

export function useBookVoice(book: string, lang: string) {
  const [prefs, setPrefs] = useState(load);
  const [voices, setVoices] = useState<Voice[]>([]);
  const [state, setState] = useState<"idle" | "playing" | "paused">("idle");
  const [index, setIndex] = useState(0);
  const [waiting, setWaiting] = useState(false);
  const [spare, setSpare] = useState(false);            // читает голос браузера
  const [ended, setEnded] = useState(false);
  const segs = useMemo(() => segments(book), [book]);
  const run = useRef(0);                                // номер запуска: опоздавший звук молчит
  const audio = useRef<HTMLAudioElement | null>(null);
  const ready = useRef(new Map<string, HTMLAudioElement>());

  useEffect(() => {
    let alive = true;
    fetch("/api/tts/voices").then((r) => r.json()).then((d: { voices?: Voice[] }) => alive && setVoices(d.voices ?? [])).catch(() => undefined);
    return () => { alive = false; };
  }, []);
  const own = useMemo(() => {
    const rows = voices.filter((v) => v.lang === lang);
    return [...rows.filter((v) => v.id === FIRST[lang]), ...rows.filter((v) => v.id !== FIRST[lang])];
  }, [voices, lang]);
  const saved = prefs.voice[lang];
  const voice = own.some((v) => v.id === saved) ? saved! : own[0]?.id ?? "";

  const urlOf = useCallback((i: number, id: string) =>
    `/api/tts?${new URLSearchParams({ text: segs[i]!.text.replace(/\s+/g, " "), voice: id, rate: prefs.rate.toFixed(2) })}`, [segs, prefs.rate]);

  const hush = useCallback(() => {
    run.current++;
    audio.current?.pause();
    audio.current = null;
    stopSpeaking();
  }, []);

  const play = useCallback((from: number) => {
    hush();
    const my = run.current;
    useRadio.getState().holdDuck("book");
    setState("playing");
    setEnded(false);
    const step = (i: number) => {
      if (my !== run.current) return;
      if (i >= segs.length) {
        useRadio.getState().releaseDuck("book");
        setState("idle");
        setEnded(true);
        return;
      }
      setIndex(i);
      setWaiting(true);
      const tries = voice ? [voice, voice, own.find((v) => v.id !== voice)?.id ?? ""].filter(Boolean) : [];
      const attempt = (n: number) => {
        if (my !== run.current) return;
        const id = tries[n];
        if (!id) {
          setSpare(true);
          speakUtterance({
            text: segs[i]!.text, lang, rate: prefs.rate, engine: "browser",
            onStart: () => my === run.current && setWaiting(false),
            onEnd: () => step(i + 1),
          });
          return;
        }
        const url = urlOf(i, id);
        const a = (n === 0 && ready.current.get(url)) || new Audio(url);
        audio.current = a;
        a.onplaying = () => {
          if (my !== run.current) return;
          setWaiting(false);
          setSpare(false);
        };
        a.onended = () => step(i + 1);
        a.onerror = () => attempt(n + 1);
        void a.play().catch(() => a.error && attempt(n + 1));
      };
      const keep = new Map<string, HTMLAudioElement>();
      if (voice) {
        for (let k = i; k <= Math.min(segs.length - 1, i + AHEAD); k++) {
          const url = urlOf(k, voice);
          const a = ready.current.get(url) ?? new Audio(url);
          a.preload = "auto";
          if (!a.error) keep.set(url, a);
        }
      }
      ready.current = keep;
      attempt(0);
    };
    step(from);
  }, [hush, segs, voice, own, lang, prefs.rate, urlOf]);

  const stop = useCallback((next: "idle" | "paused" = "idle") => {
    hush();
    useRadio.getState().releaseDuck("book");
    setWaiting(false);
    setState(next);
  }, [hush]);
  useEffect(() => () => stop(), [stop, book]);

  /** Новый голос или темп: перечитать текущую фразу. */
  const again = useRef(false);
  const change = (patch: Partial<Prefs>) => {
    const next = { ...prefs, ...patch };
    localStorage.setItem(KEY, JSON.stringify(next));
    again.current = state === "playing";
    setPrefs(next);
  };
  useEffect(() => {
    if (!again.current) return;
    again.current = false;
    play(index);
  }, [prefs, play, index]);

  return {
    state, waiting, spare, ended, voices: own, voice, rate: prefs.rate,
    seg: state === "idle" ? null : segs[index] ?? null,
    left: segs.length ? 1 - (segs[index]?.a ?? 0) / Math.max(1, book.length) : 0,
    playFrom: (at: number) => play(segAt(segs, at)),
    resume: () => play(index),
    pause: () => stop("paused"),
    stop: () => stop(),
    move: (d: number) => {
      const i = Math.max(0, Math.min(segs.length - 1, index + d));
      if (state === "playing") play(i);
      else setIndex(i);
    },
    setVoice: (id: string) => change({ voice: { ...prefs.voice, [lang]: id } }),
    setRate: (d: number) => {
      const i = RATES.reduce((best, r, k) => (Math.abs(r - prefs.rate) < Math.abs(RATES[best]! - prefs.rate) ? k : best), 0);
      change({ rate: RATES[Math.max(0, Math.min(RATES.length - 1, i + d))]! });
    },
  };
}
