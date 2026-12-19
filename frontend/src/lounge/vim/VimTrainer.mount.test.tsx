/** Компонент VIM: урок засчитывается по заданию из базы, клавиши идут в движок. */
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { initI18n } from "../../i18n/setup";
import VimTrainer, { type VimLesson } from "./VimTrainer";

const LESSON: VimLesson = {
  id: "motion_basic",
  title: "Урок 1: Базовые движения",
  keys: "h j k l",
  hint: "Дойди до цели",
  grid: ["....", ".@..", "...."],
  tasks: ["1. Нажми l"],
  expect: { kind: "cursor", pos: [3, 1] },
};

let container: HTMLDivElement;
let root: Root;

beforeAll(async () => {
  await initI18n("ru");
  if (!("ResizeObserver" in globalThis)) {
    class RO {
      observe() {}
      unobserve() {}
      disconnect() {}
    }
    (globalThis as unknown as { ResizeObserver: typeof RO }).ResizeObserver = RO;
  }
});

afterEach(() => {
  act(() => root?.unmount());
  container?.remove();
});

function mount(props: Partial<Parameters<typeof VimTrainer>[0]> = {}) {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  const onComplete = vi.fn();
  const onLobby = vi.fn();
  act(() => {
    root.render(
      <VimTrainer
        lessons={[LESSON, { ...LESSON, id: "second", title: "Урок 2" }]}
        completed={[]}
        onComplete={onComplete}
        onLobby={onLobby}
        {...props}
      />,
    );
  });
  return { onComplete, onLobby };
}

function press(key: string) {
  act(() => {
    window.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true }));
  });
}

describe("тренажёр VIM", () => {
  it("показывает сетку урока и режим", () => {
    mount();
    expect(container.textContent).toContain("Урок 1: Базовые движения");
    expect(container.textContent).toContain("NORMAL");
    expect(container.textContent).toContain("Дойди до цели");
    expect(container.querySelector(".vim-play-area")).not.toBeNull();
    expect(container.querySelector(".vim-lesson-panel")?.textContent).toContain("Клавиши урока");
    expect(container.querySelector(".vim-keyboard")).not.toBeNull();
    expect(container.querySelector('[data-testid="vim-esc-isolation"]')).not.toBeNull();
  });

  it("засчитывает урок, когда задание выполнено", () => {
    const { onComplete } = mount();
    press("l");
    press("l");
    press("l");
    expect(onComplete).toHaveBeenCalled();
  });

  it("не засчитывает урок при неверных клавишах", () => {
    const { onComplete } = mount();
    press("h");
    expect(onComplete).not.toHaveBeenCalled();
  });

  it("открывает песочницу кнопкой и не засчитывает урок", () => {
    const { onComplete } = mount();
    const sandbox = container.querySelector<HTMLElement>('[data-testid="vim-sandbox-toggle"]')!;
    act(() => sandbox.click());
    const grid = container.querySelector(".vim-grid")!;
    expect(grid.textContent!.replace(/\u00a0/g, " ")).toContain("the quick brown");
    press("x");
    expect(onComplete).not.toHaveBeenCalled();
  });

  it("в песочнице работают команды, включая :s", () => {
    mount();
    const sandbox = container.querySelector<HTMLElement>('[data-testid="vim-sandbox-toggle"]')!;
    act(() => sandbox.click());
    press(":");
    for (const ch of "%s/the/THE/g") press(ch);
    const line = container.querySelector('[data-testid="vim-cmdline"]');
    expect(line?.textContent).toContain("%s/the/THE/g");
    press("Enter");
    expect(container.querySelector(".vim-grid")!.textContent!.replace(/\u00a0/g, " ")).toContain(
      "THE quick brown",
    );
  });

  it("на экзамене подсказка закрыта", () => {
    mount({
      lessons: [{ ...LESSON, id: "course_exam", title: "Экзамен", exam: true }],
    });
    press("?");
    expect(container.textContent).toContain("Экзамен: без подсказок");
  });

  it("F3 переключает изоляцию Esc", () => {
    mount();
    press("F3");
    expect(container.textContent).toContain("Два Esc подряд — выход");
    press("F3");
    expect(container.textContent).toContain("Esc изолирован");
  });

  it("показывает строку команд в режиме COMMAND", () => {
    mount();
    press(":");
    expect(container.querySelector('[data-testid="vim-cmdline"]')).not.toBeNull();
    press("Escape");
    expect(container.querySelector('[data-testid="vim-cmdline"]')).toBeNull();
  });

  it("показывает позицию курсора", () => {
    mount();
    press("l");
    const pos = container.querySelector(".vim-pos");
    expect(pos?.textContent?.replace(/\s+/g, " ").trim()).toBe("@ 2,1");
  });

  it("ставит урок на паузу без сброса сетки и открывает справку клавишей F1", () => {
    mount();
    const pause = container.querySelector<HTMLButtonElement>('[data-testid="game-pause"]')!;
    const position = container.querySelector(".vim-pos")?.textContent;

    act(() => pause.click());
    press("l");
    expect(container.querySelector(".vim-pos")?.textContent).toBe(position);
    expect(container.querySelector(".vim-paused-overlay")?.textContent).toContain("ПАУЗА");

    act(() => pause.click());
    press("l");
    expect(container.querySelector(".vim-pos")?.textContent).not.toBe(position);

    press("F1");
    expect(container.querySelector('[data-testid="game-help-dialog"]')).not.toBeNull();
    press("Escape");
    expect(container.querySelector('[data-testid="game-help-dialog"]')).toBeNull();
  });
});
