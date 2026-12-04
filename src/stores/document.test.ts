import { createPinia, setActivePinia } from "pinia";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { readFile } from "../ipc";
import { closePdf, loadPdf, releaseSource, type LoadedPdf } from "../pdf/render";
import { pageKey } from "../pdf/types";
import { baseName, HISTORY_LIMIT, isPdfPath, useDocumentStore } from "./document";

// The store is tested without Tauri and without pdf.js.
vi.mock("../ipc", () => ({ readFile: vi.fn() }));
vi.mock("../pdf/render", () => ({
  closePdf: vi.fn(),
  loadPdf: vi.fn(),
  releaseSource: vi.fn(),
}));

function fakePdf(pageCount: number): LoadedPdf {
  return {
    doc: {} as LoadedPdf["doc"],
    pageCount,
    firstPageSize: { width: 595, height: 842 },
  };
}

beforeEach(() => {
  setActivePinia(createPinia());
  vi.mocked(readFile).mockReset().mockResolvedValue(new ArrayBuffer(8));
  vi.mocked(loadPdf).mockReset();
  vi.mocked(releaseSource).mockReset();
  vi.mocked(closePdf).mockReset();
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("baseName", () => {
  it("handles Windows and POSIX paths", () => {
    expect(baseName("C:\\Users\\me\\Report 2026.pdf")).toBe("Report 2026.pdf");
    expect(baseName("/Users/me/report.pdf")).toBe("report.pdf");
    expect(baseName("report.pdf")).toBe("report.pdf");
  });
});

describe("isPdfPath", () => {
  it("checks the extension without regard to case", () => {
    expect(isPdfPath("C:\\docs\\SCAN.PDF")).toBe(true);
    expect(isPdfPath("/docs/photo.png")).toBe(false);
    expect(isPdfPath("/docs/pdf")).toBe(false);
  });
});

describe("document store", () => {
  it("opens a PDF as one source with a PageRef per page", async () => {
    vi.mocked(loadPdf).mockResolvedValue(fakePdf(3));
    const store = useDocumentStore();

    await store.openPdf("/docs/report.pdf");

    expect(readFile).toHaveBeenCalledWith("/docs/report.pdf");
    expect(store.sources.size).toBe(1);
    const [source] = store.sources.values();
    expect(source).toMatchObject({ path: "/docs/report.pdf", kind: "pdf", pageCount: 3 });
    expect(store.pages).toEqual([
      { sourceId: source.id, pageIndex: 0, rotation: 0 },
      { sourceId: source.id, pageIndex: 1, rotation: 0 },
      { sourceId: source.id, pageIndex: 2, rotation: 0 },
    ]);
    expect(store.fileName).toBe("report.pdf");
    expect(store.dirty).toBe(false);
    expect(store.openingName).toBeNull();
    expect(store.error).toBeNull();
  });

  it("replaces the previous document and releases its source", async () => {
    vi.mocked(loadPdf).mockResolvedValueOnce(fakePdf(2)).mockResolvedValueOnce(fakePdf(5));
    const store = useDocumentStore();

    await store.openPdf("/docs/first.pdf");
    const [first] = store.sources.values();
    await store.openPdf("/docs/second.pdf");

    expect(store.sources.size).toBe(1);
    expect(store.pages).toHaveLength(5);
    expect(store.fileName).toBe("second.pdf");
    expect(releaseSource).toHaveBeenCalledExactlyOnceWith(first);
  });

  it("keeps the current document and reports an error when a file cannot be opened", async () => {
    vi.mocked(loadPdf)
      .mockResolvedValueOnce(fakePdf(2))
      .mockRejectedValueOnce(new Error("Invalid PDF structure"));
    const store = useDocumentStore();

    await store.openPdf("/docs/good.pdf");
    await store.openPdf("/docs/broken.pdf");

    expect(store.fileName).toBe("good.pdf");
    expect(store.pages).toHaveLength(2);
    expect(store.error).toEqual({ key: "errors.openFailed", name: "broken.pdf" });
    expect(store.openingName).toBeNull();
    expect(releaseSource).not.toHaveBeenCalled();
  });

  it("reports an error when the file cannot be read", async () => {
    vi.mocked(readFile).mockRejectedValue("C:\\missing.pdf: not found");
    const store = useDocumentStore();

    await store.openPdf("C:\\missing.pdf");

    expect(store.pages).toEqual([]);
    expect(store.error).toEqual({ key: "errors.openFailed", name: "missing.pdf" });
  });

  it("lets the latest open win when two files are opened at once", async () => {
    let finishSlow!: (pdf: LoadedPdf) => void;
    const slowPdf = fakePdf(9);
    vi.mocked(loadPdf)
      .mockReturnValueOnce(new Promise((resolve) => (finishSlow = resolve)))
      .mockResolvedValueOnce(fakePdf(4));
    const store = useDocumentStore();

    const slowOpen = store.openPdf("/docs/slow.pdf");
    await store.openPdf("/docs/fast.pdf");
    finishSlow(slowPdf);
    await slowOpen;

    expect(store.fileName).toBe("fast.pdf");
    expect(store.pages).toHaveLength(4);
    expect(closePdf).toHaveBeenCalledExactlyOnceWith(slowPdf.doc);
  });

  it("opens the first PDF among dropped files", async () => {
    vi.mocked(loadPdf).mockResolvedValue(fakePdf(1));
    const store = useDocumentStore();

    await store.openDropped(["/docs/photo.png", "/docs/a.pdf", "/docs/b.pdf"]);

    expect(readFile).toHaveBeenCalledExactlyOnceWith("/docs/a.pdf");
    expect(store.fileName).toBe("a.pdf");
  });

  it("reports an error when no dropped file is a PDF, and can clear it", async () => {
    const store = useDocumentStore();

    await store.openDropped(["/docs/photo.png"]);

    expect(readFile).not.toHaveBeenCalled();
    expect(store.error).toEqual({ key: "errors.notPdf" });

    store.clearError();
    expect(store.error).toBeNull();
  });
});

/** Opens a fake document and returns the store plus helpers that speak in 1-based page numbers. */
async function openDocument(pageCount: number) {
  vi.mocked(loadPdf).mockResolvedValue(fakePdf(pageCount));
  const store = useDocumentStore();
  await store.openPdf("/docs/report.pdf");
  const keys = store.pages.map(pageKey);

  return {
    store,
    /** Key of the page that was originally number `n`. */
    key: (n: number) => keys[n - 1],
    /** Original numbers of the selected pages, in document order. */
    selected: () => keys.flatMap((key, index) => (store.isSelected(key) ? [index + 1] : [])),
    /** Original numbers of the pages now in the document, in order. */
    order: () => store.pages.map((page) => page.pageIndex + 1),
    rotations: () => store.pages.map((page) => page.rotation),
  };
}

describe("selection", () => {
  it("selects a single page on a plain click", async () => {
    const { store, key, selected } = await openDocument(5);

    store.clickPage(key(2));
    store.clickPage(key(4));

    expect(selected()).toEqual([4]);
    expect(store.selectedCount).toBe(1);
  });

  it("adds and removes pages with a toggle (Ctrl) click", async () => {
    const { store, key, selected } = await openDocument(5);

    store.clickPage(key(2));
    store.clickPage(key(4), { toggle: true });
    store.clickPage(key(5), { toggle: true });
    expect(selected()).toEqual([2, 4, 5]);

    store.clickPage(key(4), { toggle: true });
    expect(selected()).toEqual([2, 5]);
  });

  it("selects a range from the anchor with a range (Shift) click, in either direction", async () => {
    const { store, key, selected } = await openDocument(8);

    store.clickPage(key(4));
    store.clickPage(key(7), { range: true });
    expect(selected()).toEqual([4, 5, 6, 7]);

    // The anchor is still page 4, so the range is redrawn, not extended.
    store.clickPage(key(2), { range: true });
    expect(selected()).toEqual([2, 3, 4]);
  });

  it("uses the last toggled page as the anchor for a range", async () => {
    const { store, key, selected } = await openDocument(8);

    store.clickPage(key(1));
    store.clickPage(key(5), { toggle: true });
    store.clickPage(key(7), { range: true });

    expect(selected()).toEqual([5, 6, 7]);
  });

  it("treats a range click without an anchor as a plain click", async () => {
    const { store, key, selected } = await openDocument(5);

    store.clickPage(key(3), { range: true });
    expect(selected()).toEqual([3]);

    store.clickPage(key(5), { range: true });
    expect(selected()).toEqual([3, 4, 5]);
  });

  it("selects all pages and clears the selection", async () => {
    const { store, selected } = await openDocument(4);

    store.selectAll();
    expect(selected()).toEqual([1, 2, 3, 4]);

    store.clearSelection();
    expect(selected()).toEqual([]);
  });

  it("ignores a click on a page that is not in the document", async () => {
    const { store, selected } = await openDocument(3);

    store.clickPage("unknown:0");

    expect(selected()).toEqual([]);
  });

  it("is cleared when another document is opened", async () => {
    const { store } = await openDocument(3);
    store.selectAll();

    await store.openPdf("/docs/other.pdf");

    expect(store.selectedCount).toBe(0);
  });
});

describe("delete", () => {
  it("removes the selected pages, keeps the order of the rest and clears the selection", async () => {
    const { store, key, order } = await openDocument(6);
    store.clickPage(key(2));
    store.clickPage(key(5), { toggle: true });

    store.deleteSelected();

    expect(order()).toEqual([1, 3, 4, 6]);
    expect(store.selectedCount).toBe(0);
    expect(store.dirty).toBe(true);
  });

  it("does nothing without a selection", async () => {
    const { store, order } = await openDocument(3);

    store.deleteSelected();

    expect(order()).toEqual([1, 2, 3]);
    expect(store.canUndo).toBe(false);
    expect(store.dirty).toBe(false);
  });

  it("can remove every page and keeps the document open", async () => {
    const { store, order } = await openDocument(3);
    store.selectAll();

    store.deleteSelected();

    expect(order()).toEqual([]);
    expect(store.hasDocument).toBe(true);
    expect(store.sources.size).toBe(1);
  });

  it("does not use a range anchor that was deleted", async () => {
    const { store, key, order } = await openDocument(6);
    store.clickPage(key(2));
    store.deleteSelected();

    store.clickPage(key(5), { range: true });

    expect(store.selectedCount).toBe(1);
    expect(order()).toEqual([1, 3, 4, 5, 6]);
  });
});

describe("rotate", () => {
  it("rotates only the selected pages and keeps them selected", async () => {
    const { store, key, rotations, selected } = await openDocument(4);
    store.clickPage(key(2));
    store.clickPage(key(3), { toggle: true });

    store.rotateSelected("right");

    expect(rotations()).toEqual([0, 90, 90, 0]);
    expect(selected()).toEqual([2, 3]);
    expect(store.dirty).toBe(true);
  });

  it("wraps around in both directions", async () => {
    const { store, key, rotations } = await openDocument(1);
    store.clickPage(key(1));

    store.rotateSelected("left");
    expect(rotations()).toEqual([270]);

    store.rotateSelected("right");
    expect(rotations()).toEqual([0]);

    for (let turn = 0; turn < 4; turn++) store.rotateSelected("right");
    expect(rotations()).toEqual([0]);
  });

  it("does nothing without a selection", async () => {
    const { store, rotations } = await openDocument(2);

    store.rotateSelected("right");

    expect(rotations()).toEqual([0, 0]);
    expect(store.canUndo).toBe(false);
  });

  it("does not modify the PageRef objects of earlier states", async () => {
    const { store, key } = await openDocument(2);
    const before = store.pages;
    const firstPage = before[0];
    store.clickPage(key(1));

    store.rotateSelected("right");

    expect(firstPage.rotation).toBe(0);
    expect(store.pages).not.toBe(before);
    // Untouched pages are shared between states, not copied.
    expect(store.pages[1]).toBe(before[1]);
  });
});

describe("undo and redo", () => {
  it("steps back and forward through edits", async () => {
    const { store, key, order, rotations } = await openDocument(4);
    store.clickPage(key(1));
    store.rotateSelected("right");
    store.clickPage(key(3));
    store.deleteSelected();
    expect(order()).toEqual([1, 2, 4]);

    store.undo();
    expect(order()).toEqual([1, 2, 3, 4]);
    expect(rotations()).toEqual([90, 0, 0, 0]);

    store.undo();
    expect(rotations()).toEqual([0, 0, 0, 0]);
    expect(store.canUndo).toBe(false);

    store.redo();
    store.redo();
    expect(order()).toEqual([1, 2, 4]);
    expect(rotations()).toEqual([90, 0, 0]);
    expect(store.canRedo).toBe(false);
  });

  it("does nothing when there is nothing to undo or redo", async () => {
    const { store, order } = await openDocument(2);

    store.undo();
    store.redo();

    expect(order()).toEqual([1, 2]);
  });

  it("drops the redo steps when a new edit is made", async () => {
    const { store, key, order } = await openDocument(4);
    store.clickPage(key(1));
    store.deleteSelected();
    store.undo();
    expect(store.canRedo).toBe(true);

    store.clickPage(key(4));
    store.deleteSelected();

    expect(store.canRedo).toBe(false);
    store.redo();
    expect(order()).toEqual([1, 2, 3]);
  });

  it("is clean again after undoing every edit, and dirty after redo", async () => {
    const { store, key } = await openDocument(3);
    store.clickPage(key(2));
    store.rotateSelected("left");
    store.deleteSelected();
    expect(store.dirty).toBe(true);

    store.undo();
    store.undo();
    expect(store.dirty).toBe(false);

    store.redo();
    expect(store.dirty).toBe(true);
  });

  it("keeps the selection across undo but drops pages that no longer exist", async () => {
    const { store, key, selected } = await openDocument(4);
    store.clickPage(key(2));
    store.rotateSelected("right");
    store.undo();
    expect(selected()).toEqual([2]);

    store.deleteSelected();
    store.undo();
    store.clickPage(key(2));
    store.clickPage(key(3), { toggle: true });
    store.redo();

    expect(selected()).toEqual([3]);
  });

  it(`remembers at most ${HISTORY_LIMIT} steps`, async () => {
    const { store, key, rotations } = await openDocument(1);
    store.clickPage(key(1));
    // One more quarter turn than the limit: the first step is forgotten.
    for (let step = 0; step < HISTORY_LIMIT + 1; step++) store.rotateSelected("right");

    let undone = 0;
    while (store.canUndo) {
      store.undo();
      undone++;
    }

    expect(undone).toBe(HISTORY_LIMIT);
    expect(rotations()).toEqual([90]);
    expect(store.dirty).toBe(true);
  });

  it("starts with an empty history for each opened document", async () => {
    const { store, key } = await openDocument(3);
    store.clickPage(key(1));
    store.deleteSelected();
    store.undo();

    await store.openPdf("/docs/other.pdf");

    expect(store.canUndo).toBe(false);
    expect(store.canRedo).toBe(false);
    expect(store.dirty).toBe(false);
  });
});
