/** @vitest-environment jsdom */
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest";
import { setLang } from "../i18n";
import { initI18n } from "../i18n/setup";
import AccountForm from "./AccountForm";
import AccountPanel from "./AccountPanel";
import type { Info } from "./api";
import { TEXTS } from "./texts";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const INFO: Info = { public: false, mail: false, password_min: 8, pilot: "", account: "", google: "", google_as: "", has_password: true };
const ME = { id: 1, callsign: "Ada", skin: "spaceship", xp: 0, is_guest: false, is_teacher: false };
let host: HTMLDivElement;
let root: Root;
let calls: { url: string; method: string; body: any }[];
let reply: (url: string, method: string, body: any) => [number, unknown] | undefined;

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
    const [status, data] = reply(url, method, body) ?? (url === "/api/pilots/me" ? [200, ME] : [404, {}]);
    return new Response(JSON.stringify(data), { status });
  }) as typeof fetch;
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.useRealTimers();
});

const show = (node: React.ReactNode) => act(async () => root.render(node));
const settle = () => act(async () => new Promise((r) => setTimeout(r, 0)));
const type = (sel: string, value: string) =>
  act(async () => {
    const el = host.querySelector<HTMLInputElement>(sel)!;
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(el, value);
    el.dispatchEvent(new Event("input", { bubbles: true }));
  });
const submit = async (sel = "form") => {
  await act(async () => host.querySelector(sel)!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })));
  await settle();
};
const click = async (text: string) => {
  await act(async () => [...host.querySelectorAll("button")].find((b) => b.textContent!.includes(text))!.click());
  await settle();
};
const code = (c: string, status = 400): [number, unknown] => [status, { detail: { code: c } }];

it("has every text in seven languages", () => {
  const keys = Object.keys(TEXTS.ru!).sort();
  expect(Object.keys(TEXTS)).toHaveLength(7);
  for (const d of Object.values(TEXTS)) expect(Object.keys(d).sort()).toEqual(keys);
});

it("a pilot without an account signs in here with the callsign and the short access code", async () => {
  const done = vi.fn();
  reply = (url) => (url.endsWith("/auth/login") ? code("bad_credentials", 401) : url === "/api/pilots/login" ? [200, ME] : undefined);
  await show(<AccountForm info={INFO} onDone={done} />);
  await type("[autocomplete=username]", "Ada Lovelace");
  await type("[name=password]", "7777");
  await submit();
  expect(calls.find((c) => c.url === "/api/pilots/login")!.body).toEqual({ callsign: "Ada Lovelace", pin: "7777" });
  expect(done).toHaveBeenCalledWith(ME);
});

it("a wrong password is one clear message", async () => {
  reply = (url) => (url.includes("login") ? code("bad_credentials", 401) : undefined);
  await show(<AccountForm info={INFO} onDone={vi.fn()} />);
  await type("[autocomplete=username]", "Ada");
  await submit();
  expect(host.querySelector("[role=alert]")!.textContent).toBe(TEXTS.ru!.e_bad_credentials);
});

it("signing up asks for the access code of a taken callsign, and for the age on the internet", async () => {
  const done = vi.fn();
  reply = (url, _m, body) =>
    url.endsWith("/register") ? (body.pin ? [200, {}] : body.consent ? code("pin_needed", 409) : code("consent_required")) : undefined;
  await show(<AccountForm info={{ ...INFO, public: true }} mode="reg" onDone={done} />);
  await type("[autocomplete=username]", "Ada");
  await type("[name=password]", "lodka12345");
  await submit();
  expect(host.textContent).toContain(TEXTS.ru!.e_consent_required);
  await act(async () => host.querySelector<HTMLInputElement>("[value=self]")!.click());
  await submit();
  await type("[name=pin]", "7777");
  await submit();
  expect(calls.filter((c) => c.url.endsWith("/register")).at(-1)!.body).toMatchObject({ pin: "7777", consent: "self" });
  expect(done).toHaveBeenCalled();
});

it("explains what to do when the server sends no mail", async () => {
  reply = () => undefined;
  await show(<AccountForm info={INFO} onDone={vi.fn()} />);
  await click(TEXTS.ru!.forgot!);
  expect(host.textContent).toContain(TEXTS.ru!.forgot_off);
  expect(host.querySelector("[type=submit]")).toBeNull();
});

const account = (extra: typeof reply = () => undefined): typeof reply => (url, m, b) =>
  extra(url, m, b) ??
  (url.endsWith("/info") ? [200, { ...INFO, mail: true, pilot: "Ada", account: "ada" }]
    : url.endsWith("/sessions") ? [200, { sessions: [
        { sid: "a", client: "web", device: "", current: true, last_seen_at: null },
        { sid: "b", client: "desktop", device: "Windows 11", current: false, last_seen_at: null }] }]
    : url.endsWith("/summary") ? [200, { account: { email: "", email_verified: false } }]
    : url.endsWith("/teacher/mine") ? [200, { groups: [] }]
    : url.endsWith("/v1/github") ? [200, { enabled: true, login: "", developer: false, repo: "o/r" }]
    : undefined);

it("asks to sign in when nobody is signed in", async () => {
  reply = account((url) => (url === "/api/pilots/me" ? [200, null] : undefined));
  await show(<AccountPanel />);
  await settle();
  expect(host.textContent).toBe(TEXTS.ru!.need_login);
});

it("gives a code for another device and signs a device out", async () => {
  reply = account((url) => (url.endsWith("/link-code") ? [200, { code: "ABCD2345", expires_minutes: 30 }] : url.endsWith("/revoke") ? [200, {}] : undefined));
  await show(<AccountPanel />);
  await settle();
  await click(TEXTS.ru!.other_device!);
  expect(host.querySelector(".acc-code")!.textContent).toBe("ABCD2345");
  await click(TEXTS.ru!.revoke!);
  expect(calls.some((c) => c.url.endsWith("/sessions/b/revoke"))).toBe(true);
});

it("joins a group only after saying what the teacher will see", async () => {
  reply = account((url, _m, body) => (url.endsWith("/join") ? [200, { id: 1, name: "7-Б", teacher: "Ира", joined: !!body.agree }] : undefined));
  await show(<AccountPanel />);
  await settle();
  await type("[name=group-code]", "KOD23456");
  await submit("[data-acc=groups] form");
  expect(host.textContent).toContain("Группа «7-Б», учитель Ира");
  expect(calls.some((c) => c.body?.agree)).toBe(false);
  await click(TEXTS.ru!.join!);
  expect(calls.find((c) => c.body?.agree)!.body).toEqual({ code: "KOD23456", agree: true });
});

it("shows the GitHub code and waits for the confirmation", async () => {
  vi.useFakeTimers();
  const flush = () => act(async () => void (await vi.advanceTimersByTimeAsync(0)));
  let asked = 0;
  reply = account((url) =>
    url.endsWith("/github/start") ? [200, { code: "ABCD-1234", url: "https://github.com/login/device", interval: 5 }]
      : url.endsWith("/github/finish") ? [200, asked++ ? { enabled: true, login: "mate", developer: true, repo: "o/r" } : { wait: 5 }]
      : undefined);
  await show(<AccountPanel />);
  await flush();
  await act(async () => [...host.querySelectorAll("button")].find((b) => b.textContent === TEXTS.ru!.dev_login)!.click());
  await flush();
  expect(host.textContent).toContain("ABCD-1234");
  await act(async () => void (await vi.advanceTimersByTimeAsync(5000)));
  expect(host.textContent).toContain("ABCD-1234");
  await act(async () => void (await vi.advanceTimersByTimeAsync(5000)));
  expect(host.textContent).toContain(TEXTS.ru!.dev_yes);
  expect(host.textContent).not.toContain("ABCD-1234");
});

/** Подменный скрипт Google: кнопка — обычная, пропуск — строка. */
const fakeGoogle = () => {
  let cb: (r: { credential?: string }) => void;
  let seen = "";
  (window as any).google = { accounts: { id: {
    initialize: (o: any) => { cb = o.callback; seen = o.nonce; },
    renderButton: (el: HTMLElement) => el.append(Object.assign(document.createElement("button"), { type: "button", textContent: "G", onclick: () => cb({ credential: "token-" + seen }) })),
  } } };
};
const G = { ...INFO, google: "1.apps.googleusercontent.com" };

it("Google: a new person picks a nickname, and only then the account appears", async () => {
  fakeGoogle();
  const done = vi.fn();
  reply = (url, _m, body) =>
    url.endsWith("/google/nonce") ? [200, { nonce: "n1" }]
    : url.endsWith("/auth/google") ? (body.nickname ? [200, {}] : [200, { new: true, nickname: "Mila", email: "m@example.com" }]) : undefined;
  await show(<AccountForm info={G} onDone={done} />);
  await settle();
  await click("G");
  expect(host.textContent).toContain("m@example.com");
  expect(host.querySelector("[name=password]")).toBeNull();
  expect(done).not.toHaveBeenCalled();
  await submit();
  expect(calls.filter((c) => c.url.endsWith("/auth/google")).at(-1)!.body).toMatchObject({ credential: "token-n1", nickname: "Mila", keep_current: false });
  expect(done).toHaveBeenCalledWith(ME);
});

it("Google: no Client ID — no button and no request to Google", async () => {
  await show(<AccountForm info={INFO} onDone={vi.fn()} />);
  await settle();
  expect(host.querySelector(".acc-google")).toBeNull();
  expect(calls.some((c) => c.url.includes("google"))).toBe(false);
});

it("Google: an account without a password sets one after confirming with Google", async () => {
  fakeGoogle();
  reply = (url) =>
    url.endsWith("/auth/info") ? [200, { ...G, pilot: "Ada", account: "Ada", google_as: "a@example.com", has_password: false }]
    : url.endsWith("/sessions") ? [200, { sessions: [] }]
    : url.endsWith("/me/summary") ? [200, { account: { email: "", email_verified: false } }]
    : url.endsWith("/google/nonce") ? [200, { nonce: "n2" }]
    : url.endsWith("/auth/password") ? [200, {}] : undefined;
  await show(<AccountPanel />);
  await settle();
  expect(host.querySelector("[data-acc=google]")!.textContent).toContain(TEXTS.ru!.e_need_password);
  await click(TEXTS.ru!.set_pass!);
  expect(host.querySelector("[name=old]")).toBeNull();
  await type("[name=new]", "lodka12345");
  await settle();
  await click("G");
  expect(calls.find((c) => c.url.endsWith("/auth/password"))!.body).toEqual({ old: "", new: "lodka12345", google: "token-n2" });
});
