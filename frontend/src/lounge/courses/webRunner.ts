/** HTML, CSS и JavaScript ученика выполняются в рамке без доступа к сайту: ни куки, ни страница ей не видны.
 *  Обвязка (`web_harness.js`) — та же, что на десктопе. */
import { ct } from "./courseI18n";
import type { RunResult } from "./api";

export type WebJob = { lang: string; code: string; page: string; mode: "run" | "check"; check?: string; solution?: string };

const EMPTY: RunResult = { output: "", error: "", ok: false, message: "", image: "" };
const LIMIT_MS = 15_000;
export const SANDBOX = "allow-scripts";

/** `</` экранируется, чтобы код ученика не закрыл тег script раньше времени. */
export function webPage(harness: string, job: WebJob): string {
  const safe = (text: string) => text.replaceAll("</", "<\\/").replaceAll("<!--", "<\\!--");
  return `<!doctype html><html lang="ru"><head><meta charset="utf-8"><title>Курс</title><script>${harness.replaceAll("</", "<\\/")}</script></head>`
    + `<body></body><script>runWebJob(${safe(JSON.stringify(job))}).then((r) => parent.postMessage({ course: r }, "*"));</script></html>`;
}

export function runWeb(harness: string, job: WebJob): Promise<RunResult> {
  return new Promise((resolve) => {
    const frame = document.createElement("iframe");
    frame.setAttribute("sandbox", SANDBOX);
    frame.setAttribute("aria-hidden", "true");
    frame.tabIndex = -1;
    frame.className = "course-frame-hidden";
    const finish = (result: RunResult) => {
      window.clearTimeout(timer);
      window.removeEventListener("message", listen);
      frame.remove();
      resolve(result);
    };
    const listen = (event: MessageEvent) => {
      if (event.source === frame.contentWindow && event.data?.course) finish({ ...EMPTY, ...event.data.course });
    };
    const timer = window.setTimeout(() => finish({ ...EMPTY, error: ct("web_slow") }), LIMIT_MS);
    window.addEventListener("message", listen);
    frame.srcdoc = webPage(harness, job);
    document.body.append(frame);
  });
}
