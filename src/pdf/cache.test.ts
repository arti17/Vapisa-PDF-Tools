import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ThumbCache, type Thumb } from "./cache";

function thumb(url: string): Thumb {
  return { url, width: 595, height: 842 };
}

describe("ThumbCache", () => {
  // jsdom does not implement blob URLs, so the revoke function is replaced.
  const revoke = vi.fn();
  const originalRevoke = URL.revokeObjectURL;

  beforeEach(() => {
    revoke.mockClear();
    URL.revokeObjectURL = revoke;
  });

  afterEach(() => {
    URL.revokeObjectURL = originalRevoke;
  });

  it("returns what was stored and undefined for unknown keys", () => {
    const cache = new ThumbCache();
    cache.set("a:0:0", thumb("blob:1"));

    expect(cache.get("a:0:0")).toEqual(thumb("blob:1"));
    expect(cache.get("a:1:0")).toBeUndefined();
  });

  it("revokes the old URL when a key is overwritten", () => {
    const cache = new ThumbCache();
    cache.set("a:0:0", thumb("blob:1"));
    cache.set("a:0:0", thumb("blob:2"));

    expect(revoke).toHaveBeenCalledExactlyOnceWith("blob:1");
    expect(cache.get("a:0:0")?.url).toBe("blob:2");
  });

  it("removes and revokes only the entries with the given prefix", () => {
    const cache = new ThumbCache();
    cache.set("a:0:0", thumb("blob:a0"));
    cache.set("a:1:90", thumb("blob:a1"));
    cache.set("ab:0:0", thumb("blob:ab0"));

    cache.deleteByPrefix("a:");

    expect(cache.size).toBe(1);
    expect(cache.get("ab:0:0")?.url).toBe("blob:ab0");
    expect(revoke.mock.calls.flat().sort()).toEqual(["blob:a0", "blob:a1"]);
  });
});
