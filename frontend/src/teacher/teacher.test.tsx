/** @vitest-environment jsdom */
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest";
import { setLang } from "../i18n";
import { initI18n } from "../i18n/setup";
import TaskBoard from "./TaskBoard";
import { nextItem } from "./TaskRunner";
import TeacherCabinet from "./TeacherCabinet";
import { TEXTS, tt } from "./texts";

vi.mock("../english/MicTransmit", () => ({
  default: ({ onResult }: { onResult: (s: number, h: string) => void }) => (
    <button type="button" onClick={() => onResult(91, "house")}>mic</button>
  ),
}));
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement;
let root: Root;
let calls: { url: string; method: string; body: any }[];
let reply: (url: string, method: string, body: any) => unknown;

beforeAll(async () => {
  globalThis.fetch = (async () => new Response("{}", { status: 404 })) as typeof fetch;
  await initI18n("ru");
  await setLang("ru");
});
beforeEach(() => {
  calls = [];
  globalThis.fetch = (async (url: string, init?: RequestInit) => {
    const method = init?.method ?? "GET";
    const body = init?.body ? JSON.parse(String(init.body)) : undefined;
    calls.push({ url, method, body });
    const data = reply(url, method, body);
    return new Response(JSON.stringify(data ?? {}), { status: data === undefined ? 404 : 200 });
  }) as typeof fetch;
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

const settle = (ms = 0) => act(async () => new Promise((r) => setTimeout(r, ms)));
const show = async (node: React.ReactNode) => {
  await act(async () => root.render(node));
  await settle();
};
const click = async (text: string) => {
  await act(async () => [...host.querySelectorAll("button")].find((b) => b.textContent!.includes(text))!.click());
  await settle();
};
const type = (sel: string, value: string) =>
  act(async () => {
    const el = host.querySelector<HTMLInputElement | HTMLTextAreaElement>(sel)!;
    const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement : HTMLInputElement;
    Object.getOwnPropertyDescriptor(proto.prototype, "value")!.set!.call(el, value);
    el.dispatchEvent(new Event("input", { bubbles: true }));
  });
const submit = async (sel = "form") => {
  await act(async () => host.querySelector(sel)!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })));
  await settle();
};

const item = (key: string, more = {}) => ({ key, type: "word", label: key, good: 0, attempts: 0, misses: 0, checked: 0, done: false, ...more });
const task = (more = {}) => ({
  id: 5, title: "Дом", note: "", goal: 1, lang: "en", deadline: "2026-05-01", role: "assigned", state: "new", late: false,
  done_at: "", received_at: "", review_note: "", teacher: "Ира", group: "7Б", device: false, items: [item("w:1"), item("w:2")],
  done_items: 0, total_items: 2, complete: false, ...more,
});

it("has every text in seven languages", () => {
  for (const [key, row] of Object.entries(TEXTS)) expect(row.filter(Boolean).length, key).toBe(7);
  expect(tt("left", 1, 2)).toBe("Сделано 1 из 2");
});

it("goes round the unfinished items instead of repeating one", () => {
  const list = (s: string) => [...s].map((c) => ({ done: c === "x" }));
  expect(nextItem(list("..."), -1)).toBe(0);
  expect(nextItem(list("..."), 0)).toBe(1);
  expect(nextItem(list(".x."), 2)).toBe(0);
  expect(nextItem(list("x.x"), 1)).toBe(1);
  expect(nextItem(list("xx"), 0)).toBe(-1);
});

it("shows urgent tasks first and the teacher's remark", async () => {
  reply = () => ({ tasks: [task(), task({ id: 6, title: "Долг", state: "overdue" }), task({ id: 7, title: "Мой ученик", role: "created" }),
    task({ id: 8, title: "Сдано", state: "accepted", review_note: "Отлично" })] });
  const count = vi.fn();
  await show(<TaskBoard onCount={count} />);
  expect([...host.querySelectorAll("li strong")].map((x) => x.textContent)).toEqual(["Долг", "Дом", "Сдано"]);
  expect(host.textContent).toContain("Замечание учителя: Отлично");
  expect(count).toHaveBeenCalledWith(2);
});

it("lets the server judge a written answer and marks speech separately", async () => {
  reply = (url, _m, body) =>
    url.endsWith("/tasks") ? { tasks: [task()] }
      : url.includes("/exercise") ? { key: "w:1", lang: "en", kind: "word", label: "house", translation: "дом", sentences: [] }
      : { counted: body.score === 91, score: body.score ?? 40, parts: body.answers ? [{ id: "text", ok: false, answer: "house", why: "" }] : [],
          good: body.score === 91 ? 1 : 0, goal: 1, done: body.score === 91, complete: false };
  await show(<TaskBoard />);
  await click(tt("start"));
  expect(host.querySelector(".tch-prompt")!.textContent).toBe("дом");
  expect(host.textContent).not.toContain("house");                // ответ не виден, пока не попросили
  await type("[name=text]", "hous");
  await submit();
  expect(calls.at(-1)!.body).toEqual({ item_key: "w:1", answers: { text: "hous" } });
  expect(host.textContent).toContain(tt("wrong", "house"));
  await submit();                                                  // «Дальше» — второй пункт
  expect(calls.at(-1)!.url).toContain("key=w%3A2");
  await click("mic");
  expect(calls.at(-1)!.body).toEqual({ item_key: "w:2", score: 91 });
  expect(host.textContent).toContain(tt("left", 1, 2));
});

const GROUPS = { groups: [{ id: 3, name: "7Б", join_code: "ABCD2345", student_count: 1 }] };
const cell = { task_id: 5, title: "Дом", state: "done", late: true, pct: 100, deadline: "", done_at: "", received_at: "", device: true, done_items: 2, total_items: 2, attempts: 3 };
const TABLE = { id: 3, name: "7Б", join_code: "ABCD2345", columns: [{ batch: "b1", title: "Дом", note: "", lang: "en", deadline: "", total_items: 2 }],
  students: [{ id: 9, name: "Ада", cells: { b1: cell }, personal: [] }] };
const DETAIL = { ...task({ state: "done", done_at: "2026-05-01T10:00:00Z", received_at: "2026-05-02T10:00:00Z" }), student: { id: 9, name: "Ада" }, events: [] };
const teacher = (url: string, method: string) =>
  url.endsWith("/groups") ? GROUPS
    : url.includes("/attention") ? { counts: { review: 1 }, signals: [{ kind: "review", student: { id: 9, name: "Ада" }, task: { id: 5, title: "Дом", deadline: "" }, item: "", attempts: 0 }] }
    : url.endsWith("/table") ? TABLE
    : url.includes("/pick") ? { total: 1, items: [{ type: "word", word_id: 1, source_id: "house", label: "house", translation: "дом" }], missing: [] }
    : url.endsWith("/assign") ? { tasks: 1 }
    : url.endsWith("/tasks/5") || method === "POST" ? DETAIL
    : undefined;

it("starts with those who need attention and returns work with a remark", async () => {
  reply = teacher;
  await show(<TeacherCabinet />);
  expect(host.querySelector("[data-signal=review]")!.textContent).toContain("Ада");
  await click("Дом");
  expect(host.textContent).toContain("Получено");                 // сделано раньше, дошло позже
  await click(tt("return"));
  await type("[name=note]", "Проверь второе слово");
  await submit();
  expect(calls.find((c) => c.url.endsWith("/review"))!.body).toEqual({ action: "return", note: "Проверь второе слово", deadline: "" });
});

it("gives a task to the whole group", async () => {
  reply = teacher;
  await show(<TeacherCabinet />);
  await click(tt("groups"));
  await click(tt("open"));
  const text = host.querySelector(".tch-cell")!.textContent!;
  expect(text).toContain(tt("late"));
  expect(text).toContain(tt("device"));
  await click(tt("assign"));
  await settle(300);
  await act(async () => host.querySelector<HTMLInputElement>(".tch-pick input")!.click());
  await type("[name=title]", "Слова");
  await submit();
  expect(calls.find((c) => c.url.endsWith("/groups/3/assign"))!.body).toMatchObject({
    title: "Слова", lang: "en", student_ids: [], items: [{ type: "word", word_id: 1, label: "house", detail: "дом" }] });
  expect(host.textContent).toContain(tt("given", 1));
});

it("gives a quick test and shows its result in percent", async () => {
  const mark = { ...cell, kind: "check", result: 72, device: false, late: false };
  const items = [{ ...DETAIL.items[0], key: "a", label: "house", attempts: 1, done: true, passed: true, last_score: 100, misses: 0 },
    { ...DETAIL.items[0], key: "b", label: "tree", attempts: 1, done: true, passed: false, last_score: 44, misses: 1 }];
  reply = (url, method) =>
    url.endsWith("/table") ? { ...TABLE, columns: [{ ...TABLE.columns[0], kind: "check" }], students: [{ id: 9, name: "Ада", cells: { b1: mark }, personal: [] }] }
      : url.endsWith("/tasks/5") ? { ...DETAIL, kind: "check", result: 72, goal: 1, items, done_items: 2, total_items: 2 }
      : teacher(url, method);
  await show(<TeacherCabinet />);
  await click(tt("groups"));
  await click(tt("open"));
  expect(host.querySelector(".tch-cell")!.textContent).toContain("72%");
  expect(host.querySelector("thead")!.textContent).toContain(tt("kind_check"));
  await click(tt("assign"));
  await settle(300);
  await click(tt("kind_check"));
  expect(host.querySelector("[name=goal]")).toBeNull();           // в срезе повторов нет
  await act(async () => host.querySelector<HTMLInputElement>(".tch-pick input")!.click());
  await type("[name=title]", "Срез");
  await submit();
  expect(calls.find((c) => c.url.endsWith("/groups/3/assign"))!.body).toMatchObject({ kind: "check", title: "Срез" });
  await act(async () => host.querySelector<HTMLButtonElement>(".tch-cell")!.click());
  await settle();
  const text = host.textContent!;
  expect(text).toContain(tt("result", 72));
  expect(text).toContain("44%");
  expect(text).not.toContain(tt("reps", 0, 1));
});

it("takes a test answer without telling whether it is right", async () => {
  reply = (url, _m) =>
    url.endsWith("/tasks") ? { tasks: [task({ kind: "check" })] }
      : url.includes("/exercise") ? { key: "w:1", lang: "en", kind: "word", label: "", translation: "дом", exam: true }
      : { counted: false, score: 40, parts: [{ id: "text", ok: false, answer: "house", why: "" }], good: 0, goal: 1, done: true, complete: false };
  await show(<TaskBoard />);
  expect(host.textContent).toContain(tt("kind_check"));
  await click(tt("start"));
  expect(host.textContent).not.toContain(tt("hint"));
  await type("[name=text]", "hous");
  await submit();
  expect(host.textContent).toContain(tt("answer_taken"));
  expect(host.textContent).not.toContain("house");
});

it("asks before removing a student", async () => {
  reply = teacher;
  await show(<TeacherCabinet />);
  await click(tt("groups"));
  await click(tt("open"));
  await click("✕");
  expect(calls.some((c) => c.method === "DELETE")).toBe(false);
  await click(tt("kick"));
  expect(calls.some((c) => c.method === "DELETE" && c.url.endsWith("/groups/3/members/9"))).toBe(true);
});
