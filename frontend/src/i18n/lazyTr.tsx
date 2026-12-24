/**
 * Ленивый перевод: строка из словаря показывается сразу, а её перевод на язык интерфейса
 * запрашивается, только когда она появилась на экране (пачками, backend/app/localize.py).
 */
import { useEffect, useRef, useSyncExternalStore } from "react";
import { getLang } from "../i18n";

async function ask(body: object): Promise<Record<string, string>> {
  const r = await fetch("/api/localize", {
    method: "POST",
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!r.ok) throw new Error(String(r.status));
  return ((await r.json()) as { tr: Record<string, string> }).tr;
}

const MAX = 60;
const done = new Map<string, string>();
const queue = new Map<string, { study: string; dst: string; text: string; tries: number }>();
const subs = new Set<() => void>();
let timer: ReturnType<typeof setTimeout> | null = null;

const key = (study: string, dst: string, text: string) => `${study}|${dst}|${text}`;

/** Перевод на языке интерфейса уже есть или не нужен? Русский глосс — кириллица, запасной английский — нет. */
function needs(text: string, study: string, dst: string): boolean {
  if (!text || dst === study) return false;
  const cyrillic = /[а-яё]/i.test(text);
  return cyrillic ? dst !== "ru" : dst !== "en" && /^[a-z][a-z ;,.()'!?-]*$/i.test(text);
}

function plan(ms: number) {
  timer ??= setTimeout(() => void flush(), ms);
}

async function flush() {
  timer = null;
  const first = queue.values().next().value;
  if (!first) return;
  const { study, dst } = first;
  const part = [...queue.entries()].filter(([, j]) => j.study === study && j.dst === dst).slice(0, MAX);
  part.forEach(([k]) => queue.delete(k));
  let tr: Record<string, string> | null = null;
  try {
    tr = await ask({ study, dst, texts: part.map(([, j]) => j.text) });
  } catch {
    /* нет сети — спросим позже */
  }
  let again = false;
  for (const [k, j] of part) {
    const got = tr?.[j.text];
    if (got) done.set(k, got);
    else if (j.tries < 4) {
      queue.set(k, { ...j, tries: j.tries + 1 });
      again = true;
    } else done.set(k, j.text);
  }
  if (queue.size) plan(again ? 5000 : 60); // отказ переводчика — чуть позже ещё раз
  subs.forEach((cb) => cb());
}

function request(study: string, dst: string, text: string) {
  const k = key(study, dst, text);
  if (done.has(k) || queue.has(k)) return;
  queue.set(k, { study, dst, text, tries: 0 });
  plan(60);
}

const subscribe = (cb: () => void) => {
  subs.add(cb);
  return () => void subs.delete(cb);
};

/** Подпись из словаря на языке интерфейса; переводится, когда попала в видимую область. */
export default function Tr({ text, study = "en" }: { text?: string | null; study?: string }) {
  const raw = (text ?? "").trim();
  const dst = getLang();
  const ref = useRef<HTMLSpanElement>(null);
  const got = useSyncExternalStore(subscribe, () => done.get(key(study, dst, raw)));
  const want = got === undefined && needs(raw, study, dst);
  useEffect(() => {
    if (!want || !ref.current) return;
    if (typeof IntersectionObserver === "undefined") {
      request(study, dst, raw);
      return;
    }
    const io = new IntersectionObserver((es) => {
      if (es.some((e) => e.isIntersecting)) {
        io.disconnect();
        request(study, dst, raw);
      }
    });
    io.observe(ref.current);
    return () => io.disconnect();
  }, [want, raw, study, dst]);
  return <span ref={ref}>{got ?? text}</span>;
}
