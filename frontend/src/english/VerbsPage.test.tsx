// @vitest-environment jsdom
import { describe, it, expect, vi, beforeAll, beforeEach, afterEach } from "vitest";
import { createRoot } from "react-dom/client";
import { flushSync } from "react-dom";
import { initI18n } from "../i18n/setup";
import VerbsPage from "./VerbsPage";

async function settle() {
  for (let i = 0; i < 6; i += 1) {
    await new Promise((r) => setTimeout(r, 0));
  }
}

const VERB_GO = { lemma: "go", ru: "идти", v2: "went", v3: "gone", s: "goes", ing: "going", ipa: "/ɡəʊ/" };
const TENSES = Array.from({ length: 12 }, (_, i) => ({
  key: `tense_${i}`, tense: `Tense ${i + 1}`, tense_ru: "", hint: "", en: `I go ${i}`, ru: "", example: { en: "", ru: "" },
  forms: { affirmative: [`I go ${i}`], negative: [], question: [] },
}));

type Row = { lemma: string; mark: string; back: number; steps: string[] };

/** Мини-сервер: раздел, порядок возврата и статусы времён, как в backend/app/verb_deck.py. */
function server(n: number) {
  const rows: Row[] = Array.from({ length: n }, (_, i) => ({
    lemma: i ? `verb${i}` : "go", mark: "", back: 0, steps: Array(12).fill("not_started"),
  }));
  const calls: { url: string; body: Record<string, unknown> }[] = [];
  let clock = 0;
  const item = (r: Row) => ({
    lemma: r.lemma, ru: "", ipa: "", level: "A1", v2: "", v3: "", irregular: !!(rows.indexOf(r) % 2), rank: 1, mark: r.mark,
    info: { status: r.steps.some((x) => x !== "not_started") ? "in_progress" : "not_started", pct: 0 },
    steps: r.steps.map((status) => ({ status, pct: 0 })),
  });
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    const ok = (data: unknown) => ({ ok: true, json: async () => data });
    const body = init?.body ? JSON.parse(String(init.body)) : {};
    if (init?.method === "POST") calls.push({ url, body });
    const row = rows.find((r) => r.lemma === body.lemma);
    if (url.endsWith("/verbs/mark") && row) {
      row.back = body.mark ? 0 : ++clock;
      row.mark = body.mark;
      return ok({});
    }
    if (url.endsWith("/verbs/progress") && row) {
      row.steps[body.step] = body.mark === "known" ? "mastered" : body.mark === "review" ? "needs_review" : "not_started";
      return ok({ item: item(row) });
    }
    if (url.includes("/verbs/scores")) return ok({ scores: { "go:tense_0": 92 } });
    if (url.includes("/conjugation")) return ok(CONJ_MOCK);
    if (url.includes("/verbs?")) {
      const p = new URL(url, "http://x").searchParams;
      const place = (r: Row) => r.mark || "main";
      const list = rows.filter((r) => place(r) === p.get("view") && r.lemma.includes(p.get("q") || "")).sort((a, b) => a.back - b.back);
      const at = Number(p.get("offset"));
      return ok({
        items: list.slice(at, at + Number(p.get("limit"))).map(item), total: list.length,
        counts: { main: 0, known: 0, unknown: 0, ...Object.fromEntries(["main", "known", "unknown"].map((v) => [v, rows.filter((r) => place(r) === v).length])) },
        kinds: { irregular: 1, regular: 1 }, info: { done: 0, total: n, pct: 0 },
      });
    }
    const one = rows.find((r) => url.endsWith(`/verbs/${r.lemma}`));
    return ok(one ? { verb: { ...VERB_GO, lemma: one.lemma }, tenses: TENSES, item: item(one) } : {});
  }));
  return calls;
}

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

describe("VerbsPage", () => {
  let host: HTMLDivElement;
  let root: ReturnType<typeof createRoot>;
  const $ = (sel: string) => host.querySelector(sel) as HTMLElement;
  const names = () => [...host.querySelectorAll("[data-verb]")].map((x) => x.getAttribute("data-verb"));
  const act = async (fn: () => void) => {
    flushSync(fn);
    await settle();
  };
  const click = (sel: string) => act(() => $(sel).click());
  const key = (init: KeyboardEventInit) => act(() => void window.dispatchEvent(new KeyboardEvent("keydown", { cancelable: true, ...init })));
  const swipe = (dx: number) =>
    act(() => {
      const card = $('[data-testid="verb-swipe-card"]');
      for (const [type, x] of [["pointerdown", 200], ["pointermove", 200 + dx], ["pointerup", 200 + dx]] as const) {
        card.dispatchEvent(makePointerEvent(type, x));
      }
    });
  const start = async (n: number) => {
    const calls = server(n);
    root = createRoot(host);
    await act(() => root.render(<VerbsPage />));
    await settle();
    return calls;
  };

  beforeAll(async () => {
    vi.stubGlobal("fetch", async () => ({ ok: false, json: async () => ({}) }));
    await initI18n("ru");
  });
  beforeEach(() => {
    host = document.createElement("div");
    document.body.appendChild(host);
  });
  afterEach(() => {
    root.unmount();
    host.remove();
    vi.unstubAllGlobals();
  });

  it("открывает Справочник по F2 и Портал 12 времён по O", async () => {
    await start(1);
    expect(host.textContent).toContain("92%");
    await key({ key: "F2" });
    expect($('[data-testid="verb-reference"]')).not.toBeNull();
    expect(host.querySelectorAll(".en-verb-ref-row").length).toBe(5);
    await key({ key: "Escape" });
    expect($('[data-testid="verb-reference"]')).toBeNull();
    await key({ key: "o", code: "KeyO" });
    expect($('[data-testid="verb-portal"]')).not.toBeNull();
    expect(host.querySelectorAll(".en-verb-portal-tile").length).toBe(12);
  });

  it("возвращённый глагол стоит в конце списка и снова уходит в «Знаю»", async () => {
    await start(70);
    expect(names().length).toBe(30);
    await click('[data-verb="go"] [data-mark="known"]');
    expect(names()).not.toContain("go");
    expect($("h3").textContent).toBe("verb1"); // открытый глагол ушёл — открыт соседний
    await click('[data-view="known"]');
    expect(names()).toEqual(["go"]);
    await click('[data-verb="go"] [data-mark=""]');
    expect(names()).toEqual([]);
    await click('[data-view="main"]');
    await click("[data-to-end]");
    expect(names().at(-1)).toBe("go");
    expect(names().length).toBe(30);
    await click("[data-above]");
    expect(names().length).toBe(60);
    expect(names().at(-1)).toBe("go");
    await click('[data-verb="go"] [data-mark="known"]');
    expect(names()).not.toContain("go");
    expect($('[data-view="known"] strong').textContent).toBe("1");
  });

  it("свайп сортирует с порогом, а в боковом разделе возвращает в основной", async () => {
    const calls = await start(5);
    const marks = () => calls.filter((c) => c.url.endsWith("/mark")).map((c) => c.body);
    await swipe(30);
    expect(marks()).toEqual([]);
    await swipe(95);
    await swipe(-95);
    expect(marks()).toEqual([{ lemma: "go", mark: "known" }, { lemma: "verb1", mark: "unknown" }]);
    expect($("h3").textContent).toBe("verb2");
    await click('[data-view="known"]');
    expect($("h3").textContent).toBe("go");
    await swipe(-95);
    expect(marks().at(-1)).toEqual({ lemma: "go", mark: "" });
  });

  it("«Фокус» снимается кнопкой или двойным Esc, ☰ прячет список", async () => {
    await start(3);
    const focused = () => $('[data-testid="verbs-page"]').classList.contains("is-focus");
    await click("[data-verbs-focus]");
    expect(focused()).toBe(true);
    await key({ key: "Escape" });
    expect(focused()).toBe(true); // одного Esc мало
    await key({ key: "Escape" });
    expect(focused()).toBe(false);
    await click("[data-verbs-focus]");
    await click("[data-verbs-focus]");
    expect(focused()).toBe(false);
    await click("[data-verbs-burger]");
    expect($(".en-verbs-list")).toBeNull();
    await click("[data-verbs-burger]");
    expect(names().length).toBe(3);
  });

  it("отмечает отдельное время и снимает отметку", async () => {
    const calls = await start(2);
    await click('[data-tense-mark="known"]');
    expect(calls.at(-1)?.body).toEqual({ lemma: "go", step: 0, mark: "known" });
    expect(host.querySelectorAll(".en-verbs-tense")[0].classList.contains("vs-mastered")).toBe(true);
    await click('[data-tense-mark="known"]');
    expect(calls.at(-1)?.body).toEqual({ lemma: "go", step: 0, mark: "" });
  });
});
