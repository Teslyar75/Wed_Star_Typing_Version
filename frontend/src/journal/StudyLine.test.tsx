import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import StudyLine, { TEXT, clock } from "./StudyLine";

let host: HTMLDivElement;
let root: Root;

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});

async function show(lang: string, body: unknown): Promise<string[]> {
  const urls: string[] = [];
  vi.stubGlobal("fetch", async (url: string) => {
    urls.push(url);
    return new Response(JSON.stringify(body), { status: 200 });
  });
  await act(async () => root.render(<StudyLine lang={lang} />));
  await act(async () => new Promise((r) => setTimeout(r, 0)));
  return urls;
}

test("складывает дни и показывает только те устройства, где занимались", async () => {
  const urls = await show("de", {
    days: [
      { day: "2026-12-23", items: 30, good: 20, seconds: 3600 },
      { day: "2026-12-24", items: 12, good: 9, seconds: 610 },
    ],
    clients: { web: 22, desktop: 20 },
  });
  expect(host.textContent).toMatch(/42 .*1:10 .*22 .*20$/);
  expect(urls).toEqual(["/api/journal/days?days=14&lang=de"]);
});

test("занятий нет — строки нет", async () => {
  await show("fr", { days: [], clients: {} });
  expect(host.textContent).toBe("");
});

test("время и переводы", () => {
  expect([clock(0), clock(5), clock(4210)]).toEqual(["0:00", "0:01", "1:10"]);
  expect(Object.keys(TEXT).sort()).toEqual(["de", "en", "es", "fr", "it", "ru", "uk"]);
});
