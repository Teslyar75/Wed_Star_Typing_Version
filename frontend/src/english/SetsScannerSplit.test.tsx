import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import SetsScannerSplit from "./SetsScannerSplit";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock("./ScannerPage", () => ({
  default: ({
    initialQuery,
    initialFocus,
    onFocusChange,
  }: {
    initialQuery?: string;
    initialFocus?: boolean;
    onFocusChange?: (on: boolean) => void;
  }) => (
    <div data-testid="scanner-stub" data-word={initialQuery} data-focus={String(!!initialFocus)}>
      <button type="button" data-testid="focus-on" onClick={() => onFocusChange?.(true)}>
        focus
      </button>
    </div>
  ),
}));

const TOTAL = 95;
const word = (i: number) => ({ id: i + 1, word: `w${i + 1}`, slug: `w${i + 1}`, rank: i + 1, translation: "", pos: "noun" });

function stubFetch() {
  return vi.fn(async (input: RequestInfo | URL, _init?: RequestInit) => {
    const url = String(input);
    if (url.startsWith("/api/english/sets")) {
      return new Response(JSON.stringify([{ id: "top-1000", code: "1000", name: "Top 1000" }]), { status: 200 });
    }
    if (url.startsWith("/api/english/set/")) {
      const p = new URL(url, "http://x").searchParams;
      const limit = Number(p.get("limit"));
      const offset = Number(p.get("offset"));
      const items = Array.from({ length: Math.max(0, Math.min(limit, TOTAL - offset)) }, (_, k) => word(offset + k));
      return new Response(JSON.stringify({ items, total: TOTAL, marks: { main: 95, known: 2, unknown: 1 } }), { status: 200 });
    }
    return new Response("{}", { status: 200 });
  });
}

async function flush() {
  await act(async () => {
    await new Promise((r) => setTimeout(r, 0));
  });
}

describe("SetsScannerSplit", () => {
  let el: HTMLDivElement;
  let root: Root;
  let fetchMock: ReturnType<typeof stubFetch>;

  beforeEach(async () => {
    fetchMock = stubFetch();
    vi.stubGlobal("fetch", fetchMock);
    el = document.createElement("div");
    document.body.appendChild(el);
    root = createRoot(el);
    await act(async () => {
      root.render(<SetsScannerSplit />);
    });
    await flush();
  });

  afterEach(() => {
    act(() => root.unmount());
    el.remove();
    vi.unstubAllGlobals();
  });

  it("список подгружается порциями по 30 (как CHUNK=30 на десктопе)", async () => {
    expect(el.querySelectorAll(".en-sm-tile").length).toBe(30);
    const first = fetchMock.mock.calls.map((c) => String(c[0])).find((u) => u.includes("/api/english/set/"))!;
    expect(first).toContain("limit=30");
    expect(first).toContain("offset=0");

    const list = el.querySelector(".en-sets-split-list") as HTMLElement;
    await act(async () => {
      list.dispatchEvent(new Event("scroll"));
    });
    await flush();
    expect(el.querySelectorAll(".en-sm-tile").length).toBe(60);
    const urls = fetchMock.mock.calls.map((c) => String(c[0]));
    expect(urls.some((u) => u.includes("offset=30") && u.includes("limit=30"))).toBe(true);
  });

  it("смена слова в списке не сбрасывает режим фокуса, список остаётся", async () => {
    const stub = () => el.querySelector("[data-testid=scanner-stub]") as HTMLElement;
    expect(stub().dataset.focus).toBe("false");
    await act(async () => {
      (el.querySelector("[data-testid=focus-on]") as HTMLButtonElement).click();
    });
    const bodies = el.querySelectorAll<HTMLButtonElement>(".en-sm-tile-body");
    await act(async () => {
      bodies[3].click();
    });
    expect(stub().dataset.word).toBe("w4");
    expect(stub().dataset.focus).toBe("true");
    expect(el.querySelector(".en-sets-split-side")).not.toBeNull();
    expect(el.querySelectorAll(".en-sm-tile").length).toBe(30);
  });

  it("«Не знаю» убирает слово из основного списка, меняет счётчики и открывает соседнее", async () => {
    const counts = () => [...el.querySelectorAll(".sort-view strong")].map((x) => x.textContent);
    expect(counts()).toEqual(["95", "2", "1"]);
    await act(async () => {
      (el.querySelector('.en-sm-tile [data-mark="unknown"]') as HTMLButtonElement).click();
    });
    await flush();
    const post = fetchMock.mock.calls.find((c) => String(c[0]) === "/api/english/mark")!;
    expect(JSON.parse(String((post[1] as RequestInit).body))).toEqual({ word_id: 1, mark: "unknown" });
    expect(counts()).toEqual(["94", "2", "2"]);
    expect((el.querySelector("[data-testid=scanner-stub]") as HTMLElement).dataset.word).toBe("w2");
    expect(el.querySelector(".en-sm-tile .en-sm-word")?.textContent).toBe("w2");
  });

  it("в разделе «Знаю» — только возврат в основной список", async () => {
    await act(async () => {
      (el.querySelector('[data-view="known"]') as HTMLButtonElement).click();
    });
    await flush();
    expect(fetchMock.mock.calls.some((c) => String(c[0]).includes("mark=known"))).toBe(true);
    const foot = el.querySelector(".en-sm-tile-foot") as HTMLElement;
    expect(foot.querySelectorAll("[data-mark]").length).toBe(1);
    expect(foot.querySelector('[data-mark=""]')).not.toBeNull();
  });

  it("слово, заданное извне (pinWord), не подменяется первым словом набора", async () => {
    await act(async () => {
      root.render(<SetsScannerSplit key="pin" initialWord="zzz-outside" pinWord />);
    });
    await flush();
    expect((el.querySelector("[data-testid=scanner-stub]") as HTMLElement).dataset.word).toBe("zzz-outside");
  });
});
