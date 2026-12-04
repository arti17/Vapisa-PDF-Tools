import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Launch } from "../ipc";
import { combineLaunches, createLaunchCollector, LAUNCH_QUIET_MS } from "./launch";

vi.mock("../ipc", () => ({ startupFiles: vi.fn(), onFilesOpened: vi.fn() }));

const open = (...paths: string[]): Launch => ({ mode: "open", paths });
const merge = (...paths: string[]): Launch => ({ mode: "merge", paths });

describe("combineLaunches", () => {
  it("joins the files of all launches in arrival order", () => {
    expect(combineLaunches([open("/a.pdf"), open("/b.pdf", "/c.pdf")])).toEqual(
      open("/a.pdf", "/b.pdf", "/c.pdf"),
    );
  });

  it("is a merge if any launch asked for a merge", () => {
    expect(combineLaunches([open("/a.pdf"), merge("/b.pdf")]).mode).toBe("merge");
    expect(combineLaunches([open("/a.pdf"), open("/b.pdf")]).mode).toBe("open");
  });

  it("drops repeated files", () => {
    expect(combineLaunches([merge("/a.pdf", "/b.pdf"), merge("/a.pdf")]).paths).toEqual([
      "/a.pdf",
      "/b.pdf",
    ]);
  });
});

describe("createLaunchCollector", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("waits for a quiet period before handling a launch", async () => {
    const handle = vi.fn(async () => {});
    const collector = createLaunchCollector(handle);

    collector.add([open("/a.pdf")]);
    await vi.advanceTimersByTimeAsync(LAUNCH_QUIET_MS - 1);
    expect(handle).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(1);
    expect(handle).toHaveBeenCalledExactlyOnceWith(open("/a.pdf"));
  });

  it("handles launches that arrive close together as one batch", async () => {
    const handle = vi.fn(async () => {});
    const collector = createLaunchCollector(handle);

    // One process per selected file, 200 ms apart: 400 ms in total, longer
    // than the quiet period, yet still one batch.
    collector.add([merge("/a.pdf")]);
    await vi.advanceTimersByTimeAsync(200);
    collector.add([merge("/b.pdf")]);
    await vi.advanceTimersByTimeAsync(200);
    collector.add([merge("/c.pdf")]);
    await vi.advanceTimersByTimeAsync(LAUNCH_QUIET_MS);

    expect(handle).toHaveBeenCalledExactlyOnceWith(merge("/a.pdf", "/b.pdf", "/c.pdf"));
  });

  it("handles launches that arrive far apart separately", async () => {
    const handle = vi.fn(async () => {});
    const collector = createLaunchCollector(handle);

    collector.add([open("/a.pdf")]);
    await vi.advanceTimersByTimeAsync(LAUNCH_QUIET_MS);
    collector.add([open("/b.pdf")]);
    await vi.advanceTimersByTimeAsync(LAUNCH_QUIET_MS);

    expect(handle.mock.calls).toEqual([[open("/a.pdf")], [open("/b.pdf")]]);
  });

  it("ignores launches without files", async () => {
    const handle = vi.fn(async () => {});
    const collector = createLaunchCollector(handle);

    collector.add([]);
    collector.add([open()]);
    await vi.advanceTimersByTimeAsync(LAUNCH_QUIET_MS * 2);

    expect(handle).not.toHaveBeenCalled();
  });

  it("holds new launches while a batch is being handled", async () => {
    let finishFirst!: () => void;
    const handle = vi
      .fn<(launch: Launch) => Promise<void>>()
      .mockReturnValueOnce(new Promise((resolve) => (finishFirst = resolve)))
      .mockResolvedValue();
    const collector = createLaunchCollector(handle);

    collector.add([open("/a.pdf")]);
    await vi.advanceTimersByTimeAsync(LAUNCH_QUIET_MS);
    // The first batch is still open (say, a dialog is on screen).
    collector.add([open("/b.pdf")]);
    await vi.advanceTimersByTimeAsync(LAUNCH_QUIET_MS * 3);
    expect(handle).toHaveBeenCalledTimes(1);

    finishFirst();
    await vi.advanceTimersByTimeAsync(LAUNCH_QUIET_MS);
    expect(handle).toHaveBeenLastCalledWith(open("/b.pdf"));
    expect(handle).toHaveBeenCalledTimes(2);
  });

  it("keeps working after a batch fails", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const handle = vi
      .fn<(launch: Launch) => Promise<void>>()
      .mockRejectedValueOnce(new Error("boom"))
      .mockResolvedValue();
    const collector = createLaunchCollector(handle);

    collector.add([open("/a.pdf")]);
    await vi.advanceTimersByTimeAsync(LAUNCH_QUIET_MS);
    collector.add([open("/b.pdf")]);
    await vi.advanceTimersByTimeAsync(LAUNCH_QUIET_MS);

    expect(handle).toHaveBeenLastCalledWith(open("/b.pdf"));
  });

  it("forgets waiting launches when stopped", async () => {
    const handle = vi.fn(async () => {});
    const collector = createLaunchCollector(handle);

    collector.add([open("/a.pdf")]);
    collector.stop();
    await vi.advanceTimersByTimeAsync(LAUNCH_QUIET_MS * 2);

    expect(handle).not.toHaveBeenCalled();
  });
});
