// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { createRoot } from "react-dom/client";
import { flushSync } from "react-dom";
import { initI18n } from "../i18n/setup";
import WarehousePage from "./WarehousePage";

async function settle() {
  for (let i = 0; i < 6; i += 1) {
    await new Promise((r) => setTimeout(r, 0));
  }
}

beforeEach(async () => {
  await initI18n("ru");
});

describe("WarehousePage — разбор ответа и слоты качества", () => {
  let host: HTMLDivElement;

  beforeEach(() => {
    host = document.createElement("div");
    document.body.appendChild(host);
  });

  afterEach(() => {
    host.remove();
    vi.restoreAllMocks();
  });

  it("читает объект { cards, counts, cap } и открывает карточку со слотами", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        if (url.includes("/api/english/warehouse/cards")) {
          return {
            ok: true,
            json: async () => ({
              cards: [
                {
                  id: 7,
                  word: "bridge",
                  translation: "мостик",
                  example: "Go to the bridge.",
                  pos: "noun",
                  q_filled: 3,
                  q_goal: 10,
                  q_hint: "слово + фразы",
                  left_today: 4,
                  sentences: [{ en: "Go to the bridge.", ru: "Иди на мостик." }],
                },
              ],
              counts: { today: 1, shelf: 1, away: 0, done: 2 },
              cap: 5,
            }),
          };
        }
        return { ok: true, json: async () => ({}) };
      }),
    );

    const root = createRoot(host);
    flushSync(() => root.render(<WarehousePage />));
    await settle();

    expect(host.textContent).toContain("мостик");
    expect(host.textContent).toContain("СЕГОДНЯ ПОВТОРИТЬ (1)");
    expect(host.textContent).toContain("качество 3/10");

    const openBtn = host.querySelector<HTMLButtonElement>(".en-wh-row-main");
    expect(openBtn).not.toBeNull();
    flushSync(() => openBtn!.click());
    await settle();

    expect(host.querySelectorAll(".en-wh-slot").length).toBe(10);
    expect(host.querySelectorAll(".en-wh-slot.on").length).toBe(3);
    root.unmount();
  });
});
