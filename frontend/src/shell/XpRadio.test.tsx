import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it } from "vitest";
import XpRadio, { XP_POS_KEY } from "./XpRadio";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let host: HTMLDivElement;
let root: Root;
beforeEach(() => {
  localStorage.clear();
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  act(() => root.render(<XpRadio skinId="spaceship" small={false} onOpen={() => undefined} />));
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});
const box = () => host.querySelector<HTMLElement>(".xp-radio")!;
const fire = (type: string, x: number, y: number) =>
  act(() => void host.querySelector(".xp-radio header")!.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: y })));

it("плеер едет за мышью, помнит место и возвращается двойным щелчком", () => {
  expect(box().style.left).toBe("");
  fire("pointerdown", 10, 10);
  fire("pointermove", 210, 110);
  fire("pointerup", 210, 110);
  expect(box().style.left).toBe("200px");
  expect(box().style.top).toBe("100px");
  expect(localStorage.getItem(XP_POS_KEY)).toContain("fx");
  fire("dblclick", 210, 110);
  expect(box().style.left).toBe("");
  expect(localStorage.getItem(XP_POS_KEY)).toBeNull();
});

it("щелчок по заголовку без движения плеер не сдвигает", () => {
  fire("pointerdown", 10, 10);
  fire("pointermove", 11, 11);
  fire("pointerup", 11, 11);
  expect(box().style.left).toBe("");
});
