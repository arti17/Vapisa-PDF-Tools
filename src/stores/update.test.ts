import { createPinia, setActivePinia } from "pinia";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { checkForUpdate, restartApp, type AvailableUpdate } from "../ipc";
import { useUpdateStore } from "./update";

vi.mock("../ipc", () => ({ checkForUpdate: vi.fn(), restartApp: vi.fn() }));

function fakeUpdate(version = "1.2.0") {
  const install = vi.fn<AvailableUpdate["install"]>(async () => {});
  return { version, install };
}

const yes = async () => true;
const no = async () => false;

beforeEach(() => {
  setActivePinia(createPinia());
  vi.mocked(checkForUpdate).mockReset().mockResolvedValue(null);
  vi.mocked(restartApp).mockReset().mockResolvedValue();
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("checking", () => {
  it("offers a newer version", async () => {
    vi.mocked(checkForUpdate).mockResolvedValue(fakeUpdate("1.2.0"));
    const store = useUpdateStore();

    await store.check();

    expect(store.status).toBe("available");
    expect(store.version).toBe("1.2.0");
  });

  it("says the app is up to date when the user asked", async () => {
    const store = useUpdateStore();

    await store.check();

    expect(store.status).toBe("upToDate");
    expect(store.version).toBeNull();
  });

  it("stays quiet after a background check that finds nothing", async () => {
    const store = useUpdateStore();

    await store.check({ background: true });

    expect(store.status).toBe("idle");
  });

  it("reports a failed check only when the user asked", async () => {
    vi.mocked(checkForUpdate).mockRejectedValue(new Error("offline"));
    const store = useUpdateStore();

    await store.check({ background: true });
    expect(store.status).toBe("idle");

    await store.check();
    expect(store.status).toBe("checkFailed");
  });

  it("shows 'checking' while the request is running and ignores a second request", async () => {
    let finish!: (update: null) => void;
    vi.mocked(checkForUpdate).mockReturnValue(new Promise((resolve) => (finish = resolve)));
    const store = useUpdateStore();

    const first = store.check();
    expect(store.status).toBe("checking");
    await store.check();
    finish(null);
    await first;

    expect(checkForUpdate).toHaveBeenCalledTimes(1);
    expect(store.status).toBe("upToDate");
  });

  it("can check again after 'up to date' or a failure", async () => {
    vi.mocked(checkForUpdate)
      .mockRejectedValueOnce(new Error("offline"))
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce(fakeUpdate("1.3.0"));
    const store = useUpdateStore();

    await store.check();
    await store.check();
    await store.check();

    expect(store.status).toBe("available");
    expect(store.version).toBe("1.3.0");
  });

  it("keeps a found update and brings the banner back instead of checking again", async () => {
    vi.mocked(checkForUpdate).mockResolvedValue(fakeUpdate());
    const store = useUpdateStore();
    await store.check({ background: true });
    store.dismiss();
    expect(store.dismissed).toBe(true);

    await store.check();

    expect(checkForUpdate).toHaveBeenCalledTimes(1);
    expect(store.status).toBe("available");
    expect(store.dismissed).toBe(false);
  });
});

describe("installing", () => {
  it("downloads, installs and restarts", async () => {
    const update = fakeUpdate();
    vi.mocked(checkForUpdate).mockResolvedValue(update);
    const store = useUpdateStore();
    await store.check();

    await store.install(yes);

    expect(update.install).toHaveBeenCalledTimes(1);
    expect(restartApp).toHaveBeenCalledTimes(1);
  });

  it("reports the download progress", async () => {
    const update = fakeUpdate();
    const seen: Array<number | null> = [];
    update.install.mockImplementation(async (onProgress) => {
      const store = useUpdateStore();
      for (const fraction of [null, 0.25, 1]) {
        onProgress(fraction);
        seen.push(store.progress);
      }
      expect(store.status).toBe("downloading");
    });
    vi.mocked(checkForUpdate).mockResolvedValue(update);
    const store = useUpdateStore();
    await store.check();

    await store.install(yes);

    expect(seen).toEqual([null, 0.25, 1]);
  });

  it("does nothing when the user chooses to stay because of unsaved changes", async () => {
    const update = fakeUpdate();
    vi.mocked(checkForUpdate).mockResolvedValue(update);
    const store = useUpdateStore();
    await store.check();

    await store.install(no);

    expect(update.install).not.toHaveBeenCalled();
    expect(restartApp).not.toHaveBeenCalled();
    expect(store.status).toBe("available");
  });

  it("reports a failed download and does not restart", async () => {
    const update = fakeUpdate();
    update.install.mockRejectedValue(new Error("signature mismatch"));
    vi.mocked(checkForUpdate).mockResolvedValue(update);
    const store = useUpdateStore();
    await store.check();

    await store.install(yes);

    expect(store.status).toBe("installFailed");
    expect(restartApp).not.toHaveBeenCalled();
  });

  it("can be retried after a failure", async () => {
    const update = fakeUpdate();
    update.install.mockRejectedValueOnce(new Error("connection lost"));
    vi.mocked(checkForUpdate).mockResolvedValue(update);
    const store = useUpdateStore();
    await store.check();
    await store.install(yes);

    await store.install(yes);

    expect(update.install).toHaveBeenCalledTimes(2);
    expect(restartApp).toHaveBeenCalledTimes(1);
  });

  it("does nothing without a found update, and ignores a second click while downloading", async () => {
    const store = useUpdateStore();
    const mayDiscard = vi.fn(yes);
    await store.install(mayDiscard);
    expect(mayDiscard).not.toHaveBeenCalled();

    let finish!: () => void;
    const update = fakeUpdate();
    update.install.mockReturnValue(new Promise((resolve) => (finish = resolve)));
    vi.mocked(checkForUpdate).mockResolvedValue(update);
    await store.check();

    const first = store.install(yes);
    await vi.waitFor(() => expect(store.status).toBe("downloading"));
    await store.install(yes);
    finish();
    await first;

    expect(update.install).toHaveBeenCalledTimes(1);
  });
});
