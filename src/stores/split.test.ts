import { createPinia, setActivePinia } from "pinia";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { writeFile } from "../ipc";
import { buildPdf, ProtectedPdfError } from "../pdf/build";
import type { PageRef } from "../pdf/types";
import { useSplitStore, type SplitFile } from "./split";

vi.mock("../ipc", () => ({ writeFile: vi.fn() }));
vi.mock("../pdf/build", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../pdf/build")>()),
  buildPdf: vi.fn(),
}));

const sources = new Map([["a", { bytes: new ArrayBuffer(8) }]]);
const page = (pageIndex: number): PageRef => ({ sourceId: "a", pageIndex, rotation: 0 });

/** `count` one-page files: /out/1.pdf, /out/2.pdf, ... */
function files(count: number): SplitFile[] {
  return Array.from({ length: count }, (_, index) => ({
    path: `/out/${index + 1}.pdf`,
    pages: [page(index)],
  }));
}

beforeEach(() => {
  setActivePinia(createPinia());
  vi.mocked(writeFile).mockReset().mockResolvedValue();
  vi.mocked(buildPdf)
    .mockReset()
    .mockImplementation(async (pages) => new Uint8Array([pages[0].pageIndex]));
});

describe("split", () => {
  it("writes every file with its own pages, in order", async () => {
    const split = useSplitStore();
    await split.run(files(3), sources);

    expect(split.status).toBe("done");
    expect(split.written).toBe(3);
    expect(split.total).toBe(3);
    expect(vi.mocked(writeFile).mock.calls).toEqual([
      ["/out/1.pdf", new Uint8Array([0])],
      ["/out/2.pdf", new Uint8Array([1])],
      ["/out/3.pdf", new Uint8Array([2])],
    ]);
    expect(vi.mocked(buildPdf).mock.calls[1]).toEqual([[page(1)], sources]);
  });

  it("stops at the first file that cannot be written and names it", async () => {
    vi.mocked(writeFile).mockResolvedValueOnce().mockRejectedValueOnce("Access is denied");
    const split = useSplitStore();
    await split.run(files(4), sources);

    expect(split.status).toBe("failed");
    expect(split.written).toBe(1);
    expect(split.failedName).toBe("2.pdf");
    expect(split.failedProtected).toBe(false);
    expect(writeFile).toHaveBeenCalledTimes(2);
  });

  it("says so when the cause is a protected source", async () => {
    vi.mocked(buildPdf).mockRejectedValue(new ProtectedPdfError());
    const split = useSplitStore();
    await split.run(files(2), sources);

    expect(split.status).toBe("failed");
    expect(split.failedProtected).toBe(true);
    expect(writeFile).not.toHaveBeenCalled();
  });

  it("stops between two files when cancelled and keeps what was written", async () => {
    const split = useSplitStore();
    vi.mocked(writeFile).mockImplementation(async () => {
      // Cancelled while the second file is being written.
      if (vi.mocked(writeFile).mock.calls.length === 2) split.cancel();
    });
    await split.run(files(5), sources);

    expect(split.status).toBe("cancelled");
    expect(split.written).toBe(2);
    expect(writeFile).toHaveBeenCalledTimes(2);
  });

  it("ignores a second run while one is going, and a cancel when none is", async () => {
    const split = useSplitStore();
    split.cancel();

    const first = split.run(files(2), sources);
    await split.run(files(3), sources);
    await first;

    expect(split.status).toBe("done");
    expect(split.total).toBe(2);
    expect(writeFile).toHaveBeenCalledTimes(2);
  });

  it("does nothing without files", async () => {
    const split = useSplitStore();
    await split.run([], sources);
    expect(split.status).toBe("idle");
  });

  it("forgets the last result on reset, and starts clean on the next run", async () => {
    vi.mocked(writeFile).mockRejectedValueOnce("disk full");
    const split = useSplitStore();
    await split.run(files(2), sources);
    expect(split.status).toBe("failed");

    split.reset();
    expect(split.status).toBe("idle");
    expect(split.failedName).toBeNull();

    await split.run(files(2), sources);
    expect(split.status).toBe("done");
    expect(split.written).toBe(2);
  });
});
