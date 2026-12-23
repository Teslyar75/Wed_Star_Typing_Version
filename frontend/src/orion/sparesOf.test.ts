import { describe, expect, it } from "vitest";
import { sparesOf, type CrewAgent } from "./orionApi";
import { SWITCH_DICTS } from "./switchI18n";

const ag = (agent_id: string, over: Partial<CrewAgent> = {}) => ({
  agent_id, name: agent_id, kind: "openai_compat", enabled: true, base_url: "https://x/v1", model: "m", fallback: "", ...over,
}) as CrewAgent;
const ids = (xs: CrewAgent[]) => xs.map((x) => x.agent_id);

describe("автосмена: кто запасной", () => {
  const key = (id: string) => id !== "nokey";
  const crew = [ag("orion", { kind: "opencode" }), ag("one"), ag("nokey"), ag("off", { enabled: false }), ag("gh", { kind: "github_bridge" }), ag("two")];
  it("остальные на борту по порядку; без ключа, выключенные и мост — нет", () => {
    expect(ids(sparesOf(crew, "one", true, key))).toEqual(["orion", "two"]);
  });
  it("назначенный идёт первым, а при выключенной автосмене — единственным", () => {
    const c = crew.map((a) => (a.agent_id === "one" ? { ...a, fallback: "two" } : a));
    expect(ids(sparesOf(c, "one", true, key))).toEqual(["two", "orion"]);
    expect(ids(sparesOf(c, "one", false, key))).toEqual(["two"]);
  });
  it("тексты есть на всех языках", () => {
    const want = Object.keys(SWITCH_DICTS.ru).sort();
    for (const l of ["en", "uk", "de", "es", "fr", "it"]) expect(Object.keys(SWITCH_DICTS[l]).sort()).toEqual(want);
  });
});
