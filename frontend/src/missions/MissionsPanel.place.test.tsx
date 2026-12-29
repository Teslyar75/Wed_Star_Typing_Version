import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it } from "vitest";
import { initI18n } from "../i18n/setup";
import { openPlace } from "../shell/place";
import MissionsPanel from "./MissionsPanel";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const drill = (id: string) => ({ id, lang: id.slice(0, 2), num: 1, title: id, sector: "", new: "", goal: 50, unlocked: true, best_stars: 0 });

it("миссия из ленты запускается, даже если карта другой раскладки пришла позже", async () => {
  const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
  const started: string[] = [];
  globalThis.fetch = (async () => new Response("{}", { status: 404 })) as typeof fetch;
  await initI18n("ru");
  globalThis.fetch = (async (url: string) => {
    if (url.includes("/start")) {
      started.push(url);
      return new Response(JSON.stringify({ mission_id: "ru-01", text: "ао" }));
    }
    if (url.includes("lang=en")) await wait(60);
    return new Response(JSON.stringify(url.includes("lang=en") ? [drill("en-01")] : url.includes("lang=ru") ? [drill("ru-01")] : []));
  }) as typeof fetch;
  const host = document.body.appendChild(document.createElement("div"));
  const root = createRoot(host);
  let bridge = 0;
  openPlace("missions", ["ru", "ru-01"]);
  await act(async () => {
    root.render(<MissionsPanel onOpenBridge={() => bridge++} />);
    await wait(120);
  });
  expect(started).toEqual(["/api/missions/drills/ru-01/start"]);
  expect(bridge).toBe(1);
  expect(host.textContent).toContain("ru-01");
  expect(host.textContent).not.toContain("en-01");
  act(() => root.unmount());
});
