/** Вход в OpenRouter одной кнопкой (OAuth PKCE) — порт stamina/openrouter_login.py.
 *
 * Браузер уходит на openrouter.ai и возвращается на RETURN_PATH с одноразовым кодом; код меняем
 * на ключ прямо из браузера, поэтому сервер Star Typing ключа при входе не видит.
 */
const AUTH_URL = "https://openrouter.ai/auth";
const KEYS_URL = "https://openrouter.ai/api/v1/auth/keys";
export const RETURN_PATH = "/agent-login/openrouter";
const STORE = "st_openrouter_login";

type Saved = { verifier: string; state: string };
export type LoginReturn = { code: string; verifier: string };

const b64url = (bytes: Uint8Array) =>
  btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const random = (n: number) => b64url(crypto.getRandomValues(new Uint8Array(n)));

/** Адрес входа; проверочные данные остаются в этой вкладке. Без HTTPS браузер шифрование не даёт. */
export async function loginUrl(origin = window.location.origin): Promise<string> {
  if (!crypto.subtle) throw new Error("insecure");
  const saved: Saved = { verifier: random(32), state: random(16) };
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(saved.verifier));
  sessionStorage.setItem(STORE, JSON.stringify(saved));
  return `${AUTH_URL}?${new URLSearchParams({
    callback_url: origin + RETURN_PATH,
    code_challenge: b64url(new Uint8Array(digest)),
    code_challenge_method: "S256",
    key_label: "Star Typing",
    state: saved.state,
  })}`;
}

/** Вернулись ли мы со страницы входа. Одноразово: код сразу уходит из адресной строки и истории. */
export function takeReturn(loc: Location = window.location): LoginReturn | "denied" | null {
  if (loc.pathname !== RETURN_PATH) return null;
  const q = new URLSearchParams(loc.search);
  window.history.replaceState(null, "", "/");
  let saved: Saved | null = null;
  try {
    saved = JSON.parse(sessionStorage.getItem(STORE) || "null") as Saved | null;
    sessionStorage.removeItem(STORE);
  } catch {
    /* приватный режим */
  }
  const code = q.get("code");
  // чужая ссылка не должна подключить чужой ключ: принимаем только ответ на свой запрос
  if (!saved || !code || q.get("state") !== saved.state) return "denied";
  return { code, verifier: saved.verifier };
}

export async function exchange(r: LoginReturn): Promise<string> {
  const res = await fetch(KEYS_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ code: r.code, code_verifier: r.verifier, code_challenge_method: "S256" }),
  });
  const key = res.ok ? ((await res.json()) as { key?: string }).key : "";
  if (!key) throw new Error(`http_${res.status}`);
  return key;
}
