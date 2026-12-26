// @vitest-environment jsdom
import { act, useState } from "react";
import { createRoot } from "react-dom/client";
import { expect, it } from "vitest";
import { EN_PAGES, LANGUAGES_PAGES } from "../shell/routes";
import PageGroups, { PAGE_GROUPS } from "./PageGroups";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

it("у каждой страницы есть место: группа или ⚙", () => {
  const all = PAGE_GROUPS.flatMap((g) => g.pages);
  expect(new Set(all).size).toBe(all.length);
  for (const p of [...EN_PAGES, ...LANGUAGES_PAGES]) expect(all.includes(p) || p === "settings", p).toBe(true);
});

it("группа показывает свои страницы и помнит последнюю", async () => {
  const box = document.body.appendChild(document.createElement("div"));
  const root = createRoot(box);
  function Host() {
    const [page, go] = useState("overview");
    return <PageGroups attr="lang" ids={LANGUAGES_PAGES} page={page} label={(id) => id} onGo={go} />;
  }
  await act(async () => root.render(<Host />));
  const pages = () => [...box.querySelectorAll("[data-lang-nav]")].map((b) => b.getAttribute("data-lang-nav"));
  const click = (q: string) => act(async () => (box.querySelector(q) as HTMLButtonElement).click());
  expect(pages()).toEqual(["overview", "lessons", "practice", "reading", "review"]);
  await click('[data-lang-group="words"]');
  await click('[data-lang-nav="lists"]');
  await click('[data-lang-group="log"]');
  expect(pages()).toEqual([]);
  await click('[data-lang-group="words"]');
  expect(box.querySelector('[aria-current="page"]')?.getAttribute("data-lang-nav")).toBe("lists");
  await act(async () => root.unmount());
});
