// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("./serverAsr", () => ({
  serverAsrAvailable: vi.fn(async () => ({ ok: false, reason: "no model" })),
  listenOnceServer: vi.fn(),
}));
vi.mock("./asr", () => ({
  asrAvailable: vi.fn(async () => ({ ok: false, engine: "none" })),
  listenOnce: vi.fn(),
}));

import MicTransmit from "./MicTransmit";
import * as asr from "./asr";
import { initI18n } from "../i18n/setup";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

async function mount() {
  const el = document.createElement("div");
  document.body.appendChild(el);
  const root = createRoot(el);
  await act(async () => {
    root.render(<MicTransmit expected="hello world" />);
  });
  await act(async () => {
    await new Promise((r) => setTimeout(r, 0));
  });
  return { el, root };
}

afterEach(() => {
  document.body.innerHTML = "";
});

describe("MicTransmit — без самооценки (как десктоп: только автоматическая оценка)", () => {
  it("нет ASR → сообщение, без кнопок хорошо/средне/плохо", async () => {
    const { el, root } = await mount();
    expect(el.querySelector(".en-mic-self")).toBeNull();
    expect(el.querySelector("[data-testid=mic-no-asr]")).not.toBeNull();
    expect(el.querySelectorAll("button").length).toBe(0);
    root.unmount();
  });

  it("сервер недоступен, браузерный ASR есть → кнопка ПЕРЕДАЧА", async () => {
    vi.mocked(asr.asrAvailable).mockResolvedValueOnce({ ok: true, engine: "webspeech" });
    const { el, root } = await mount();
    expect(el.querySelector(".en-mic-self")).toBeNull();
    expect(el.querySelectorAll("button").length).toBe(1);
    root.unmount();
  });

  it("unmount во время listen снимает duck и переживает поздний ASR", async () => {
    vi.mocked(asr.asrAvailable).mockResolvedValue({ ok: true, engine: "webspeech" });
    let finish!: (v: asr.AsrResult) => void;
    vi.mocked(asr.listenOnce).mockImplementation(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    );
    const onDuck = vi.fn();
    const el = document.createElement("div");
    document.body.appendChild(el);
    const root = createRoot(el);
    await act(async () => {
      root.render(<MicTransmit expected="hello world" onDuck={onDuck} />);
    });
    await act(async () => {
      await new Promise((r) => setTimeout(r, 0));
    });
    const btn = el.querySelector("button") as HTMLButtonElement;
    expect(btn).toBeTruthy();
    await act(async () => {
      btn.click();
    });
    expect(onDuck).toHaveBeenCalledWith(true);
    await act(async () => {
      root.unmount();
    });
    expect(onDuck).toHaveBeenCalledWith(false);
    await act(async () => {
      finish({
        transcript: "hello world",
        alternatives: ["hello world"],
        score: 100,
        marks: [],
        engine: "webspeech",
      });
    });
  });

  it("СТОП выключает микрофон, даже если запись так и не началась", async () => {
    vi.mocked(asr.asrAvailable).mockResolvedValue({ ok: true, engine: "vosk" });
    let opts!: asr.ListenOpts;
    vi.mocked(asr.listenOnce).mockImplementation((o) => {
      opts = o;
      return new Promise(() => {});
    });
    const { el, root } = await mount();
    await act(async () => el.querySelector("button")!.click());
    const buttons = () => [...el.querySelectorAll("button")];
    expect(buttons().length).toBe(2);
    await act(async () => buttons()[1]!.click());
    expect(buttons().length).toBe(1);
    expect(buttons()[0]!.disabled).toBe(false);
    const late = vi.fn();
    opts.onReadyStop!(late); // модель догрузилась уже после СТОП
    expect(late).toHaveBeenCalled();
    root.unmount();
  });

  it("запрет микрофона — подсказка словами, а не код ошибки", async () => {
    await initI18n("ru");
    vi.mocked(asr.asrAvailable).mockResolvedValue({ ok: true, engine: "vosk" });
    vi.mocked(asr.listenOnce).mockResolvedValue({ transcript: "", alternatives: [], score: 0, engine: "none", marks: [], error: "mic-denied" });
    const { el, root } = await mount();
    await act(async () => {
      el.querySelector("button")!.click();
      await new Promise((r) => setTimeout(r, 0));
    });
    expect(el.querySelector(".en-mic-err")?.textContent).toBe("Нет доступа к микрофону — разрешите в браузере");
    root.unmount();
  });
});
