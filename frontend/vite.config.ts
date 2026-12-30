import path from "node:path";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

const root = path.dirname(fileURLToPath(import.meta.url));
const pkg = JSON.parse(readFileSync(path.join(root, "package.json"), "utf-8")) as { version: string };
/** Локальные e2e могут поднять API на другом порту (8000 часто занят мобильным стеком). */
const apiTarget = process.env.VITE_API_TARGET || "http://127.0.0.1:8000";

/**
 * Мобильные модули (языки, радио, проигрыватель, читалка, справочник): /mobile-module и /mobile-module/ -> /mobile-module/index.html
 * (Vite dev/preview иначе отдают для каталога SPA-оболочку Star Typing Web).
 * В проде то же делает Caddy (file_server отдаёт index.html каталога) и FastAPI (StaticFiles html=True).
 */
function mobileModuleIndex() {
  const rewrite = (req: { url?: string }, _res: unknown, next: () => void) => {
    const [path, query] = (req.url ?? "").split("?");
    const module = /^\/(mobile|radio|player|reader|courses)-module\/?$/.exec(path);
    if (module) {
      req.url = `/${module[1]}-module/index.html` + (query ? "?" + query : "");
    }
    next();
  };
  return {
    name: "mobile-module-index",
    configureServer(server: { middlewares: { use: (fn: typeof rewrite) => void } }) {
      server.middlewares.use(rewrite);
    },
    configurePreviewServer(server: { middlewares: { use: (fn: typeof rewrite) => void } }) {
      server.middlewares.use(rewrite);
    },
  };
}

export default defineConfig({
  plugins: [react(), mobileModuleIndex()],
  define: {
    "import.meta.env.VITE_APP_VERSION": JSON.stringify(pkg.version),
  },
  optimizeDeps: {
    exclude: ["vosk-browser"],
  },
  server: {
    port: 5173,
    fs: { allow: [root, path.resolve(root, "..")] },
    proxy: {
      "/api": apiTarget,
    },
  },
  test: {
    environment: "jsdom",
    exclude: ["**/node_modules/**", "**/e2e/**", "**/dist/**"],
  },
});
