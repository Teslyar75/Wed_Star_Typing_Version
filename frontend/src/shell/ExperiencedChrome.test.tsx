import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import ExperiencedChrome from "./ExperiencedChrome";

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

describe("ExperiencedChrome (Опытный пилот)", () => {
  it("рисует слайдшоу, верхнюю и правую ленты чёрточек; стрелки и Enter открывают зону", () => {
    const onOpenTab = vi.fn();
    const onCloseWork = vi.fn();
    host = document.createElement("div");
    document.body.appendChild(host);
    root = createRoot(host);

    act(() => {
      root!.render(
        <ExperiencedChrome
          skinId="spaceship"
          activeTab="bridge"
          workOpen={false}
          onOpenTab={onOpenTab}
          onCloseWork={onCloseWork}
          onOpenHelp={() => {}}
          onOpenCrew={() => {}}
          onToggleZenith={() => {}}
        />,
      );
    });

    expect(host.querySelector("[data-testid='xp-slideshow']")).not.toBeNull();
    expect(host.querySelectorAll("[data-xp-zone]").length).toBeGreaterThanOrEqual(10);
    expect(host.querySelectorAll("[data-xp-side]").length).toBeGreaterThanOrEqual(3);

    // Стрелка вправо с bridge → languages, Enter → открывает languages
    act(() => {
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }));
    });
    act(() => {
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    });
    expect(onOpenTab).toHaveBeenCalledWith("languages");

    // Клик по кнопке «Домой» сворачивает рабочее окно
    const homeBtn = host.querySelector<HTMLButtonElement>(".xp-dash-btn.home")!;
    act(() => {
      homeBtn.click();
    });
    expect(onCloseWork).toHaveBeenCalledTimes(1);
  });
});
