// @vitest-environment jsdom
import { act, useRef } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useKeepFocus } from "./keepFocus";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function Stage({ active = true, modal = false }: { active?: boolean; modal?: boolean }) {
  const ref = useRef<HTMLInputElement>(null);
  useKeepFocus(ref, active);
  return (
    <div>
      <input ref={ref} className="ghost-input" />
      <button type="button">b</button>
      <input id="other" />
      {modal ? <div role="dialog" aria-modal="true" /> : null}
    </div>
  );
}

describe("курсор остаётся в поле набора", () => {
  let box: HTMLDivElement, root: Root;
  const show = (p: Parameters<typeof Stage>[0]) => { act(() => root.render(<Stage {...p} />)); act(() => { vi.runAllTimers(); }); };
  const q = <T extends HTMLElement>(s: string) => box.querySelector<T>(s)!;
  const ghost = () => document.activeElement === q(".ghost-input");
  const settle = () => act(() => { vi.runAllTimers(); });
  beforeEach(() => { vi.useFakeTimers(); box = document.body.appendChild(document.createElement("div")); root = createRoot(box); });
  afterEach(() => { act(() => root.unmount()); box.remove(); vi.useRealTimers(); });

  it("берёт курсор сразу и возвращает его, когда поле потеряло фокус", () => {
    show({});
    expect(ghost()).toBe(true);
    q("input").blur();
    settle();
    expect(ghost()).toBe(true);
  });

  it("после щелчка мышью по кнопке — возвращает, после Tab — оставляет на кнопке", () => {
    show({});
    q("button").focus();
    settle();
    expect(document.activeElement).toBe(q("button"));
    q("button").dispatchEvent(new MouseEvent("click", { bubbles: true, detail: 1 }));
    settle();
    expect(ghost()).toBe(true);
  });

  it("не отбирает курсор у другого поля и у открытого окна; выключен — не трогает", () => {
    show({});
    q("#other").focus();
    settle();
    expect(document.activeElement).toBe(q("#other"));
    show({ modal: true });
    q("#other").blur();
    settle();
    expect(ghost()).toBe(false);
    show({ active: false });
    settle();
    expect(ghost()).toBe(false);
  });
});
