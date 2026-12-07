import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import TerminalTrainer from "./TerminalTrainer";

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
