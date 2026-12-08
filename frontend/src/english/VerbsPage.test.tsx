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

const CONJ_MOCK = {
  verb: { lemma: "go", ru: "идти", v2: "went", v3: "gone", s: "goes", ing: "going", ipa: "/ɡəʊ/" },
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

describe("VerbsPage — Справочник (F2) и Портал 12 времён (O)", () => {
  let host: HTMLDivElement;

  beforeEach(() => {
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
        if (url.includes("/conjugation")) {
          return { ok: true, json: async () => CONJ_MOCK };
        }
        if (url.includes("/api/english/verbs/go")) {
          return {
            ok: true,
            json: async () => ({
              verb: CONJ_MOCK.verb,
              tenses: [{ key: "tense_0", tense: "Present Simple", tense_ru: "Настоящее", hint: "", en: "I go home.", ru: "Я иду домой." }],
            }),
          };
        }
        if (url.includes("/api/english/verbs?")) {
          return { ok: true, json: async () => ({ total: 1, items: [CONJ_MOCK.verb] }) };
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
});
