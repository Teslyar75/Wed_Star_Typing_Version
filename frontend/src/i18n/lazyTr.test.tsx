// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";
import Tr from "./lazyTr";
import { initI18n } from "./setup";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
afterEach(() => vi.unstubAllGlobals());

it("переводит только показавшиеся строки, одним запросом и один раз", async () => {
  await initI18n("uk");
  const seen: ((e: { isIntersecting: boolean }[]) => void)[] = [];
  vi.stubGlobal("IntersectionObserver", class {
    constructor(cb: (e: { isIntersecting: boolean }[]) => void) { seen.push(cb); }
    observe() {}
    disconnect() {}
  });
  const asked: string[][] = [];
  vi.stubGlobal("fetch", async (_u: string, o: { body: string }) => {
    const { texts } = JSON.parse(o.body) as { texts: string[] };
    asked.push(texts);
    return new Response(JSON.stringify({ tr: Object.fromEntries(texts.map((x) => [x, `uk:${x}`])) }));
  });
  const box = document.body.appendChild(document.createElement("div"));
  const root = createRoot(box);
  const wait = () => act(async () => new Promise((r) => setTimeout(r, 120)));
  await act(async () => root.render(<>{["кот", "дом", "лес"].map((x) => <Tr key={x} text={x} />)}<Tr text="wood" study="de" /></>));
  await wait();
  expect(asked).toEqual([]);
  await act(async () => [seen[0]!, seen[1]!].forEach((cb) => cb([{ isIntersecting: true }])));
  await wait();
  expect(asked).toEqual([["кот", "дом"]]);
  expect(box.textContent).toBe("uk:котuk:домлесwood");
  await act(async () => root.render(<Tr key="again" text="кот" />));
  await wait();
  expect(asked.length).toBe(1);
  expect(box.textContent).toBe("uk:кот");
  await act(async () => root.unmount());
});

it("отказ переводчика — спросит ещё раз, а пока исходная подпись", async () => {
  vi.useFakeTimers();
  vi.stubGlobal("IntersectionObserver", undefined);
  let n = 0;
  vi.stubGlobal("fetch", async () => new Response(JSON.stringify({ tr: ++n < 2 ? {} : { поле: "ланок" } })));
  const box = document.body.appendChild(document.createElement("div"));
  const root = createRoot(box);
  await act(async () => root.render(<Tr text="поле" />));
  await act(async () => vi.advanceTimersByTimeAsync(200));
  expect([n, box.textContent]).toEqual([1, "поле"]);
  await act(async () => vi.advanceTimersByTimeAsync(5200));
  expect([n, box.textContent]).toEqual([2, "ланок"]);
  await act(async () => root.unmount());
  vi.useRealTimers();
});
