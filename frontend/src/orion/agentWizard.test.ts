import { afterEach, describe, expect, it, vi } from "vitest";
import { exchange, loginUrl, RETURN_PATH, takeReturn } from "./openrouterLogin";
import { board, SERVICES } from "./agentWizardStore";
import { WIZARD_ROWS } from "./agentWizardI18n";
import { orionApi, loadAgentKey } from "./orionApi";
import { problemText } from "./AgentWizard";
import GUIDE from "./orionGuide.json";
import { MORE_ENTRY } from "../auth/entryI18nMore";

const at = (search: string, pathname = RETURN_PATH) => ({ pathname, search }) as Location;

afterEach(() => {
  vi.restoreAllMocks();
  sessionStorage.clear();
  localStorage.clear();
});

describe("вход в OpenRouter", () => {
  it("секрет остаётся в браузере, код принимается один раз", async () => {
    const url = new URL(await loginUrl("https://star.example"));
    const q = url.searchParams;
    expect(q.get("callback_url")).toBe("https://star.example" + RETURN_PATH);
    expect(q.get("code_challenge_method")).toBe("S256");
    const { verifier } = JSON.parse(sessionStorage.getItem("st_openrouter_login")!) as { verifier: string };
    expect(url.href).not.toContain(verifier);
    const back = `?code=abc&state=${q.get("state")}`;
    expect(takeReturn(at(back))).toEqual({ code: "abc", verifier });
    expect(takeReturn(at(back))).toBe("denied");
  });
  it("чужую ссылку с кодом не принимает", async () => {
    await loginUrl("https://star.example");
    expect(takeReturn(at("?code=evil&state=other"))).toBe("denied");
    expect(takeReturn(at("?code=evil", "/"))).toBeNull();
  });
  it("меняет код на ключ", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ key: "sk-or-1" }))));
    expect(await exchange({ code: "c", verifier: "v" })).toBe("sk-or-1");
    vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 403 })));
    await expect(exchange({ code: "c", verifier: "v" })).rejects.toThrow("http_403");
  });
});

describe("заселение", () => {
  const agent = { agent_id: "openrouter", kind: "openai_compat", base_url: "x" } as never;
  it("ответил — ключ в браузере, агент активен", async () => {
    vi.spyOn(orionApi, "agents").mockResolvedValue({ active: "orion", items: [] });
    vi.spyOn(orionApi, "createAgent").mockResolvedValue(agent);
    vi.spyOn(orionApi, "health").mockResolvedValue({ available: true, reason: "" });
    const on = vi.spyOn(orionApi, "activateAgent").mockResolvedValue({ active: "openrouter" });
    await board("P", SERVICES.openrouter, "sk");
    expect(on).toHaveBeenCalledWith("openrouter");
    expect(loadAgentKey("P", "openrouter")).toBe("sk");
  });
  it("ключ не принят — на борту ничего не остаётся", async () => {
    vi.spyOn(orionApi, "agents").mockResolvedValue({ active: "orion", items: [] });
    vi.spyOn(orionApi, "createAgent").mockResolvedValue(agent);
    vi.spyOn(orionApi, "health").mockResolvedValue({ available: false, reason: "bad_key" });
    const del = vi.spyOn(orionApi, "deleteAgent").mockResolvedValue({ ok: true });
    await expect(board("P", SERVICES.gemini, "sk")).rejects.toThrow("bad_key");
    expect(del).toHaveBeenCalled();
    expect(loadAgentKey("P", "openrouter")).toBe("");
  });
  it("причины — словами", () => {
    for (const c of ["http_429", "bad_key", "timeout", "http_503", "insecure"]) expect(problemText(c)).not.toContain(c);
  });
});

describe("7 языков", () => {
  it("мастер, инструкция и окно входа", () => {
    for (const [k, row] of Object.entries(WIZARD_ROWS)) expect(row.filter(Boolean).length, k).toBe(7);
    for (const l of ["ru", "uk", "en", "de", "es", "fr", "it"]) expect((GUIDE as Record<string, unknown[]>)[l]?.length, l).toBe(5);
    const keys = Object.keys(MORE_ENTRY.es!);
    for (const l of ["fr", "it"]) expect(Object.keys(MORE_ENTRY[l]!).sort(), l).toEqual([...keys].sort());
  });
});
