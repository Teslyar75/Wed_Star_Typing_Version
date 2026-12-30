/** Запросы курсов и запуск кода: SQL, mongosh и Go — на сервере, Python и веб-страницы — в браузере. */
import { ct } from "./courseI18n";
import { runWeb, webPage, type WebJob } from "./webRunner";

export type Item = {
  id: string;
  kind: "quiz" | "answer" | "code" | "file" | "take" | "do";
  prompt: string;
  xp: number;
  options?: string[];
  title?: string;
  start?: string;
  need?: string[];
  page?: string;
  hints?: number;
  /** шаги «Мастерской» */
  paths?: string[];
  run?: string;
  own?: boolean;
};
export type Lesson = { id: string; title: string; module: string; theory: string; items: Item[] };
export type Brief = { done: string[]; due: string[]; score: number; saved: boolean };
export type Course = Brief & {
  id: string;
  lang: "sql" | "mongo" | "go" | "python" | "html" | "css" | "js" | "net" | "project";
  lessons: Lesson[];
  lesson: string;
  drafts: Record<string, string>;
};
export type RunResult = {
  output: string;
  error: string;
  ok: boolean;
  message: string;
  image: string;
  /** страница ученика целиком — показать живой */
  live?: string;
  /** остановлен вечный цикл: живую страницу не показываем, она бы снова зависла */
  endless?: boolean;
  after?: string;
  xp_gained?: number;
} & Partial<Brief>;

const BASE = "/api/lounge/courses";
const EMPTY: RunResult = { output: "", error: "", ok: false, message: "", image: "" };
const RUN_LIMIT_MS = 30_000;

export async function call<T>(path: string, body?: unknown, method = body === undefined ? "GET" : "POST"): Promise<T> {
  const res = await fetch(`${BASE}${path}`, {
    method,
    credentials: "include",
    headers: body === undefined ? undefined : { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (!res.ok) throw new Error(res.status === 429 || res.status === 503 ? ct("busy") : `HTTP ${res.status}`);
  return (await res.json()) as T;
}

let worker: Worker | null = null;
let harness = "";
let webHarness = "";
const isWeb = (lang: Course["lang"]) => lang === "html" || lang === "css" || lang === "js" || lang === "net";

function stopPython(): void {
  worker?.terminate();
  worker = null;
}

/** Код numpy/pandas/matplotlib виден по импортам: «Выполнить» работает и без списка %%need. */
function packagesFor(code: string, need: string[]): string[] {
  const used = ["numpy", "pandas", "matplotlib"].filter((name) => new RegExp(`^\\s*(import|from)\\s+${name}\\b`, "m").test(code));
  return [...new Set([...need.filter((name) => name !== "torch"), ...used])];
}

async function runPython(job: Record<string, string>, need: string[], onStatus: (text: string) => void): Promise<RunResult> {
  harness ||= (await call<{ source: string }>("/harness.py")).source;
  worker ??= new Worker(new URL("./pythonWorker.js", import.meta.url), { type: "module" });
  const current = worker;
  onStatus(ct("py_load"));
  return new Promise((resolve) => {
    let timer = 0;
    current.onmessage = ({ data }: MessageEvent<{ type: string; result?: RunResult; message?: string }>) => {
      if (data.type === "started") {
        onStatus(ct("running"));
        timer = window.setTimeout(() => {
          stopPython();
          resolve({ ...EMPTY, error: ct("py_slow") });
        }, RUN_LIMIT_MS);
        return;
      }
      window.clearTimeout(timer);
      if (data.type === "result") resolve(data.result!);
      else {
        stopPython();
        resolve({ ...EMPTY, error: ct("py_fail"), message: data.message ?? "" });
      }
    };
    current.onerror = () => {
      stopPython();
      resolve({ ...EMPTY, error: ct("py_fail") });
    };
    current.postMessage({ harness, job, packages: packagesFor(job.code ?? "", need) });
  });
}

export async function runCode(
  course: Course, item: Item, code: string, check: boolean, onStatus: (text: string) => void,
): Promise<RunResult> {
  const body = { code, item: check ? item.id : "" };
  if (isWeb(course.lang)) return runPage(course, item, code, check, onStatus);
  if (course.lang !== "python") {
    onStatus(ct("running"));
    return call<RunResult>(`/${course.id}/run`, body);
  }
  if (item.need?.includes("torch")) return { ...EMPTY, message: ct("torch") };
  const { job, rule, after } = await call<{ job: Record<string, string>; rule: string; after: string }>(`/${course.id}/job`, body);
  let result = await runPython(job, item.need ?? [], onStatus);
  if (!check) return result;
  if (result.ok && rule) result = { ...result, ok: false, message: rule };
  return record(course, item, result, after);
}

async function record(course: Course, item: Item, result: RunResult, after: string): Promise<RunResult> {
  const saved = await call<Brief & { xp_gained: number }>(`/${course.id}/result`, { item: item.id, ok: result.ok });
  return { ...result, ...saved, after: result.ok ? after : "" };
}

/** HTML, CSS, JavaScript и учебная сеть: проверка — в скрытой рамке, готовую страницу показываем живой. */
async function runPage(
  course: Course, item: Item, code: string, check: boolean, onStatus: (text: string) => void,
): Promise<RunResult> {
  onStatus(ct("running"));
  webHarness ||= (await call<{ source: string }>("/harness.js")).source;
  const plain: WebJob = { lang: course.lang, code, page: item.page ?? "", mode: "run" };
  const task = check ? await call<{ job: WebJob; rule: string; after: string }>(`/${course.id}/job`, { code, item: item.id }) : null;
  let result = await runWeb(webHarness, task?.job ?? plain);
  if ((course.lang !== "js" || item.page) && !result.endless && result.error !== ct("web_slow")) result.live = webPage(webHarness, plain);
  if (!task) return result;
  if (result.ok && task.rule) result = { ...result, ok: false, message: task.rule };
  return record(course, item, result, task.after);
}
