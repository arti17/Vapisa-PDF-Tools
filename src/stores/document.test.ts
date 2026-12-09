import { createPinia, setActivePinia } from "pinia";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { readFile, writeFile } from "../ipc";
import { A4_PORTRAIT, blankPdf } from "../pdf/blank";
import { buildPdf, ProtectedPdfError } from "../pdf/build";
import { imageToPdf } from "../pdf/images";
import { FileProblemError } from "../pdf/errors";
import { loadPdf, pageSizeOf, releaseSource, type LoadedPdf } from "../pdf/render";
import { pageKey } from "../pdf/types";
import {
  baseName,
  folderOf,
  HISTORY_LIMIT,
  isPdfPath,
  joinPath,
  siblingPath,
  useDocumentStore,
} from "./document";

// The store is tested without Tauri and without pdf.js.
vi.mock("../ipc", () => ({ readFile: vi.fn(), writeFile: vi.fn() }));
// buildPdf is replaced, but the error class it throws stays the real one.
vi.mock("../pdf/build", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../pdf/build")>()),
  buildPdf: vi.fn(),
}));
// Image conversion is replaced; recognizing images by extension stays real.
vi.mock("../pdf/images", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../pdf/images")>()),
  imageToPdf: vi.fn(),
}));
vi.mock("../pdf/render", () => ({
  loadPdf: vi.fn(),
  pageSizeOf: vi.fn(),
  releaseSource: vi.fn(),
}));
// pdf-lib is exercised in blank.test.ts; here a blank page is just some bytes.
vi.mock("../pdf/blank", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../pdf/blank")>()),
  blankPdf: vi.fn(),
}));

/** What the mocked blankPdf returns. */
const BLANK_PDF = new ArrayBuffer(24);

/** What the mocked imageToPdf returns: stands for the one-page PDF made from an image. */
const IMAGE_PDF = new ArrayBuffer(16);

/** What the mocked buildPdf returns. */
const BUILT_PDF = new Uint8Array([37, 80, 68, 70]);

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
  // One page unless a test says otherwise.
  vi.mocked(loadPdf)
    .mockReset()
    .mockImplementation(async () => fakePdf(1));
  vi.mocked(releaseSource).mockReset();
  vi.mocked(pageSizeOf).mockReset().mockResolvedValue({ width: 400, height: 300 });
  vi.mocked(blankPdf).mockReset().mockResolvedValue(BLANK_PDF);
  vi.mocked(writeFile).mockReset().mockResolvedValue();
  vi.mocked(buildPdf).mockReset().mockResolvedValue(BUILT_PDF);
  vi.mocked(imageToPdf).mockReset().mockResolvedValue(IMAGE_PDF);
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("baseName", () => {
  it("handles Windows and POSIX paths", () => {
    expect(baseName("C:\\Users\\me\\Report 2026.pdf")).toBe("Report 2026.pdf");
    expect(baseName("/Users/me/report.pdf")).toBe("report.pdf");
    expect(baseName("report.pdf")).toBe("report.pdf");
  });
});

describe("siblingPath", () => {
  it("replaces the file name and keeps the folder", () => {
    expect(siblingPath("C:\\docs\\report.pdf", "part.pdf")).toBe("C:\\docs\\part.pdf");
    expect(siblingPath("/docs/report.pdf", "part.pdf")).toBe("/docs/part.pdf");
    expect(siblingPath("report.pdf", "part.pdf")).toBe("part.pdf");
  });
});

describe("folderOf", () => {
  it("returns the folder without the trailing separator", () => {
    expect(folderOf("C:\\docs\\report.pdf")).toBe("C:\\docs");
    expect(folderOf("/docs/report.pdf")).toBe("/docs");
  });

  it("returns nothing for a bare file name or an empty path", () => {
    expect(folderOf("report.pdf")).toBe("");
    expect(folderOf("")).toBe("");
  });
});

describe("joinPath", () => {
  it("joins with the separator the folder uses", () => {
    expect(joinPath("C:\\out", "a.pdf")).toBe("C:\\out\\a.pdf");
    expect(joinPath("/home/out", "a.pdf")).toBe("/home/out/a.pdf");
  });

  it("does not double a separator the folder already ends with", () => {
    expect(joinPath("C:\\", "a.pdf")).toBe("C:\\a.pdf");
    expect(joinPath("/home/out/", "a.pdf")).toBe("/home/out/a.pdf");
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
    expect(store.errors).toEqual([]);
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
      .mockRejectedValueOnce(new FileProblemError("damaged"));
    const store = useDocumentStore();

    await store.openPdf("/docs/good.pdf");
    await store.openPdf("/docs/broken.pdf");

    expect(store.fileName).toBe("good.pdf");
    expect(store.pages).toHaveLength(2);
    expect(store.errors).toEqual([{ key: "errors.file.damaged", name: "broken.pdf" }]);
    expect(store.openingName).toBeNull();
    expect(releaseSource).not.toHaveBeenCalled();
  });

  it("reports an error when the file cannot be read", async () => {
    vi.mocked(readFile).mockRejectedValue("C:\\missing.pdf: not found");
    const store = useDocumentStore();

    await store.openPdf("C:\\missing.pdf");

    expect(store.pages).toEqual([]);
    expect(store.errors).toEqual([{ key: "errors.file.unreadable", name: "missing.pdf" }]);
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
    // The document that lost the race is released, not left open.
    expect(releaseSource).toHaveBeenCalledWith(expect.objectContaining({ pdfjsDoc: slowPdf.doc }));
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
  it("focuses the page clicked last, also at the far end of a range", async () => {
    const { store, key } = await openDocument(8);
    expect(store.focusedKey).toBeNull();

    store.clickPage(key(3));
    expect(store.focusedKey).toBe(key(3));

    store.clickPage(key(6), { range: true });
    expect(store.focusedKey).toBe(key(6));
  });

  it("focuses the first selected page when the last clicked one is not selected", async () => {
    const { store, key } = await openDocument(8);

    store.clickPage(key(2));
    store.clickPage(key(5), { toggle: true });
    // Ctrl+click on a selected page takes it out of the selection.
    store.clickPage(key(5), { toggle: true });
    expect(store.focusedKey).toBe(key(2));

    store.selectAll();
    store.deleteSelected();
    expect(store.focusedKey).toBeNull();
  });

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

describe("save", () => {
  it("builds the current pages and writes them over the open file", async () => {
    const { store, key } = await openDocument(4);
    store.clickPage(key(2));
    store.deleteSelected();
    const pagesAtSave = store.pages;

    await expect(store.save()).resolves.toBe(true);

    expect(buildPdf).toHaveBeenCalledExactlyOnceWith(pagesAtSave, store.sources);
    expect(writeFile).toHaveBeenCalledExactlyOnceWith("/docs/report.pdf", BUILT_PDF);
    expect(store.dirty).toBe(false);
    expect(store.savingName).toBeNull();
  });

  it("does nothing when there are no changes", async () => {
    const { store } = await openDocument(3);

    await expect(store.save()).resolves.toBe(false);

    expect(writeFile).not.toHaveBeenCalled();
  });

  it("cannot save a document with no pages", async () => {
    const { store } = await openDocument(2);
    store.selectAll();
    store.deleteSelected();

    expect(store.canSave).toBe(false);
    expect(store.canSaveAs).toBe(false);
    await expect(store.save()).resolves.toBe(false);
    await expect(store.saveAs("/docs/empty.pdf")).resolves.toBe(false);
    expect(writeFile).not.toHaveBeenCalled();
  });

  it("keeps the undo history, and undoing after a save makes the document dirty again", async () => {
    const { store, key, order } = await openDocument(3);
    store.clickPage(key(1));
    store.deleteSelected();
    await store.save();

    store.undo();

    expect(order()).toEqual([1, 2, 3]);
    expect(store.dirty).toBe(true);
    store.redo();
    expect(store.dirty).toBe(false);
  });

  it("stays dirty and reports an error when writing fails", async () => {
    vi.mocked(writeFile).mockRejectedValue("/docs/report.pdf: Access is denied");
    const { store, key } = await openDocument(3);
    store.clickPage(key(1));
    store.deleteSelected();

    await expect(store.save()).resolves.toBe(false);

    expect(store.dirty).toBe(true);
    expect(store.errors).toEqual([{ key: "errors.saveFailed", name: "report.pdf" }]);
    expect(store.savingName).toBeNull();
  });

  it("reports a protected PDF with its own error", async () => {
    vi.mocked(buildPdf).mockRejectedValue(new ProtectedPdfError());
    const { store, key } = await openDocument(3);
    store.clickPage(key(1));
    store.rotateSelected("right");

    await expect(store.save()).resolves.toBe(false);

    expect(store.errors).toEqual([{ key: "errors.saveProtected" }]);
    expect(writeFile).not.toHaveBeenCalled();
  });

  it("treats an edit made while the file is being written as unsaved", async () => {
    let finishWrite!: () => void;
    vi.mocked(writeFile).mockReturnValue(new Promise((resolve) => (finishWrite = resolve)));
    const { store, key } = await openDocument(4);
    store.clickPage(key(1));
    store.deleteSelected();

    const saving = store.save();
    store.clickPage(key(2));
    store.deleteSelected();
    finishWrite();
    await saving;

    expect(store.dirty).toBe(true);
    store.undo();
    expect(store.dirty).toBe(false);
  });

  it("ignores a second save while one is running", async () => {
    let finishWrite!: () => void;
    vi.mocked(writeFile).mockReturnValue(new Promise((resolve) => (finishWrite = resolve)));
    const { store, key } = await openDocument(3);
    store.clickPage(key(1));
    store.deleteSelected();

    const first = store.save();
    expect(store.savingName).toBe("report.pdf");
    await expect(store.save()).resolves.toBe(false);
    finishWrite();

    await expect(first).resolves.toBe(true);
    expect(writeFile).toHaveBeenCalledTimes(1);
  });
});

describe("save as", () => {
  it("writes to the new path and makes it the document's file", async () => {
    const { store } = await openDocument(3);

    await expect(store.saveAs("C:\\out\\copy.pdf")).resolves.toBe(true);

    expect(writeFile).toHaveBeenCalledExactlyOnceWith("C:\\out\\copy.pdf", BUILT_PDF);
    expect(store.filePath).toBe("C:\\out\\copy.pdf");
    expect(store.fileName).toBe("copy.pdf");
    expect(store.dirty).toBe(false);
  });

  it("keeps the old file when writing fails", async () => {
    vi.mocked(writeFile).mockRejectedValue("disk full");
    const { store } = await openDocument(3);

    await expect(store.saveAs("/out/copy.pdf")).resolves.toBe(false);

    expect(store.filePath).toBe("/docs/report.pdf");
    expect(store.errors).toEqual([{ key: "errors.saveFailed", name: "copy.pdf" }]);
  });
});

describe("extract", () => {
  it("writes the selected pages in document order and leaves the document as it was", async () => {
    const { store, key, order } = await openDocument(5);
    // Selected out of order on purpose.
    store.clickPage(key(4));
    store.clickPage(key(2), { toggle: true });
    const [source] = store.sources.values();

    await expect(store.extractSelected("/out/part.pdf")).resolves.toBe(true);

    expect(buildPdf).toHaveBeenCalledExactlyOnceWith(
      [
        { sourceId: source.id, pageIndex: 1, rotation: 0 },
        { sourceId: source.id, pageIndex: 3, rotation: 0 },
      ],
      store.sources,
    );
    expect(writeFile).toHaveBeenCalledExactlyOnceWith("/out/part.pdf", BUILT_PDF);
    expect(order()).toEqual([1, 2, 3, 4, 5]);
    expect(store.filePath).toBe("/docs/report.pdf");
    expect(store.dirty).toBe(false);
    expect(store.selectedCount).toBe(2);
  });

  it("does not mark unsaved edits as saved", async () => {
    const { store, key } = await openDocument(4);
    store.clickPage(key(1));
    store.rotateSelected("right");

    await store.extractSelected("/out/part.pdf");

    expect(store.dirty).toBe(true);
  });

  it("does nothing without a selection", async () => {
    const { store } = await openDocument(3);

    await expect(store.extractSelected("/out/part.pdf")).resolves.toBe(false);

    expect(writeFile).not.toHaveBeenCalled();
  });
});

/** Describes the pages as "file name:page number", e.g. "b.pdf:2", in document order. */
function describePages(store: ReturnType<typeof useDocumentStore>): string[] {
  return store.pages.map(
    (page) => `${baseName(store.sources.get(page.sourceId)!.path)}:${page.pageIndex + 1}`,
  );
}

/** Makes loadPdf report a page count that depends on which file was read last. */
function pageCountsByFile(counts: Record<string, number>): void {
  let lastRead = "";
  vi.mocked(readFile).mockImplementation(async (path) => {
    lastRead = baseName(path);
    return new ArrayBuffer(8);
  });
  vi.mocked(loadPdf).mockImplementation(async () => fakePdf(counts[lastRead] ?? 1));
}

describe("add files", () => {
  it("appends the pages of a PDF at the end when nothing is selected", async () => {
    pageCountsByFile({ "report.pdf": 3, "extra.pdf": 2 });
    const store = useDocumentStore();
    await store.openPdf("/docs/report.pdf");

    await store.addFiles(["/docs/extra.pdf"]);

    expect(describePages(store)).toEqual([
      "report.pdf:1",
      "report.pdf:2",
      "report.pdf:3",
      "extra.pdf:1",
      "extra.pdf:2",
    ]);
    expect(store.sources.size).toBe(2);
    expect(store.filePath).toBe("/docs/report.pdf");
    expect(store.dirty).toBe(true);
  });

  it("inserts after the last selected page and selects what was added", async () => {
    pageCountsByFile({ "report.pdf": 4, "extra.pdf": 2 });
    const store = useDocumentStore();
    await store.openPdf("/docs/report.pdf");
    store.clickPage(pageKey(store.pages[2]));
    store.clickPage(pageKey(store.pages[0]), { toggle: true });

    await store.addFiles(["/docs/extra.pdf"]);

    expect(describePages(store)).toEqual([
      "report.pdf:1",
      "report.pdf:2",
      "report.pdf:3",
      "extra.pdf:1",
      "extra.pdf:2",
      "report.pdf:4",
    ]);
    expect(store.selectedPages.map((page) => page.pageIndex)).toEqual([0, 1]);
    expect(store.selectedCount).toBe(2);
  });

  it("adds several files in file-name order, with numbers compared as numbers", async () => {
    const store = useDocumentStore();
    await store.openPdf("/docs/report.pdf");

    await store.addFiles(["/in/scan10.pdf", "/in/Scan2.pdf", "/other/scan1.pdf"]);

    expect(describePages(store)).toEqual([
      "report.pdf:1",
      "scan1.pdf:1",
      "Scan2.pdf:1",
      "scan10.pdf:1",
    ]);
  });

  it("converts images to one-page PDFs and keeps those bytes as the source", async () => {
    const store = useDocumentStore();
    await store.openPdf("/docs/report.pdf");
    const photoBytes = new ArrayBuffer(32);
    vi.mocked(readFile).mockResolvedValue(photoBytes);

    await store.addFiles(["/in/photo.JPG", "/in/scan.png"]);

    expect(imageToPdf).toHaveBeenNthCalledWith(1, photoBytes, "jpeg");
    expect(imageToPdf).toHaveBeenNthCalledWith(2, photoBytes, "png");
    expect(loadPdf).toHaveBeenLastCalledWith(IMAGE_PDF);
    const [, photo, scan] = store.sources.values();
    expect(photo).toMatchObject({ kind: "image", path: "/in/photo.JPG", bytes: IMAGE_PDF });
    expect(scan).toMatchObject({ kind: "image", path: "/in/scan.png" });
    expect(describePages(store)).toEqual(["report.pdf:1", "photo.JPG:1", "scan.png:1"]);
  });

  it("starts a new unnamed document when nothing is open", async () => {
    const store = useDocumentStore();
    expect(store.hasDocument).toBe(false);

    await store.addFiles(["/in/b.png", "/in/a.png"]);

    expect(describePages(store)).toEqual(["a.png:1", "b.png:1"]);
    expect(store.hasDocument).toBe(true);
    expect(store.filePath).toBeNull();
    expect(store.fileName).toBeNull();
    expect(store.dirty).toBe(true);
    expect(store.canSaveAs).toBe(true);
    // There is no file to save over yet.
    await expect(store.save()).resolves.toBe(false);
  });

  it("skips files it cannot add, reports them and adds the rest", async () => {
    pageCountsByFile({ "report.pdf": 1, "good.pdf": 1 });
    vi.mocked(imageToPdf).mockRejectedValue(new Error("not a PNG"));
    const store = useDocumentStore();
    await store.openPdf("/docs/report.pdf");

    await store.addFiles(["/in/photo.heic", "/in/good.pdf", "/in/broken.png"]);

    expect(describePages(store)).toEqual(["report.pdf:1", "good.pdf:1"]);
    // One entry per file, each with its own reason, in file-name order.
    expect(store.errors).toEqual([
      { key: "errors.file.damagedImage", name: "broken.png" },
      { key: "errors.file.unsupported", name: "photo.heic" },
    ]);
    // The unsupported file was not even read.
    expect(readFile).not.toHaveBeenCalledWith("/in/photo.heic");
  });

  it("changes nothing when no file could be added", async () => {
    const { store } = await openDocument(2);

    await store.addFiles(["/in/notes.txt"]);
    await store.addFiles([]);

    expect(store.pages).toHaveLength(2);
    expect(store.canUndo).toBe(false);
    expect(store.dirty).toBe(false);
    expect(store.errors).toEqual([{ key: "errors.file.unsupported", name: "notes.txt" }]);
  });

  it("is one undo step, and redo brings the pages back", async () => {
    pageCountsByFile({ "report.pdf": 2, "extra.pdf": 3 });
    const store = useDocumentStore();
    await store.openPdf("/docs/report.pdf");
    await store.addFiles(["/docs/extra.pdf"]);

    store.undo();
    expect(describePages(store)).toEqual(["report.pdf:1", "report.pdf:2"]);
    expect(store.selectedCount).toBe(0);
    expect(store.dirty).toBe(false);

    store.redo();
    expect(store.pages).toHaveLength(5);
  });

  it("gives pages of the same file added twice different keys", async () => {
    const store = useDocumentStore();
    await store.openPdf("/docs/report.pdf");

    await store.addFiles(["/docs/report.pdf"]);

    expect(new Set(store.pages.map(pageKey)).size).toBe(2);
  });

  it("drops the loaded files if another document was opened meanwhile", async () => {
    let finishRead!: (bytes: ArrayBuffer) => void;
    const store = useDocumentStore();
    vi.mocked(loadPdf).mockResolvedValue(fakePdf(1));
    await store.openPdf("/docs/first.pdf");
    vi.mocked(readFile).mockReturnValueOnce(new Promise((resolve) => (finishRead = resolve)));

    const adding = store.addFiles(["/in/slow.pdf"]);
    await store.openPdf("/docs/second.pdf");
    finishRead(new ArrayBuffer(8));
    await adding;

    expect(describePages(store)).toEqual(["second.pdf:1"]);
    expect(store.sources.size).toBe(1);
    expect(store.canUndo).toBe(false);
    // first.pdf was released by the open, slow.pdf by the abandoned add.
    expect(releaseSource).toHaveBeenCalledTimes(2);
  });
});

describe("blank page", () => {
  it("goes after the last selected page, sized like it, and becomes the selection", async () => {
    const { store, key } = await openDocument(4);
    const original = store.pages;
    const sourceCount = store.sources.size;
    store.clickPage(key(1));
    store.clickPage(key(2), { toggle: true });
    vi.mocked(loadPdf).mockResolvedValue(fakePdf(1));

    await store.insertBlankPage();

    expect(store.pages).toHaveLength(5);
    expect(store.sources.size).toBe(sourceCount + 1);
    const blank = store.pages[2];
    expect(store.pages.filter((page) => page !== blank)).toEqual(original);
    expect(store.sources.get(blank.sourceId)?.bytes).toBe(BLANK_PDF);
    // Sized like page 2, the page before it.
    expect(vi.mocked(pageSizeOf).mock.calls[0][1]).toBe(store.pages[1]);
    expect(blankPdf).toHaveBeenCalledWith({ width: 400, height: 300 });
    expect(store.selectedKeys).toEqual(new Set([pageKey(blank)]));
    expect(store.focusedKey).toBe(pageKey(blank));
    expect(store.dirty).toBe(true);
  });

  it("goes at the end when nothing is selected", async () => {
    const { store } = await openDocument(3);
    const last = store.pages[2];
    vi.mocked(loadPdf).mockResolvedValue(fakePdf(1));

    await store.insertBlankPage();

    expect(store.pages).toHaveLength(4);
    expect(store.pages[2]).toBe(last);
    expect(vi.mocked(pageSizeOf).mock.calls[0][1]).toBe(last);
  });

  it("is undone and redone as one step", async () => {
    const { store } = await openDocument(3);
    vi.mocked(loadPdf).mockResolvedValue(fakePdf(1));
    await store.insertBlankPage();

    store.undo();
    expect(store.pages).toHaveLength(3);
    expect(store.dirty).toBe(false);
    expect(store.selectedCount).toBe(0);

    store.redo();
    expect(store.pages).toHaveLength(4);
  });

  it("gives each blank page its own key, so two can be selected apart", async () => {
    const { store } = await openDocument(1);
    vi.mocked(loadPdf).mockResolvedValue(fakePdf(1));

    await store.insertBlankPage();
    await store.insertBlankPage();

    expect(new Set(store.pages.map(pageKey)).size).toBe(3);
  });

  it("starts a new A4 document when nothing is open", async () => {
    const store = useDocumentStore();
    vi.mocked(loadPdf).mockResolvedValue(fakePdf(1));

    await store.insertBlankPage();

    expect(blankPdf).toHaveBeenCalledWith(A4_PORTRAIT);
    expect(pageSizeOf).not.toHaveBeenCalled();
    expect(store.hasDocument).toBe(true);
    expect(store.fileName).toBeNull();
    expect(store.pages).toHaveLength(1);
  });

  it("reports a failure and leaves the document alone", async () => {
    const { store } = await openDocument(3);
    vi.mocked(blankPdf).mockRejectedValue(new Error("out of memory"));
    vi.spyOn(console, "error").mockImplementation(() => {});

    await store.insertBlankPage();

    expect(store.pages).toHaveLength(3);
    expect(store.dirty).toBe(false);
    expect(store.errors).toEqual([{ key: "errors.blankFailed" }]);
  });

  it("is dropped if another document is opened while it is being made", async () => {
    const { store } = await openDocument(3);
    let finish!: (bytes: ArrayBuffer) => void;
    vi.mocked(blankPdf).mockReturnValue(new Promise((resolve) => (finish = resolve)));

    const inserting = store.insertBlankPage();
    vi.mocked(loadPdf).mockResolvedValue(fakePdf(2));
    await store.openPdf("/docs/other.pdf");
    finish(BLANK_PDF);
    await inserting;

    expect(store.fileName).toBe("other.pdf");
    expect(store.pages).toHaveLength(2);
  });
});

describe("move pages", () => {
  /** Simulates dragging original page `page` so that it lands at 1-based position `position`. */
  async function setupMove(pageCount: number) {
    const document = await openDocument(pageCount);
    return {
      ...document,
      drag: (page: number, position: number) =>
        document.store.movePage(document.key(page), position - 1),
    };
  }

  it("moves a single page forward and backward", async () => {
    const { drag, order } = await setupMove(5);

    drag(2, 4);
    expect(order()).toEqual([1, 3, 4, 2, 5]);

    drag(5, 1);
    expect(order()).toEqual([5, 1, 3, 4, 2]);
  });

  it("moves only the dragged page when it is the only one selected", async () => {
    const { store, key, drag, order } = await setupMove(4);
    store.clickPage(key(3));

    drag(3, 1);

    expect(order()).toEqual([3, 1, 2, 4]);
  });

  it("moves the whole selection as a block, in its original order", async () => {
    const { store, key, drag, order, selected } = await setupMove(8);
    store.clickPage(key(2));
    store.clickPage(key(5), { toggle: true });
    store.clickPage(key(7), { toggle: true });

    // Page 5 is dropped between 3 and 4.
    drag(5, 4);

    expect(order()).toEqual([1, 3, 2, 5, 7, 4, 6, 8]);
    expect(selected()).toEqual([2, 5, 7]);
  });

  it("can move a selection to the start and to the end", async () => {
    const { store, key, drag, order } = await setupMove(6);
    store.clickPage(key(3));
    store.clickPage(key(4), { toggle: true });

    drag(4, 1);
    expect(order()).toEqual([3, 4, 1, 2, 5, 6]);

    drag(3, 6);
    expect(order()).toEqual([1, 2, 5, 6, 3, 4]);
  });

  it("gathers scattered selected pages around the dragged one", async () => {
    const { store, key, drag, order } = await setupMove(6);
    store.clickPage(key(1));
    store.clickPage(key(6), { toggle: true });

    // Page 6 is dropped right after page 3.
    drag(6, 4);

    expect(order()).toEqual([2, 3, 1, 6, 4, 5]);
  });

  it("is one undo step and makes the document dirty", async () => {
    const { store, key, drag, order } = await setupMove(5);
    store.clickPage(key(1));
    store.clickPage(key(2), { toggle: true });

    drag(1, 5);
    expect(order()).toEqual([3, 4, 5, 1, 2]);
    expect(store.dirty).toBe(true);

    store.undo();
    expect(order()).toEqual([1, 2, 3, 4, 5]);
    expect(store.canUndo).toBe(false);
  });

  it("does nothing when the order does not change", async () => {
    const { store, key, drag, order } = await setupMove(5);
    store.clickPage(key(2));
    store.clickPage(key(3), { toggle: true });

    // Dropped back in place, and a block dragged within itself.
    drag(1, 1);
    drag(2, 3);

    expect(order()).toEqual([1, 2, 3, 4, 5]);
    expect(store.canUndo).toBe(false);
    expect(store.dirty).toBe(false);
  });

  it("ignores unknown pages and positions outside the document", async () => {
    const { store, drag, order } = await setupMove(3);

    store.movePage("unknown:0", 1);
    drag(1, 0);
    drag(1, 4);

    expect(order()).toEqual([1, 2, 3]);
    expect(store.canUndo).toBe(false);
  });

  it("keeps rotation with the page", async () => {
    const { store, key, drag, rotations } = await setupMove(3);
    store.clickPage(key(1));
    store.rotateSelected("right");

    drag(1, 3);

    expect(rotations()).toEqual([0, 0, 90]);
  });
});

describe("new document from files", () => {
  it("replaces the open document with an unnamed one, in file-name order", async () => {
    pageCountsByFile({ "report.pdf": 3, "a.pdf": 2 });
    const store = useDocumentStore();
    await store.openPdf("/docs/report.pdf");
    const [oldSource] = store.sources.values();
    store.selectAll();

    await store.newFromFiles(["/in/b.png", "/in/a.pdf"]);

    expect(describePages(store)).toEqual(["a.pdf:1", "a.pdf:2", "b.png:1"]);
    expect(store.sources.size).toBe(2);
    expect(store.filePath).toBeNull();
    expect(store.hasDocument).toBe(true);
    expect(store.dirty).toBe(true);
    expect(store.canUndo).toBe(false);
    expect(store.selectedCount).toBe(0);
    expect(releaseSource).toHaveBeenCalledExactlyOnceWith(oldSource);
  });

  it("works with nothing open", async () => {
    const store = useDocumentStore();

    await store.newFromFiles(["/in/scan.jpg"]);

    expect(describePages(store)).toEqual(["scan.jpg:1"]);
    expect(store.dirty).toBe(true);
  });

  it("keeps the current document when none of the files can be loaded", async () => {
    const { store, order } = await openDocument(3);

    await store.newFromFiles(["/in/notes.txt"]);
    await store.newFromFiles([]);

    expect(order()).toEqual([1, 2, 3]);
    expect(store.filePath).toBe("/docs/report.pdf");
    expect(store.dirty).toBe(false);
    expect(store.errors).toEqual([{ key: "errors.file.unsupported", name: "notes.txt" }]);
    expect(releaseSource).not.toHaveBeenCalled();
  });

  it("skips files that cannot be loaded and reports them", async () => {
    const store = useDocumentStore();

    await store.newFromFiles(["/in/photo.heic", "/in/a.pdf"]);

    expect(describePages(store)).toEqual(["a.pdf:1"]);
    expect(store.errors).toEqual([{ key: "errors.file.unsupported", name: "photo.heic" }]);
  });

  it("gives way to a document opened after it started", async () => {
    let finishRead!: (bytes: ArrayBuffer) => void;
    const store = useDocumentStore();
    vi.mocked(readFile).mockReturnValueOnce(new Promise((resolve) => (finishRead = resolve)));

    const merging = store.newFromFiles(["/in/slow.pdf"]);
    await store.openPdf("/docs/later.pdf");
    finishRead(new ArrayBuffer(8));
    await merging;

    expect(describePages(store)).toEqual(["later.pdf:1"]);
    expect(store.filePath).toBe("/docs/later.pdf");
    expect(store.openingName).toBeNull();
  });
});

describe("file problems", () => {
  it.each([
    ["password", "errors.file.password"],
    ["protected", "errors.file.protected"],
    ["damaged", "errors.file.damaged"],
  ] as const)("reports a PDF that is %s with its own message", async (problem, key) => {
    vi.mocked(loadPdf).mockRejectedValue(new FileProblemError(problem));
    const store = useDocumentStore();

    await store.openPdf("/docs/secret.pdf");

    expect(store.errors).toEqual([{ key, name: "secret.pdf" }]);
    expect(store.hasDocument).toBe(false);
  });

  it("reports an unexpected failure with the general message", async () => {
    vi.mocked(loadPdf).mockRejectedValue(new Error("worker crashed"));
    const store = useDocumentStore();

    await store.openPdf("/docs/odd.pdf");

    expect(store.errors).toEqual([{ key: "errors.file.failed", name: "odd.pdf" }]);
  });

  it("refuses to open a file that is not a PDF as the document", async () => {
    const store = useDocumentStore();

    await store.openPdf("/docs/photo.jpg");

    // Otherwise Save would write a PDF over the picture.
    expect(store.filePath).toBeNull();
    expect(store.hasDocument).toBe(false);
    expect(readFile).not.toHaveBeenCalled();
    expect(store.errors).toEqual([{ key: "errors.file.unsupported", name: "photo.jpg" }]);
  });

  it("gives each file that could not be added its own reason and adds the rest", async () => {
    vi.mocked(readFile).mockImplementation(async (path) => {
      if (path.endsWith("gone.pdf")) throw "No such file or directory";
      return new ArrayBuffer(8);
    });
    let lastLoaded = 0;
    vi.mocked(loadPdf).mockImplementation(async () => {
      // Files load in name order: a-locked.pdf first, then b-good.pdf.
      if (++lastLoaded === 1) throw new FileProblemError("password");
      return fakePdf(2);
    });
    const store = useDocumentStore();

    await store.addFiles(["/in/gone.pdf", "/in/b-good.pdf", "/in/a-locked.pdf", "/in/clip.mov"]);

    expect(describePages(store)).toEqual(["b-good.pdf:1", "b-good.pdf:2"]);
    expect(store.errors).toEqual([
      { key: "errors.file.password", name: "a-locked.pdf" },
      { key: "errors.file.unsupported", name: "clip.mov" },
      { key: "errors.file.unreadable", name: "gone.pdf" },
    ]);
  });

  it("clears earlier errors when the next file opens fine, and on request", async () => {
    vi.mocked(loadPdf).mockRejectedValueOnce(new FileProblemError("damaged"));
    const store = useDocumentStore();
    await store.openPdf("/docs/broken.pdf");
    expect(store.errors).toHaveLength(1);

    await store.openPdf("/docs/good.pdf");
    expect(store.errors).toEqual([]);

    await store.addFiles(["/in/notes.txt"]);
    store.clearErrors();
    expect(store.errors).toEqual([]);
  });
});
