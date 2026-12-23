import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { initI18n } from "../i18n/setup";
import TrackHistory from "./TrackHistory";
import { useRadio } from "./radioStore";
import { youtubeUrl } from "./youtube";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const URL_ABBA = "https://www.youtube.com/results?search_query=ABBA+-+Money%2C+Money+%26+More";
const HIST = ["ABBA - Money, Money & More", "Кино - Группа крови"];

describe("история треков → YouTube", () => {
  let el: HTMLDivElement;
  let root: Root;
  const open = vi.fn();
  const writeText = vi.fn(async (_s: string) => undefined);
  const render = (history: string[], current: string) =>
    act(async () => root.render(<TrackHistory history={history} current={current} />));
  const buttons = () => [...el.querySelectorAll<HTMLButtonElement>(".radio-yt button")];

  beforeAll(async () => {
    await initI18n("ru");
  });
  beforeEach(() => {
    open.mockClear();
    writeText.mockClear();
    vi.stubGlobal("open", open);
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    el = document.createElement("div");
    document.body.appendChild(el);
    root = createRoot(el);
  });
  afterEach(() => {
    act(() => root.unmount());
    el.remove();
    vi.unstubAllGlobals();
  });

  it("каждый трек — ссылка на поиск в новой вкладке", async () => {
    await render(HIST, HIST[0]);
    const a = [...el.querySelectorAll<HTMLAnchorElement>(".radio-history a")];
    expect(a.map((x) => x.textContent)).toEqual(HIST);
    expect(a[0].href).toBe(URL_ABBA);
    expect(a[0].target).toBe("_blank");
    expect(a[0].rel).toContain("noopener");
  });

  it("кнопки берут выбранный трек, после нового трека — снова текущий", async () => {
    await render(HIST, HIST[0]);
    const second = el.querySelectorAll<HTMLAnchorElement>(".radio-history a")[1];
    second.addEventListener("click", (e) => e.preventDefault());
    await act(async () => second.click());
    await act(async () => buttons()[0].click());
    expect(open.mock.calls[0][0]).toBe(youtubeUrl(HIST[1]));
    await act(async () => buttons()[2].click());
    expect(writeText).toHaveBeenCalledWith(youtubeUrl(HIST[1]));

    await render(["Новый", ...HIST], "Новый");
    await act(async () => buttons()[1].click());
    expect(open.mock.calls[1][0]).toBe(youtubeUrl("Новый"));
    expect(open.mock.calls[1][2]).toContain("popup");
  });

  it("без названия ничего не открывает", async () => {
    await render([], "");
    await act(async () => buttons()[0].click());
    expect(open).not.toHaveBeenCalled();
    expect(el.querySelector(".radio-yt-status")?.textContent).toBeTruthy();
  });

  it("хранит 40 треков сеанса, как десктоп", () => {
    useRadio.setState({ history: [] });
    for (let i = 0; i < 45; i++) useRadio.getState().pushHistory(`t${i}`);
    expect(useRadio.getState().history.length).toBe(40);
    expect(useRadio.getState().history[0]).toBe("t44");
  });
});
