// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { createRoot } from "react-dom/client";
import { flushSync } from "react-dom";
import "../i18n/setup";
import VerbsPage from "./VerbsPage";

async function settle() {
  for (let i = 0; i < 6; i += 1) {
    await new Promise((r) => setTimeout(r, 0));
  }
}

const VERB_GO = { lemma: "go", ru: "идти", v2: "went", v3: "gone", s: "goes", ing: "going", ipa: "/ɡəʊ/", cefr: "A1", worked: true };
const VERB_MAKE = { lemma: "make", ru: "делать", v2: "made", v3: "made", s: "makes", ing: "making", ipa: "/meɪk/", cefr: "A1", worked: false };

const CONJ_MOCK = {
  verb: VERB_GO,
  forms: { v1: "go", v2: "went", v3: "gone", s: "goes", ing: "going" },
  irregular: ["went", "gone"],
  tenses: Array.from({ length: 12 }, (_, i) => ({
    key: `tense_${i}`,
    en: `Tense ${i + 1}`,
    ru: `Время ${i + 1}`,
  })),
  persons: [
    { key: "I", pronoun: "I", label: "I" },
    { key: "you", pronoun: "you", label: "you" },
    { key: "he", pronoun: "he", label: "he / she / it" },
    { key: "we", pronoun: "we", label: "we" },
    { key: "they", pronoun: "they", label: "they" },
  ],
  tables: {
    question: Object.fromEntries(Array.from({ length: 12 }, (_, i) => [`tense_${i}`, { I: "Do I go?", you: "Do you go?", he: "Does he go?", we: "Do we go?", they: "Do they go?" }])),
    affirmative: Object.fromEntries(Array.from({ length: 12 }, (_, i) => [`tense_${i}`, { I: "I go", you: "you go", he: "he went", we: "we go", they: "they go" }])),
    negative: Object.fromEntries(Array.from({ length: 12 }, (_, i) => [`tense_${i}`, { I: "I do not go", you: "you do not go", he: "he does not go", we: "we do not go", they: "they do not go" }])),
  },
};

function makePointerEvent(type: string, clientX: number, clientY = 100): Event {
  const ev = new MouseEvent(type, { bubbles: true, cancelable: true, clientX, clientY });
  Object.defineProperty(ev, "pointerId", { value: 1 });
  return ev;
}

describe("VerbsPage — Справочник (F2), Портал (O) и свайп-сортировка", () => {
  let host: HTMLDivElement;

  beforeEach(() => {
    localStorage.clear();
    host = document.createElement("div");
    document.body.appendChild(host);
  });

  afterEach(() => {
    host.remove();
    vi.restoreAllMocks();
  });

  it("открывает Справочник по F2 и Портал 12 времён по O", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        if (url.includes("/api/english/verbs/scores")) {
          return { ok: true, json: async () => ({ scores: { "go:tense_0": 92 } }) };
        }
        if (url.includes("/api/english/verbs/marks")) {
          return { ok: true, json: async () => ({ marks: {} }) };
        }
        if (url.includes("/conjugation")) {
          return { ok: true, json: async () => CONJ_MOCK };
        }
        if (url.includes("/api/english/verbs/go")) {
          return {
            ok: true,
            json: async () => ({
              verb: VERB_GO,
              tenses: [{ key: "tense_0", tense: "Present Simple", tense_ru: "Настоящее", hint: "", en: "I go home.", ru: "Я иду домой." }],
            }),
          };
        }
        if (url.includes("/api/english/verbs?")) {
          return { ok: true, json: async () => ({ total: 1, items: [VERB_GO], marks: {} }) };
        }
        return { ok: true, json: async () => ({}) };
      }),
    );

    const root = createRoot(host);
    flushSync(() => root.render(<VerbsPage />));
    await settle();

    expect(host.textContent).toContain("92%");

    // F2 открывает Справочник
    flushSync(() => {
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "F2" }));
    });
    await settle();
    expect(host.querySelector('[data-testid="verb-reference"]')).not.toBeNull();
    expect(host.querySelectorAll(".en-verb-ref-row").length).toBe(5);

    // Esc закрывает Справочник
    flushSync(() => {
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
    });
    await settle();
    expect(host.querySelector('[data-testid="verb-reference"]')).toBeNull();

    // O открывает Портал 12 времён
    flushSync(() => {
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "o", code: "KeyO" }));
    });
    await settle();
    expect(host.querySelector('[data-testid="verb-portal"]')).not.toBeNull();
    expect(host.querySelectorAll(".en-verb-portal-tile").length).toBe(12);
    expect(host.querySelectorAll(".en-verb-irr").length).toBeGreaterThan(0);

    root.unmount();
  });

  it("свайп вправо = Знаю (+переход), влево = Не знаю (+переход), короткий свайп не срабатывает, сохраняет 12-tenses worked/scores", async () => {
    const marksState: Record<string, "known" | "unknown"> = {};
    const markCalls: Array<{ lemma: string; mark: string }> = [];

    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: RequestInit) => {
        if (url.includes("/api/english/verbs/scores")) {
          return { ok: true, json: async () => ({ scores: { "go:tense_0": 92 } }) };
        }
        if (url.includes("/api/english/verbs/marks")) {
          return { ok: true, json: async () => ({ marks: { ...marksState } }) };
        }
        if (url.includes("/api/english/verbs/mark") && init?.method === "POST") {
          const body = JSON.parse(String(init.body || "{}")) as { lemma: string; mark: "" | "known" | "unknown" };
          markCalls.push(body);
          if (body.mark) marksState[body.lemma.toLowerCase()] = body.mark;
          else delete marksState[body.lemma.toLowerCase()];
          return { ok: true, json: async () => ({ lemma: body.lemma, mark: body.mark, marks: { ...marksState } }) };
        }
        if (url.includes("/api/english/verbs/go")) {
          return {
            ok: true,
            json: async () => ({
              verb: VERB_GO,
              tenses: [{ key: "tense_0", tense: "Present Simple", tense_ru: "Настоящее", hint: "", en: "I go home.", ru: "Я иду домой." }],
            }),
          };
        }
        if (url.includes("/api/english/verbs/make")) {
          return {
            ok: true,
            json: async () => ({
              verb: VERB_MAKE,
              tenses: [{ key: "tense_0", tense: "Present Simple", tense_ru: "Настоящее", hint: "", en: "I make tea.", ru: "Я делаю чай." }],
            }),
          };
        }
        if (url.includes("/api/english/verbs?")) {
          return { ok: true, json: async () => ({ total: 2, items: [VERB_GO, VERB_MAKE], marks: { ...marksState } }) };
        }
        return { ok: true, json: async () => ({}) };
      }),
    );

    const root = createRoot(host);
    flushSync(() => root.render(<VerbsPage />));
    await settle();

    // Preserves worked class (.ok) on go item and 92% tense score
    const goItem = Array.from(host.querySelectorAll(".en-verbs-item")).find((el) => el.textContent?.includes("go"));
    expect(goItem?.classList.contains("ok")).toBe(true);
    expect(host.textContent).toContain("92%");

    // Short drag (dx = 30 < 72) must NOT trigger mark or advance
    const card0 = host.querySelector('[data-testid="verb-swipe-card"]') as HTMLElement;
    flushSync(() => {
      card0.dispatchEvent(makePointerEvent("pointerdown", 100));
      card0.dispatchEvent(makePointerEvent("pointermove", 130));
      card0.dispatchEvent(makePointerEvent("pointerup", 130));
    });
    await settle();
    expect(markCalls.length).toBe(0);
    expect(host.querySelector("h3")?.textContent).toContain("go");

    // Swipe right (dx = +95 > 72) -> known & advance to make
    flushSync(() => {
      card0.dispatchEvent(makePointerEvent("pointerdown", 100));
      card0.dispatchEvent(makePointerEvent("pointermove", 195));
      card0.dispatchEvent(makePointerEvent("pointerup", 195));
    });
    await settle();
    expect(markCalls).toEqual([{ lemma: "go", mark: "known" }]);
    expect(host.querySelector("h3")?.textContent).toContain("make");
    expect(goItem?.classList.contains("is-known")).toBe(true);
    expect(goItem?.classList.contains("ok")).toBe(true);

    // Swipe left (dx = -95 < -72) -> unknown on make & wrap back to go
    const card1 = host.querySelector('[data-testid="verb-swipe-card"]') as HTMLElement;
    flushSync(() => {
      card1.dispatchEvent(makePointerEvent("pointerdown", 200));
      card1.dispatchEvent(makePointerEvent("pointermove", 105));
      card1.dispatchEvent(makePointerEvent("pointerup", 105));
    });
    await settle();
    expect(markCalls[1]).toEqual({ lemma: "make", mark: "unknown" });
    expect(host.querySelector("h3")?.textContent).toContain("go");
    // 12-tenses score still preserved on go
    expect(host.textContent).toContain("92%");

    root.unmount();
  });
});
