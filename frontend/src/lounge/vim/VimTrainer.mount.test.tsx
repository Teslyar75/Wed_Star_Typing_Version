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

  it("показывает позицию курсора", () => {
    mount();
    press("l");
    const pos = container.querySelector(".vim-pos");
    expect(pos?.textContent?.replace(/\s+/g, " ").trim()).toBe("@ 2,1");
  });
});
