import { mount } from "@vue/test-utils";
import { createPinia, setActivePinia } from "pinia";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { defineComponent } from "vue";
import { i18n } from "../i18n";
import { askUnsavedChanges, pickPdfFile, pickSavePath, readFile, writeFile } from "../ipc";
import { buildPdf } from "../pdf/build";
import { loadPdf, type LoadedPdf } from "../pdf/render";
import { pageKey } from "../pdf/types";
import { useDocumentStore } from "../stores/document";
import { describeSelection, useFileActions } from "./fileActions";

vi.mock("../ipc", () => ({
  readFile: vi.fn(),
  writeFile: vi.fn(),
  pickPdfFile: vi.fn(),
  pickSavePath: vi.fn(),
  askUnsavedChanges: vi.fn(),
}));
vi.mock("../pdf/render", () => ({ closePdf: vi.fn(), loadPdf: vi.fn(), releaseSource: vi.fn() }));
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

/** The composable needs a component (for i18n), so it runs inside a blank one. */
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
  vi.mocked(loadPdf).mockResolvedValue(fakePdf(pageCount));
  await store.openPdf("C:\\docs\\report.pdf");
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
  vi.mocked(pickSavePath).mockReset().mockResolvedValue(null);
  vi.mocked(askUnsavedChanges).mockReset().mockResolvedValue("cancel");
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
    expect(store.error?.key).toBe("errors.saveFailed");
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

  it("asks before a dropped PDF replaces an edited document", async () => {
    const { actions, store, edit } = await setup();
    edit();

    await actions.openDropped(["C:\\docs\\other.pdf"]);
    expect(store.fileName).toBe("report.pdf");

    vi.mocked(askUnsavedChanges).mockResolvedValue("discard");
    await actions.openDropped(["C:\\docs\\other.pdf"]);
    expect(store.fileName).toBe("other.pdf");
  });

  it("does not ask when the dropped files contain no PDF", async () => {
    const { actions, store, edit } = await setup();
    edit();

    await actions.openDropped(["C:\\docs\\photo.png"]);

    expect(askUnsavedChanges).not.toHaveBeenCalled();
    expect(store.error).toEqual({ key: "errors.notPdf" });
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
