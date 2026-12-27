/** Мастер «Заселить ИИ-агента»: открыть его можно из входа, Ориона и окна гида. */
import { create } from "zustand";
import { orionApi, saveAgentKey, type CrewAgent } from "./orionApi";
import { takeReturn } from "./openrouterLogin";

/** Читается при загрузке страницы, до того как разделы перепишут адрес. */
const returned = takeReturn();

type S = {
  open: boolean;
  /** ответ страницы входа OpenRouter, пока мастер его не забрал */
  back: ReturnType<typeof takeReturn>;
  show: () => void;
  close: () => void;
};

export const useAgentWizard = create<S>((set) => ({
  open: returned !== null,
  back: returned,
  show: () => set({ open: true, back: null }),
  close: () => set({ open: false, back: null }),
}));

/** Агент заселён — Орион и карточки перечитывают список. */
export const AGENT_EVENT = "st-agent-boarded";

export type Service = { id: string; name: string; base_url: string; model: string; page?: string };
/** Те же адреса и модели, что в stamina/agent_connect.py PRESETS. FreeLLMAPI и Ollama живут на
 *  компьютере пилота — сервер сайта до них не достаёт, поэтому здесь их нет. */
export const SERVICES: Record<"openrouter" | "gemini" | "groq", Service> = {
  openrouter: { id: "openrouter", name: "OpenRouter", base_url: "https://openrouter.ai/api/v1", model: "openrouter/free" },
  gemini: {
    id: "gemini", name: "Google Gemini", base_url: "https://generativelanguage.googleapis.com/v1beta/openai",
    model: "gemini-3.8-flash", page: "https://aistudio.google.com/apikey",
  },
  groq: {
    id: "groq", name: "Groq", base_url: "https://api.groq.com/openai/v1", model: "openai/gpt-oss-20b",
    page: "https://console.groq.com/keys",
  },
};

/** Проверить ключ и заселить. Не ответил — на борту ничего не остаётся (ошибка — код причины). */
export async function board(pilot: string, s: Service, key: string): Promise<CrewAgent> {
  const same = (await orionApi.agents()).items.find((a) => a.kind === "openai_compat" && a.base_url === s.base_url);
  const agent =
    same ??
    (await orionApi.createAgent({
      name: s.name, kind: "openai_compat", access: "crew", enabled: true, provider: "openai",
      base_url: s.base_url, model: s.model, vision: false, manners: "", note: "", voice: "ship",
    }));
  let reason = "provider_error";
  try {
    const h = await orionApi.health(agent.agent_id, key, true);
    if (h.available) {
      if (same && !same.enabled) await orionApi.updateAgent(same.agent_id, { ...same, enabled: true });
      saveAgentKey(pilot, agent.agent_id, key);
      await orionApi.activateAgent(agent.agent_id);
      window.dispatchEvent(new Event(AGENT_EVENT));
      return agent;
    }
    reason = h.reason || reason;
  } catch (e) {
    reason = (e as Error).message;
  }
  if (!same) await orionApi.deleteAgent(agent.agent_id).catch(() => undefined);
  throw new Error(reason);
}
