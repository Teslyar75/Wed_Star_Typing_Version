import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { t } from "../i18n";
import { initI18n } from "../i18n/setup";
import { CommHttpError, commApi, commErr, exportCommBlob, mergeMessages, wantsTranslation, type CommMsg } from "./commApi";
import de from "../../public/locales/de.json";
import en from "../../public/locales/en.json";
import es from "../../public/locales/es.json";
import fr from "../../public/locales/fr.json";
import it_ from "../../public/locales/it.json";
import uk from "../../public/locales/uk.json";

beforeAll(async () => {
  vi.stubGlobal("fetch", async () => new Response("{}", { status: 404 }));
  await initI18n("ru");
});
afterEach(() => void vi.unstubAllGlobals());

export const msg = (id: number, more: Partial<CommMsg> = {}): CommMsg => ({
  id, room: 1, author: 2, callsign: "Beta", accent: "amber", mine: false, ts: id, text: `m${id}`, files: [], images: [],
  edited: false, deleted: false, hidden: false, reply: null, reactions: [], lang: "", tr: null, ...more,
});

describe("commApi", () => {
  it("автора в запрос не кладёт", async () => {
    const fetch = vi.fn(async (url: string, init: RequestInit) => new Response(JSON.stringify(url && init ? msg(1) : null)));
    vi.stubGlobal("fetch", fetch);
    await commApi.send(7, { text: "hi", client_id: "k" });
    expect(fetch.mock.calls[0][0]).toBe("/api/comm/rooms/7/messages");
    expect(JSON.parse(String(fetch.mock.calls[0][1].body))).toEqual({ text: "hi", client_id: "k" });
  });

  it("ошибку сервера говорит словами", async () => {
    vi.stubGlobal("fetch", async () => new Response(JSON.stringify({ detail: { code: "text_long", limit: 2000 } }), { status: 413 }));
    const e = await commApi.send(1, { text: "x" }).catch((x) => x);
    expect(e).toBeInstanceOf(CommHttpError);
    expect(commErr(e)).toBe("Сообщение длиннее 2000 знаков.");
    expect(commErr(new TypeError("fetch"))).toContain("Нет связи");
  });
});

describe("лента", () => {
  it("вливает новое, правки и удаления по порядку", () => {
    const out = mergeMessages([msg(1), msg(2), msg(3)], [msg(5), msg(2, { text: "new" })], [1]);
    expect(out.map((m) => m.id)).toEqual([2, 3, 5]);
    expect(out[0].text).toBe("new");
  });
  it("в середине истории новое не прыгает в конец, а старое — в начало", () => {
    const page = [msg(10), msg(11)];
    expect(mergeMessages(page, [msg(99), msg(3)], [], false)).toEqual(page);
    expect(mergeMessages(page, [msg(3)])).toEqual(page);
  });
  it("переводит только чужое, с буквами и на другом языке", () => {
    expect(wantsTranslation(msg(1, { text: "Hallo" }), "ru")).toBe(true);
    for (const no of [{ mine: true }, { text: "👍 12" }, { lang: "ru" }, { deleted: true }, { tr: { state: "same", text: "" } }] as Partial<CommMsg>[])
      expect(wantsTranslation(msg(1, no), "ru")).toBe(false);
  });
  it("в выгрузке HTML чужая разметка — текст", async () => {
    const { blob, name } = exportCommBlob([msg(1, { callsign: "<img src=x>", text: "<script>1</script>" }), msg(2, { deleted: true, text: "нет" })], "html");
    const text = await new Promise<string>((res) => {
      const r = new FileReader();
      r.onload = () => res(String(r.result));
      r.readAsText(blob);
    });
    expect(name).toMatch(/\.html$/);
    expect(text).not.toMatch(/<script>|<img|нет/);
  });
});

it("каждая фраза «Эфира» переведена на все языки и находится", async () => {
  const src = Object.values(import.meta.glob(["./*.ts", "./*.tsx", "!./*.test.*"], { eager: true, query: "?raw", import: "default" }) as Record<string, string>).join("\n");
  const keys = [...new Set([...src.matchAll(/"([^"\n]*[А-Яа-яЁё][^"\n]*)"/g)].map((m) => m[1]))];
  expect(keys.length).toBeGreaterThan(60);
  for (const [lang, d] of Object.entries({ uk, en, de, es, fr, it: it_ } as Record<string, Record<string, string>>))
    expect(keys.filter((k) => !d[k] || d[k].includes("{0}") !== k.includes("{0}")), lang).toEqual([]);
  vi.stubGlobal("fetch", async () => new Response(JSON.stringify(en)));
  await initI18n("en");
  const d = en as Record<string, string>;
  expect(keys.filter((k) => t(k) !== d[k])).toEqual([]); // двоеточие и точка в фразе — не разделители
});
