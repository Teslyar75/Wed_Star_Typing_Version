// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { createRoot } from "react-dom/client";
import { flushSync } from "react-dom";
import "../i18n/setup";
import BookCardsView from "./BookCardsView";

async function settle() {
  for (let i = 0; i < 6; i += 1) {
    await new Promise((r) => setTimeout(r, 0));
  }
}

describe("BookCardsView — хаб и практика предложений (RU → целевой язык)", () => {
  let host: HTMLDivElement;

  beforeEach(() => {
    host = document.createElement("div");
    document.body.appendChild(host);
  });

  afterEach(() => {
    host.remove();
    vi.restoreAllMocks();
  });

  it("отображает книги со счётчиками, запускает drill, держит подсказку T и оценивает SM-2", async () => {
    const calls: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: RequestInit) => {
        calls.push(`${init?.method || "GET"} ${url}`);
        if (url.endsWith("/book/hub")) {
          return {
            ok: true,
            json: async () => [
              {
                text_id: 11,
                title: "Solaris",
                segments: 20,
                sentence_id: 5,
                chars: 800,
                words: 120,
                total: 4,
                ready: 3,
                due: 2,
              },
            ],
          };
        }
        if (url.includes("/book/queue")) {
          return {
            ok: true,
            json: async () => [
              {
                id: 101,
                text_id: 11,
                title: "Solaris",
                segment_idx: 0,
                original: "The ocean covers the whole planet.",
                translation: "Океан покрывает всю планету.",
                reps: 0,
              },
            ],
          };
        }
        if (url.endsWith("/book/grade")) {
          return { ok: true, json: async () => ({ ok: true, repeat: false }) };
        }
        return { ok: true, json: async () => ({}) };
      }),
    );

    const root = createRoot(host);
    flushSync(() => root.render(<BookCardsView apiBase="/api/english" speechLang="en-US" />));
    await settle();

    expect(host.textContent).toContain("Solaris");
    expect(host.textContent).toContain("с переводом 3");
    expect(host.textContent).toContain("к повтору 2");

    // Запускаем практику
    const startBtn = Array.from(host.querySelectorAll("button")).find((b) =>
      b.textContent?.includes("▶ Практика"),
    );
    expect(startBtn).toBeDefined();
    flushSync(() => startBtn!.click());
    await settle();

    // Лицо — русский перевод
    expect(host.querySelector(".en-book-face")?.textContent).toBe("Океан покрывает всю планету.");

    // Удержание T показывает оригинал
    flushSync(() => {
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "t", code: "KeyT" }));
    });
    expect(host.querySelector(".en-book-face")?.textContent).toBe("The ocean covers the whole planet.");
    flushSync(() => {
      window.dispatchEvent(new KeyboardEvent("keyup", { key: "t", code: "KeyT" }));
    });
    expect(host.querySelector(".en-book-face")?.textContent).toBe("Океан покрывает всю планету.");

    // Enter показывает ответ, затем "3" отправляет SM-2 оценку
    flushSync(() => {
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter" }));
    });
    expect(host.textContent).toContain("3 · Хорошо");
    flushSync(() => {
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "3" }));
    });
    await settle();

    expect(calls.some((c) => c.includes("POST /api/english/book/grade"))).toBe(true);
    expect(host.textContent).toContain("СЕССИЯ ЗАВЕРШЕНА");
    root.unmount();
  });
});
