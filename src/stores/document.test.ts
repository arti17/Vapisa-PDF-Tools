import { createPinia, setActivePinia } from "pinia";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { readFile } from "../ipc";
import { closePdf, loadPdf, releaseSource, type LoadedPdf } from "../pdf/render";
import { baseName, isPdfPath, useDocumentStore } from "./document";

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
