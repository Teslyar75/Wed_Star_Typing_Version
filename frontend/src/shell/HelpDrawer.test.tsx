import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import HelpDrawer from "./HelpDrawer";

let host: HTMLDivElement | null = null;
let root: Root | null = null;

afterEach(() => {
  act(() => {
    root?.unmount();
  });
  host?.remove();
  root = null;
  host = null;
});

function mount(tab: string, open: boolean, onClose = () => {}) {
  if (!host) {
    host = document.createElement("div");
    document.body.appendChild(host);
    root = createRoot(host);
  }
  act(() => {
    root!.render(<HelpDrawer tab={tab} open={open} onClose={onClose} />);
  });
}

describe("HelpDrawer (F1)", () => {
  it("показывает собственную справку для english и orion (без фоллбэка на Мостик)", () => {
    mount("english", true);
    expect(document.querySelector(".help-modal h2")?.textContent).toBe("АНГЛИЙСКИЙ");
    expect(document.body.textContent).toContain("портал спряжения");

    mount("english", false);
    mount("orion", true);
    expect(document.querySelector(".help-modal h2")?.textContent).toBe("ОРИОН");
    expect(document.body.textContent).toContain("Home из любой зоны");
  });

  it("закрывается по Esc и F1", () => {
    const onClose = vi.fn();
    mount("docs", true, onClose);
    expect(document.querySelector(".help-modal h2")?.textContent).toBe("ДОКУМЕНТЫ");
    act(() => {
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    });
    expect(onClose).toHaveBeenCalledTimes(1);
    act(() => {
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "F1", bubbles: true }));
    });
    expect(onClose).toHaveBeenCalledTimes(2);
  });
});
