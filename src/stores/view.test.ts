import { createPinia, setActivePinia } from "pinia";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_THUMB_SIZE, MAX_THUMB_SIZE } from "../pdf/thumbSize";
import { useViewStore } from "./view";

beforeEach(() => {
  localStorage.clear();
  setActivePinia(createPinia());
});

describe("thumbnail size", () => {
  it("starts at the default", () => {
    expect(useViewStore().thumbSize).toBe(DEFAULT_THUMB_SIZE);
  });

  it("is remembered between runs", () => {
    useViewStore().setThumbSize(240);

    // A new pinia stands in for the next start of the app.
    setActivePinia(createPinia());
    expect(useViewStore().thumbSize).toBe(240);
  });

  it("is kept within the slider's range", () => {
    const view = useViewStore();
    view.setThumbSize(10_000);
    expect(view.thumbSize).toBe(MAX_THUMB_SIZE);
  });

  it("ignores a broken stored value", () => {
    localStorage.setItem("vapisa.thumbSize", "huge");
    expect(useViewStore().thumbSize).toBe(DEFAULT_THUMB_SIZE);
  });

  it("works when storage is unavailable", () => {
    const getItem = vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("denied");
    });
    const setItem = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("denied");
    });

    const view = useViewStore();
    expect(view.thumbSize).toBe(DEFAULT_THUMB_SIZE);
    view.setThumbSize(200);
    expect(view.thumbSize).toBe(200);

    getItem.mockRestore();
    setItem.mockRestore();
  });
});

describe("preview", () => {
  it("is closed at first, and opens and closes on a page", () => {
    const view = useViewStore();
    expect(view.previewKey).toBeNull();

    view.openPreview("a:2");
    expect(view.previewKey).toBe("a:2");

    view.closePreview();
    expect(view.previewKey).toBeNull();
  });
});
