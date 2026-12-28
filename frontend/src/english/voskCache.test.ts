import { beforeEach, describe, expect, it, vi } from "vitest";
import { idbGetBlob, idbPutBlob, resolveVoskModelUrl, voskCachedOrRemote } from "./voskCache";

describe("voskCache", () => {
  beforeEach(async () => {
    await new Promise<void>((resolve, reject) => {
      const req = indexedDB.deleteDatabase("star-typing-vosk");
      req.onsuccess = () => resolve();
      req.onerror = () => reject(req.error);
      req.onblocked = () => resolve();
    });
  });

  it("stores and reads blob", async () => {
    const blob = new Blob(["fake-tar"], { type: "application/gzip" });
    await idbPutBlob(blob);
    const got = await idbGetBlob();
    expect(got).not.toBeNull();
    expect(got!.size).toBe(blob.size);
  });

  it("resolveVoskModelUrl caches after fetch", async () => {
    const payload = new Uint8Array([0x1f, 0x8b, 3, 4]);
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({
        ok: true,
        blob: async () => new Blob([payload], { type: "application/gzip" }),
      })),
    );
    const url1 = await resolveVoskModelUrl("/models/fake.tar.gz");
    expect(url1.startsWith("blob:")).toBe(true);
    expect(await idbGetBlob()).not.toBeNull();

    (fetch as ReturnType<typeof vi.fn>).mockClear();
    const url2 = await resolveVoskModelUrl("/models/fake.tar.gz");
    expect(url2.startsWith("blob:")).toBe(true);
    expect(fetch).not.toHaveBeenCalled();
    vi.unstubAllGlobals();
  });

  it("страница сайта вместо модели — модели нет, даже если она уже в кэше", async () => {
    const page = () => ({ ok: true, headers: new Headers({ "content-type": "text/html" }), blob: async () => new Blob(["<!doctype html>"]) });
    vi.stubGlobal("fetch", vi.fn(async () => page()));
    await idbPutBlob(new Blob(["<!doctype html>"]));
    expect(await voskCachedOrRemote("/models/x.tar.gz")).toBe(false);
    await expect(resolveVoskModelUrl("/models/x.tar.gz")).rejects.toThrow("vosk model missing");
    vi.unstubAllGlobals();
  });
});
