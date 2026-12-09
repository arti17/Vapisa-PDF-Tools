import { mount } from "@vue/test-utils";
import { createPinia, setActivePinia } from "pinia";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { defineComponent } from "vue";
import { i18n } from "../i18n";
import {
  askReplaceFiles,
  askUnsavedChanges,
  existingFiles,
  pickFilesToAdd,
  pickFolder,
  pickPdfFile,
  pickSavePath,
  readFile,
  writeFile,
} from "../ipc";
import { buildPdf } from "../pdf/build";
import { useSplitStore } from "../stores/split";
import { loadPdf, type LoadedPdf } from "../pdf/render";
import { pageKey } from "../pdf/types";
import { useDocumentStore } from "../stores/document";
import { describeSelection, useFileActions } from "./fileActions";

vi.mock("../ipc", () => ({
  readFile: vi.fn(),
  writeFile: vi.fn(),
  pickPdfFile: vi.fn(),
  pickFilesToAdd: vi.fn(),
  pickSavePath: vi.fn(),
  askUnsavedChanges: vi.fn(),
  pickFolder: vi.fn(),
  existingFiles: vi.fn(),
  askReplaceFiles: vi.fn(),
}));
vi.mock("../pdf/render", () => ({ loadPdf: vi.fn(), releaseSource: vi.fn() }));
vi.mock("../pdf/images", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../pdf/images")>()),
  imageToPdf: vi.fn(async () => new ArrayBuffer(16)),
}));
vi.mock("../pdf/build", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../pdf/build")>()),
  buildPdf: vi.fn(),
}));

function fakePdf(pageCount: number): LoadedPdf {
  return {
    doc: {} as LoadedPdf["doc"],
    pageCount,
    firstPageSize: { width: 595, height: 842 },
  };
}

/**
 * The composable needs a component (for i18n), so it runs inside a blank one.
 * Opens report.pdf with `pageCount` pages; 0 leaves the window empty.
 */
async function setup(pageCount = 5) {
  const pinia = createPinia();
  setActivePinia(pinia);
  let actions!: ReturnType<typeof useFileActions>;
  mount(
    defineComponent({
      setup() {
        actions = useFileActions();
        return () => null;
      },
    }),
    { global: { plugins: [pinia, i18n] } },
  );

  const store = useDocumentStore();
  vi.mocked(loadPdf).mockResolvedValue(fakePdf(pageCount || 1));
  if (pageCount > 0) await store.openPdf("C:\\docs\\report.pdf");
  // Files added later have one page each.
  vi.mocked(loadPdf).mockResolvedValue(fakePdf(1));
  vi.mocked(readFile).mockClear();

  return {
    actions,
    store,
    /** Selects the pages at these 1-based positions. */
    select: (...positions: number[]) => {
      store.clearSelection();
      for (const position of positions) {
        store.clickPage(pageKey(store.pages[position - 1]), { toggle: true });
      }
    },
    /** Makes the document dirty. */
    edit: () => {
      store.clickPage(pageKey(store.pages[0]));
      store.rotateSelected("right");
    },
  };
}

beforeEach(() => {
  vi.mocked(readFile).mockReset().mockResolvedValue(new ArrayBuffer(8));
  vi.mocked(writeFile).mockReset().mockResolvedValue();
  vi.mocked(buildPdf)
    .mockReset()
    .mockResolvedValue(new Uint8Array([1]));
  vi.mocked(pickPdfFile).mockReset().mockResolvedValue(null);
  vi.mocked(pickFilesToAdd).mockReset().mockResolvedValue([]);
  vi.mocked(pickSavePath).mockReset().mockResolvedValue(null);
  vi.mocked(askUnsavedChanges).mockReset().mockResolvedValue("cancel");
  vi.mocked(pickFolder).mockReset().mockResolvedValue(null);
  vi.mocked(existingFiles).mockReset().mockResolvedValue([]);
  vi.mocked(askReplaceFiles).mockReset().mockResolvedValue(false);
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("describeSelection", () => {
  it("recognizes one page, an unbroken range and everything else", () => {
    expect(describeSelection([3])).toEqual({ kind: "page", page: 3 });
    expect(describeSelection([2, 3, 4, 5])).toEqual({ kind: "range", from: 2, to: 5 });
    expect(describeSelection([2, 3, 5])).toEqual({ kind: "many" });
    expect(describeSelection([])).toEqual({ kind: "many" });
  });
});

describe("confirmDiscard", () => {
  it("does not ask when there are no unsaved changes", async () => {
    const { actions } = await setup();

    await expect(actions.confirmDiscard()).resolves.toBe(true);

    expect(askUnsavedChanges).not.toHaveBeenCalled();
  });

  it("does not ask when every page was deleted", async () => {
    const { actions, store } = await setup();
    store.selectAll();
    store.deleteSelected();

    await expect(actions.confirmDiscard()).resolves.toBe(true);

    expect(askUnsavedChanges).not.toHaveBeenCalled();
  });

  it("asks about the file by name and stops on cancel", async () => {
    const { actions, edit } = await setup();
    edit();

    await expect(actions.confirmDiscard()).resolves.toBe(false);

    expect(askUnsavedChanges).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ message: "Do you want to save the changes to report.pdf?" }),
    );
    expect(writeFile).not.toHaveBeenCalled();
  });

  it("goes on without saving when the user chooses not to save", async () => {
    vi.mocked(askUnsavedChanges).mockResolvedValue("discard");
    const { actions, edit } = await setup();
    edit();

    await expect(actions.confirmDiscard()).resolves.toBe(true);

    expect(writeFile).not.toHaveBeenCalled();
  });

  it("saves first when the user chooses to save", async () => {
    vi.mocked(askUnsavedChanges).mockResolvedValue("save");
    const { actions, store, edit } = await setup();
    edit();

    await expect(actions.confirmDiscard()).resolves.toBe(true);

    expect(writeFile).toHaveBeenCalledExactlyOnceWith("C:\\docs\\report.pdf", expect.anything());
    expect(store.dirty).toBe(false);
  });

  it("stops when the save fails, so the changes are not lost", async () => {
    vi.mocked(askUnsavedChanges).mockResolvedValue("save");
    vi.mocked(writeFile).mockRejectedValue("Access is denied");
    const { actions, store, edit } = await setup();
    edit();

    await expect(actions.confirmDiscard()).resolves.toBe(false);

    expect(store.dirty).toBe(true);
    expect(store.errors).toEqual([{ key: "errors.saveFailed", name: "report.pdf" }]);
  });

  it("refuses a second request while the question is on screen", async () => {
    let answer!: (choice: "discard") => void;
    vi.mocked(askUnsavedChanges).mockReturnValue(new Promise((resolve) => (answer = resolve)));
    const { actions, edit } = await setup();
    edit();

    const first = actions.confirmDiscard();
    await expect(actions.confirmDiscard()).resolves.toBe(false);
    answer("discard");

    await expect(first).resolves.toBe(true);
    expect(askUnsavedChanges).toHaveBeenCalledTimes(1);
  });
});

describe("open", () => {
  it("opens the picked file", async () => {
    vi.mocked(pickPdfFile).mockResolvedValue("C:\\docs\\other.pdf");
    const { actions, store } = await setup();

    await actions.open();

    expect(store.fileName).toBe("other.pdf");
  });

  it("keeps the edited document when the user cancels the unsaved-changes question", async () => {
    vi.mocked(pickPdfFile).mockResolvedValue("C:\\docs\\other.pdf");
    const { actions, store, edit } = await setup();
    edit();

    await actions.open();

    expect(pickPdfFile).not.toHaveBeenCalled();
    expect(store.fileName).toBe("report.pdf");
    expect(store.dirty).toBe(true);
  });
});

describe("dropped files", () => {
  it("opens a single PDF dropped on an empty window, so Save writes back to it", async () => {
    const { actions, store } = await setup(0);

    await actions.openDropped(["C:\\docs\\other.pdf"]);

    expect(store.filePath).toBe("C:\\docs\\other.pdf");
    expect(store.dirty).toBe(false);
  });

  it("starts a new document from images or several files dropped on an empty window", async () => {
    const { actions, store } = await setup(0);

    await actions.openDropped(["C:\\in\\b.jpg", "C:\\in\\a.pdf"]);

    expect(store.filePath).toBeNull();
    expect(store.pages).toHaveLength(2);
    expect(store.dirty).toBe(true);
  });

  it("adds to the open document without asking, even with unsaved changes", async () => {
    const { actions, store, edit } = await setup(3);
    edit();

    await actions.openDropped(["C:\\docs\\other.pdf"]);

    expect(askUnsavedChanges).not.toHaveBeenCalled();
    expect(store.fileName).toBe("report.pdf");
    expect(store.pages).toHaveLength(4);
  });

  it("reports dropped files that cannot be added", async () => {
    const { actions, store } = await setup(3);

    await actions.openDropped(["C:\\docs\\notes.txt"]);

    expect(store.errors).toEqual([{ key: "errors.file.unsupported", name: "notes.txt" }]);
    expect(store.pages).toHaveLength(3);
  });
});

describe("add files", () => {
  it("adds the files picked in the dialog", async () => {
    vi.mocked(pickFilesToAdd).mockResolvedValue(["C:\\in\\scan.png", "C:\\in\\extra.pdf"]);
    const { actions, store } = await setup(2);

    await actions.addFiles();

    expect(pickFilesToAdd).toHaveBeenCalledExactlyOnceWith("PDF documents and images");
    expect(store.pages).toHaveLength(4);
  });

  it("does nothing when the dialog is cancelled", async () => {
    const { actions, store } = await setup(2);

    await actions.addFiles();

    expect(store.pages).toHaveLength(2);
    expect(store.canUndo).toBe(false);
  });
});

describe("a new document without a file", () => {
  async function setupUntitled() {
    const context = await setup(0);
    await context.store.addFiles(["C:\\scans\\b.png", "C:\\scans\\a.png"]);
    return context;
  }

  it("Save asks where to save, suggesting Untitled.pdf next to the first file", async () => {
    vi.mocked(pickSavePath).mockResolvedValue("C:\\out\\scans.pdf");
    const { actions, store } = await setupUntitled();

    await expect(actions.save()).resolves.toBe(true);

    expect(pickSavePath).toHaveBeenCalledExactlyOnceWith(
      "C:\\scans\\Untitled.pdf",
      "PDF documents",
    );
    expect(store.filePath).toBe("C:\\out\\scans.pdf");
    expect(store.dirty).toBe(false);
  });

  it("stays unsaved when that dialog is cancelled", async () => {
    const { actions, store } = await setupUntitled();

    await expect(actions.save()).resolves.toBe(false);

    expect(store.dirty).toBe(true);
    expect(writeFile).not.toHaveBeenCalled();
  });

  it("is named Untitled in the unsaved-changes question, and Save there asks for a path", async () => {
    vi.mocked(askUnsavedChanges).mockResolvedValue("save");
    const { actions } = await setupUntitled();

    // The save dialog is cancelled, so the document must not be discarded.
    await expect(actions.confirmDiscard()).resolves.toBe(false);

    expect(askUnsavedChanges).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ message: "Do you want to save the changes to Untitled?" }),
    );
    expect(pickSavePath).toHaveBeenCalledTimes(1);
  });

  it("suggests extract names based on Untitled", async () => {
    const { actions, select } = await setupUntitled();
    select(2);

    await actions.extract();

    expect(pickSavePath).toHaveBeenCalledExactlyOnceWith(
      "C:\\scans\\Untitled - page 2.pdf",
      "PDF documents",
    );
  });
});

describe("save as", () => {
  it("suggests the current file and saves to the chosen path", async () => {
    vi.mocked(pickSavePath).mockResolvedValue("C:\\out\\copy.pdf");
    const { actions, store } = await setup();

    await actions.saveAs();

    expect(pickSavePath).toHaveBeenCalledExactlyOnceWith("C:\\docs\\report.pdf", "PDF documents");
    expect(store.filePath).toBe("C:\\out\\copy.pdf");
  });

  it("adds the .pdf extension when the user left it out", async () => {
    vi.mocked(pickSavePath).mockResolvedValue("C:\\out\\copy");
    const { actions, store } = await setup();

    await actions.saveAs();

    expect(store.filePath).toBe("C:\\out\\copy.pdf");
  });

  it("does nothing when the dialog is cancelled", async () => {
    const { actions, store } = await setup();

    await actions.saveAs();

    expect(writeFile).not.toHaveBeenCalled();
    expect(store.filePath).toBe("C:\\docs\\report.pdf");
  });
});

describe("extract", () => {
  it("suggests a name next to the open file that describes the selection", async () => {
    const { actions, select } = await setup();

    select(3);
    await actions.extract();
    select(2, 3, 4);
    await actions.extract();
    select(1, 4);
    await actions.extract();

    expect(vi.mocked(pickSavePath).mock.calls.map(([path]) => path)).toEqual([
      "C:\\docs\\report - page 3.pdf",
      "C:\\docs\\report - pages 2-4.pdf",
      "C:\\docs\\report - extracted.pdf",
    ]);
  });

  it("writes the selection to the chosen path", async () => {
    vi.mocked(pickSavePath).mockResolvedValue("C:\\out\\part.pdf");
    const { actions, store, select } = await setup();
    select(2, 3);

    await actions.extract();

    expect(writeFile).toHaveBeenCalledExactlyOnceWith("C:\\out\\part.pdf", expect.anything());
    expect(store.filePath).toBe("C:\\docs\\report.pdf");
  });

  it("does not open a dialog without a selection", async () => {
    const { actions } = await setup();

    await actions.extract();

    expect(pickSavePath).not.toHaveBeenCalled();
  });
});

describe("split", () => {
  const parts = [
    { from: 1, to: 2 },
    { from: 3, to: 3 },
    { from: 4, to: 5 },
  ];
  const writtenPaths = () => vi.mocked(writeFile).mock.calls.map(([path]) => path);

  it("asks for a folder, starting in the document's, and writes one file per part", async () => {
    const { actions, store } = await setup(5);
    vi.mocked(pickFolder).mockResolvedValue("D:\\out");

    expect(await actions.split(parts)).toBe(true);

    expect(vi.mocked(pickFolder).mock.calls[0][1]).toBe("C:\\docs");
    expect(writtenPaths()).toEqual([
      "D:\\out\\report - pages 1-2.pdf",
      "D:\\out\\report - page 3.pdf",
      "D:\\out\\report - pages 4-5.pdf",
    ]);
    expect(vi.mocked(buildPdf).mock.calls.map(([pages]) => pages)).toEqual([
      store.pages.slice(0, 2),
      store.pages.slice(2, 3),
      store.pages.slice(3, 5),
    ]);
    expect(useSplitStore().status).toBe("done");
    // Splitting is not an edit.
    expect(store.dirty).toBe(false);
  });

  it("writes the document as edited: order and rotation", async () => {
    const { actions, store } = await setup(3);
    vi.mocked(pickFolder).mockResolvedValue("/out");
    const third = store.pages[2];
    store.movePage(pageKey(third), 0);
    store.clickPage(pageKey(third));
    store.rotateSelected("right");

    await actions.split([{ from: 1, to: 1 }]);

    expect(vi.mocked(buildPdf).mock.calls[0][0]).toEqual([{ ...third, rotation: 90 }]);
    expect(writtenPaths()).toEqual(["/out/report - page 1.pdf"]);
  });

  it("writes nothing when the folder dialog is cancelled", async () => {
    const { actions } = await setup(5);

    expect(await actions.split(parts)).toBe(false);

    expect(existingFiles).not.toHaveBeenCalled();
    expect(writeFile).not.toHaveBeenCalled();
  });

  it("asks once before replacing existing files, and writes nothing on cancel", async () => {
    const { actions } = await setup(5);
    vi.mocked(pickFolder).mockResolvedValue("D:\\out");
    vi.mocked(existingFiles).mockResolvedValue([
      "D:\\out\\report - page 3.pdf",
      "D:\\out\\report - pages 4-5.pdf",
    ]);

    expect(await actions.split(parts)).toBe(false);

    expect(vi.mocked(existingFiles).mock.calls[0][0]).toHaveLength(3);
    expect(askReplaceFiles).toHaveBeenCalledTimes(1);
    expect(vi.mocked(askReplaceFiles).mock.calls[0][0].message).toContain("2 files");
    expect(writeFile).not.toHaveBeenCalled();
  });

  it("replaces existing files when the user agrees", async () => {
    const { actions } = await setup(5);
    vi.mocked(pickFolder).mockResolvedValue("D:\\out");
    vi.mocked(existingFiles).mockResolvedValue(["D:\\out\\report - page 3.pdf"]);
    vi.mocked(askReplaceFiles).mockResolvedValue(true);

    expect(await actions.split(parts)).toBe(true);
    expect(writeFile).toHaveBeenCalledTimes(3);
  });

  it("does not ask about replacing when no file exists", async () => {
    const { actions } = await setup(5);
    vi.mocked(pickFolder).mockResolvedValue("D:\\out");

    await actions.split(parts);
    expect(askReplaceFiles).not.toHaveBeenCalled();
  });

  it("names the files after Untitled for a document without a file", async () => {
    const { actions } = await setup(0);
    await actions.openDropped(["C:\\in\\a.png", "C:\\in\\b.png"]);
    vi.mocked(pickFolder).mockResolvedValue("C:\\out");

    await actions.split([{ from: 1, to: 2 }]);

    expect(vi.mocked(pickFolder).mock.calls[0][1]).toBe("C:\\in");
    expect(writtenPaths()).toEqual(["C:\\out\\Untitled - pages 1-2.pdf"]);
  });

  it("does nothing without parts", async () => {
    const { actions } = await setup(5);
    expect(await actions.split([])).toBe(false);
    expect(pickFolder).not.toHaveBeenCalled();
  });
});

describe("launch files", () => {
  it("opens a single PDF as the document", async () => {
    const { actions, store } = await setup(0);

    await actions.openLaunch({ mode: "open", paths: ["C:\\docs\\other.pdf"] });

    expect(store.filePath).toBe("C:\\docs\\other.pdf");
    expect(store.dirty).toBe(false);
  });

  it("makes a new unnamed document from several files, an image, or a merge", async () => {
    const launches = [
      { mode: "open", paths: ["C:\\in\\a.pdf", "C:\\in\\b.pdf"] },
      { mode: "open", paths: ["C:\\in\\photo.jpg"] },
      { mode: "merge", paths: ["C:\\in\\a.pdf"] },
    ] as const;

    for (const launch of launches) {
      const { actions, store } = await setup(0);
      await actions.openLaunch({ mode: launch.mode, paths: [...launch.paths] });

      expect(store.filePath).toBeNull();
      expect(store.pages).toHaveLength(launch.paths.length);
      expect(store.dirty).toBe(true);
    }
  });

  it("replaces a clean document without asking", async () => {
    const { actions, store } = await setup(3);

    await actions.openLaunch({ mode: "merge", paths: ["C:\\in\\a.pdf", "C:\\in\\b.pdf"] });

    expect(askUnsavedChanges).not.toHaveBeenCalled();
    expect(store.fileName).toBeNull();
    expect(store.pages).toHaveLength(2);
  });

  it("asks before replacing an edited document, and keeps it on cancel", async () => {
    const { actions, store, edit } = await setup(3);
    edit();

    await actions.openLaunch({ mode: "open", paths: ["C:\\docs\\other.pdf"] });
    expect(askUnsavedChanges).toHaveBeenCalledTimes(1);
    expect(store.fileName).toBe("report.pdf");

    vi.mocked(askUnsavedChanges).mockResolvedValue("discard");
    await actions.openLaunch({ mode: "open", paths: ["C:\\docs\\other.pdf"] });
    expect(store.fileName).toBe("other.pdf");
  });

  it("does nothing for a launch without files", async () => {
    const { actions, store, edit } = await setup(3);
    edit();

    await actions.openLaunch({ mode: "open", paths: [] });

    expect(askUnsavedChanges).not.toHaveBeenCalled();
    expect(store.fileName).toBe("report.pdf");
  });
});
