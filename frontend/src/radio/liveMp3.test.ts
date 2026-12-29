import { afterEach, describe, expect, it, vi } from "vitest";
import { isMp3, needsPipe, openLive } from "./liveMp3";
import { useRadio } from "./radioStore";

const EDGE = "Mozilla/5.0 (Windows NT 10.0) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.0.0 Safari/537.36 Edg/159.0.0.0";
const CHROME = EDGE.replace(/ Edg.*/, "");
const agent = (ua: string) => vi.spyOn(navigator, "userAgent", "get").mockReturnValue(ua);
const answer = (type: string) => vi.fn(async () => new Response(new ReadableStream(), { headers: { "content-type": type } }));

class FakeMedia extends EventTarget {
  static isTypeSupported = () => true;
  readyState = "closed";
}
const withMedia = () => {
  vi.stubGlobal("MediaSource", FakeMedia);
  URL.createObjectURL = () => "blob:live";
  URL.revokeObjectURL = () => undefined;
};
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("живой MP3 в Edge", () => {
  it("узнаёт Edge и WebView2 и только MP3", () => {
    expect([needsPipe(EDGE), needsPipe(CHROME)]).toEqual([true, false]);
    expect(["audio/mpeg", "audio/mp3; charset=x", "audio/mpegurl", "audio/aac", null].map(isMp3)).toEqual([true, true, false, false, false]);
  });

  it("Edge: MP3 идёт частями, AAC и закрытые станции — прежним путём", async () => {
    agent(EDGE);
    withMedia();
    vi.stubGlobal("fetch", answer("audio/mpeg"));
    expect(await openLive("https://a/mp3")).toMatchObject({ uri: "blob:live", piped: true });
    vi.stubGlobal("fetch", answer("audio/aac"));
    expect(await openLive("https://a/aac")).toMatchObject({ uri: "https://a/aac", piped: false });
    vi.stubGlobal("fetch", vi.fn(async () => { throw new TypeError("CORS"); }));
    expect(await openLive("https://a/closed")).toMatchObject({ uri: "https://a/closed", piped: false });
  });

  it("Chrome: лишнего запроса к станции нет", async () => {
    agent(CHROME);
    withMedia();
    const f = answer("audio/mpeg");
    vi.stubGlobal("fetch", f);
    expect((await openLive("https://a/mp3")).uri).toBe("https://a/mp3");
    expect(f).not.toHaveBeenCalled();
  });

  it("пауза во время подключения отменяет его: радио не оживает само", async () => {
    agent(EDGE);
    withMedia();
    let go: (r: Response) => void = () => undefined;
    vi.stubGlobal("fetch", vi.fn(() => new Promise<Response>((ok) => { go = ok; })));
    const play = vi.fn(async () => undefined);
    const audio = { src: "", volume: 1, muted: false, play, pause: vi.fn(), removeAttribute: vi.fn(), load: vi.fn() } as unknown as HTMLAudioElement;
    useRadio.setState({ audio, playing: true, station: null });
    useRadio.getState().play({ stationuuid: "1", name: "A", url_resolved: "https://a/mp3" } as never);
    useRadio.getState().pause();
    go(new Response(new ReadableStream(), { headers: { "content-type": "audio/mpeg" } }));
    await new Promise((r) => setTimeout(r, 10));
    expect(play).not.toHaveBeenCalled();
    expect(useRadio.getState().playing).toBe(false);
    useRadio.setState({ audio: null });
  });
});
