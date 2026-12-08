/** Справка F2: темы, поиск, карточка и честные пометки работы в тренажёре. */
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { initI18n } from "../../i18n/setup";
import VimReference, { type VimTopic } from "./VimReference";

const TOPICS: VimTopic[] = [
  {
    id: "modes",
    title: "Режимы",
    theory: ["NORMAL — режим по умолчанию", "Esc возвращает в NORMAL"],
    commands: [
      { cmd: "Esc", desc: "Выйти в NORMAL", example: "-- INSERT -- → Esc", sim: true, lesson: "change_mode" },
      { cmd: "i", desc: "Вставка перед курсором", sim: true, lesson: "change_mode" },
      { cmd: "yy", desc: "Копировать строку", sim: "partial" },
    ],
  },
  {
    id: "motion",
    title: "Движение",
    commands: [{ cmd: "gg", desc: "В начало файла", sim: false, lesson: "motion_goto" }],
  },
];

let container: HTMLDivElement;
let root: Root;

beforeAll(async () => {
  await initI18n("ru");
});

afterEach(() => {
  act(() => root?.unmount());
  container?.remove();
});

function mount(props: Partial<Parameters<typeof VimReference>[0]> = {}) {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  let closed = false;
  let lesson = "";
  act(() => {
    root.render(
      <VimReference
        topics={TOPICS}
        onClose={() => {
          closed = true;
        }}
        onOpenLesson={(id) => {
          lesson = id;
        }}
        {...props}
      />,
    );
  });
  return {
    get closed() {
      return closed;
    },
    get lesson() {
      return lesson;
    },
  };
}

function click(selector: string, index = 0) {
  const nodes = container.querySelectorAll<HTMLElement>(selector);
  act(() => nodes[index]?.click());
}

function type(value: string) {
  const input = container.querySelector<HTMLInputElement>(".vim-ref-search")!;
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
  act(() => {
    setter.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

describe("справка F2", () => {
  it("открывается на первой теме и показывает теорию", () => {
    mount();
    expect(container.textContent).toContain("Режимы");
    expect(container.textContent).toContain("Esc возвращает в NORMAL");
    expect(container.textContent).toContain("Esc");
  });

  it("переключает тему", () => {
    mount();
    click(".vim-ref-topic", 1);
    expect(container.textContent).toContain("В начало файла");
  });

  it("ищет по команде и описанию", () => {
    mount();
    type("esc");
    const keys = container.querySelectorAll(".vim-ref-cmd");
    expect(keys.length).toBe(1);
    expect(keys[0]?.textContent).toBe("Esc");
  });

  it("показывает честные пометки: работает, упрощено, только в VIM", () => {
    mount();
    type("");
    const statuses = [...container.querySelectorAll(".vim-ref-status")].map((node) => node.textContent);
    expect(statuses).toContain("✓ работает в тренажёре");
    expect(statuses).toContain("· упрощено");
    click(".vim-ref-topic", 1);
    const motion = [...container.querySelectorAll(".vim-ref-status")].map((node) => node.textContent);
    expect(motion.some((text) => text?.includes("только в настоящем VIM"))).toBe(true);
  });

  it("ведёт в урок по кнопке карточки", () => {
    const spy = mount();
    click(".vim-ref-key", 0);
    const toLesson = [...container.querySelectorAll("button")].find(
      (btn) => btn.textContent === "▶ К УРОКУ",
    );
    act(() => toLesson?.click());
    expect(spy.lesson).toBe("change_mode");
  });

  it("закрывается кнопкой", () => {
    const spy = mount();
    click(".vim-ref-head .hud-btn");
    expect(spy.closed).toBe(true);
  });
});
