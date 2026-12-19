import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import TerminalTrainer from "./TerminalTrainer";
import { tt } from "./terminalI18n";

let host: HTMLDivElement | null = null;
let root: Root | null = null;
const origFetch = globalThis.fetch;

afterEach(() => {
  act(() => {
    root?.unmount();
  });
  host?.remove();
  root = null;
  host = null;
  globalThis.fetch = origFetch;
});

describe("TerminalTrainer (Linux / Docker / PowerShell)", () => {
  it.each(["linux", "docker", "powershell"] as const)(
    "%s supports pause, restart without clearing progress, and return to lobby",
    async (kind) => {
      const onLobby = vi.fn();
      const calls: { url: string; init?: RequestInit }[] = [];
      const state = {
        kind,
        title: kind,
        cwd: "/home/orion",
        prompt: "$",
        missions: [
          {
            id: "mission_1",
            title: "First mission",
            subtitle: "",
            desc: "",
            hint: "",
            expected: ["pwd"],
            xp: 10,
            done: false,
          },
        ],
        completed_ids: [],
        score: 0,
        completions: ["pwd"],
      };
      globalThis.fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        calls.push({ url, init });
        if (url.endsWith("/state") || url.endsWith("/reset")) {
          return new Response(JSON.stringify(state), { status: 200 });
        }
        if (url.endsWith("/exec")) {
          return new Response(
            JSON.stringify({
              output: "/home/orion",
              exit_code: 0,
              cwd: "/home/orion",
              prompt: "$",
              solved: false,
              solved_mission_id: null,
              xp_gained: 0,
              completed_ids: [],
              score: 0,
            }),
            { status: 200 },
          );
        }
        return new Response("{}", { status: 404 });
      }) as typeof fetch;

      host = document.createElement("div");
      document.body.appendChild(host);
      root = createRoot(host);
      await act(async () => {
        root!.render(<TerminalTrainer kind={kind} onLobby={onLobby} />);
      });

      const pause = host.querySelector<HTMLButtonElement>('[data-testid="terminal-pause"]')!;
      const input = host.querySelector<HTMLInputElement>(".term-input")!;
      expect(host.querySelector('[data-testid="terminal-help"]')).not.toBeNull();
      expect(host.querySelector('[data-testid="terminal-zen"]')).not.toBeNull();
      expect(host.querySelector(".term-page-title")?.textContent).toBe("First mission");
      expect(host.querySelector(".term-welcome-title")?.textContent).toContain("First mission");
      expect(host.querySelector(".term-status")).not.toBeNull();
      expect(host.querySelector('[data-testid="terminal-sandbox"]')).not.toBeNull();
      await act(async () => {
        input.value = "pwd";
        input.dispatchEvent(new Event("input", { bubbles: true }));
      });
      await act(async () => pause.click());
      expect(pause.getAttribute("aria-pressed")).toBe("true");
      expect(input.disabled).toBe(true);

      await act(async () => {
        host!.querySelector<HTMLFormElement>(".term-input-row")!.dispatchEvent(
          new Event("submit", { bubbles: true, cancelable: true }),
        );
      });
      expect(calls.some(({ url }) => url.endsWith("/exec"))).toBe(false);

      await act(async () => {
        host!.querySelector<HTMLButtonElement>('[data-testid="terminal-restart"]')!.click();
      });
      const reset = calls.find(({ url }) => url.endsWith("/reset"));
      expect(JSON.parse(String(reset?.init?.body))).toEqual({ clear_progress: false });
      expect(input.disabled).toBe(false);
      expect(host.textContent).toContain(tt("reset_done"));

      await act(async () => {
        host!.querySelector<HTMLButtonElement>('[data-testid="terminal-lobby"]')!.click();
      });
      expect(onLobby).toHaveBeenCalledOnce();
    },
  );

  it("выполняет команду, засчитывает миссию и открывает учебник по F2", async () => {
    const onScore = vi.fn();
    globalThis.fetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith("/state")) {
        return new Response(
          JSON.stringify({
            kind: "linux",
            title: "Linux Terminal",
            cwd: "/home/orion",
            prompt: "orion@ship:~$",
            missions: [
              {
                id: "mission_1",
                title: "Миссия 1: Первые шаги в Bash",
                subtitle: "pwd, whoami, id",
                desc: "Основы терминала",
                hint: "Выполни id",
                expected: ["id"],
                xp: 50,
                done: false,
              },
            ],
            completed_ids: [],
            score: 0,
            completions: ["id", "pwd", "whoami"],
          }),
          { status: 200 },
        );
      }
      if (url.endsWith("/exec")) {
        return new Response(
          JSON.stringify({
            output: "uid=1000(orion) gid=1000(ship)\n",
            exit_code: 0,
            cwd: "/home/orion",
            prompt: "orion@ship:~$",
            solved: true,
            solved_mission_id: "mission_1",
            xp_gained: 50,
            completed_ids: ["mission_1"],
            score: 50,
          }),
          { status: 200 },
        );
      }
      if (url.endsWith("/reference")) {
        return new Response(
          JSON.stringify({
            kind: "linux",
            panel_title: "Учебник Linux",
            sim_hint: "",
            real_hint: "",
            total: 50,
            supported_count: 46,
            topics: [
              {
                id: "basics",
                title: "Основы Linux",
                blurb: "Bash",
                theory: ["Команда — программа из PATH."],
                commands: [{ cmd: "pwd", desc: "Текущий каталог", example: "pwd", sim: true }],
              },
            ],
          }),
          { status: 200 },
        );
      }
      return new Response("{}", { status: 404 });
    }) as typeof fetch;

    host = document.createElement("div");
    document.body.appendChild(host);
    root = createRoot(host);

    await act(async () => {
      root!.render(<TerminalTrainer kind="linux" onLobby={() => {}} onScore={onScore} />);
    });

    expect(host.textContent).toContain("Миссия 1: Первые шаги в Bash");

    await act(async () => {
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "F1", bubbles: true }));
    });
    expect(host.querySelector('[data-testid="game-help-dialog"]')?.textContent).toContain("Основы терминала");
    await act(async () => {
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    });
    expect(host.querySelector('[data-testid="game-help-dialog"]')).toBeNull();

    // Выполнить команду id
    const inp = host.querySelector<HTMLInputElement>("input.term-input")!;
    const form = host.querySelector<HTMLFormElement>("form.term-input-row")!;
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
      setter.call(inp, "id");
      inp.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await act(async () => {
      form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    });

    expect(host.querySelector("[data-testid='term-output']")?.textContent).toContain("uid=1000(orion)");
    expect(onScore).toHaveBeenCalledWith(50);

    // Открыть учебник по F2
    await act(async () => {
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "F2", bubbles: true }));
    });
    expect(host.querySelector("[data-testid='term-ref']")?.textContent).toContain("Учебник Linux");
    expect(host.querySelector("[data-testid='term-ref']")?.textContent).toContain("pwd");
  });
});
