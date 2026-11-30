import { defineConfig, devices } from "@playwright/test";
import path from "node:path";
import { fileURLToPath } from "node:url";

/** Порты e2e можно сдвинуть, если 5173/8000 заняты локальным стеком. */
const FRONT_PORT = Number(process.env.E2E_FRONT_PORT || 5173);
const API_PORT = Number(process.env.E2E_API_PORT || 8000);
const FRONT = `http://127.0.0.1:${FRONT_PORT}`;
const API = `http://127.0.0.1:${API_PORT}`;
const root = path.dirname(fileURLToPath(import.meta.url));
const backend = path.resolve(root, "../backend");
const py =
  process.platform === "win32"
    ? path.join(backend, ".venv", "Scripts", "python.exe")
    : path.join(backend, ".venv", "bin", "python");

/** Свой sqlite для e2e. Стираем только его и только в команде webServer — не в import конфига (worker иначе снесёт таблицы после init_db). */
const wipeE2eDb = `"${py}" -c "from pathlib import Path; [p.unlink(missing_ok=True) for p in Path('.').glob('star_typing_web_e2e.db*')]"`;

export default defineConfig({
  testDir: "./e2e",
  timeout: 90_000,
  fullyParallel: false,
  /* SQLite не держит параллельных писателей: 2 worker = UNIQUE translations + гонки honor. */
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  use: {
    baseURL: FRONT,
    trace: "on-first-retry",
    ...devices["Desktop Chrome"],
  },
  webServer: [
    {
      command: `${wipeE2eDb} && "${py}" -m uvicorn app.main:app --host 127.0.0.1 --port ${API_PORT}`,
      cwd: backend,
      url: `${API}/api/health`,
      reuseExistingServer: !process.env.CI,
      timeout: 90_000,
      env: {
        ...process.env,
        TRANSLATE_OFFLINE: "1",
        DATABASE_URL: "sqlite:///./star_typing_web_e2e.db",
        VITE_API_TARGET: API,
      },
    },
    {
      command: `npm run dev -- --host 127.0.0.1 --port ${FRONT_PORT}`,
      url: FRONT,
      env: { ...process.env, VITE_API_TARGET: API },
      reuseExistingServer: !process.env.CI,
      timeout: 90_000,
    },
  ],
});
