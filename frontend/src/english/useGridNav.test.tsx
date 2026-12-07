// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { createRoot } from "react-dom/client";
import { flushSync } from "react-dom";
import { useGridNav } from "./useGridNav";

function GridDemo({
  onActivate,
  onPrev,
  onNext,
}: {
  onActivate: (i: number) => void;
  onPrev: () => void;
  onNext: () => void;
}) {
  const { index } = useGridNav({
    count: 6,
    cols: 3,
    onActivate,
    onPrevPage: onPrev,
    onNextPage: onNext,
  });
  return <div data-testid="idx">{index}</div>;
}

describe("useGridNav — стрелки по сетке, PgUp/PgDn и Enter", () => {
  let host: HTMLDivElement;

  beforeEach(() => {
    host = document.createElement("div");
    document.body.appendChild(host);
  });

  afterEach(() => {
    host.remove();
  });

  it("перемещает выбор стрелками и вызывает onActivate / onPrev / onNext", () => {
    const onActivate = vi.fn();
    const onPrev = vi.fn();
    const onNext = vi.fn();
    const root = createRoot(host);
    flushSync(() => root.render(<GridDemo onActivate={onActivate} onPrev={onPrev} onNext={onNext} />));

    expect(host.textContent).toBe("0");
    flushSync(() => window.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight" })));
    expect(host.textContent).toBe("1");
    flushSync(() => window.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown" })));
    expect(host.textContent).toBe("4");
    flushSync(() => window.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter" })));
    expect(onActivate).toHaveBeenCalledWith(4);
    flushSync(() => window.dispatchEvent(new KeyboardEvent("keydown", { key: "PageDown" })));
    expect(onNext).toHaveBeenCalledTimes(1);
    flushSync(() => window.dispatchEvent(new KeyboardEvent("keydown", { key: "PageUp" })));
    expect(onPrev).toHaveBeenCalledTimes(1);

    root.unmount();
  });
});
