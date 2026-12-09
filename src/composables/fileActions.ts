import { useI18n } from "vue-i18n";
import {
  askReplaceFiles,
  askUnsavedChanges,
  existingFiles,
  pickFilesToAdd,
  pickFolder,
  pickPdfFile,
  pickSavePath,
  type Launch,
} from "../ipc";
import type { Part } from "../pdf/split";
import { pageKey } from "../pdf/types";
import { folderOf, isPdfPath, joinPath, siblingPath, useDocumentStore } from "../stores/document";
import { useSplitStore } from "../stores/split";

/**
 * 1-based positions of the selected pages, summarized for a file name:
 * one page, an unbroken range, or neither.
 */
export function describeSelection(
  positions: number[],
): { kind: "page"; page: number } | { kind: "range"; from: number; to: number } | { kind: "many" } {
  if (positions.length === 1) return { kind: "page", page: positions[0] };
  const from = positions[0];
  const to = positions[positions.length - 1];
  if (positions.length > 1 && to - from === positions.length - 1)
    return { kind: "range", from, to };
  return { kind: "many" };
}

/** The dialogs can return a name without an extension if the user typed one that way. */
function withPdfExtension(path: string): string {
  return isPdfPath(path) ? path : `${path}.pdf`;
}

/**
 * File commands as the user triggers them: each one shows the dialogs it
 * needs and then calls the store. The store itself never opens a dialog.
 */
export function useFileActions() {
  const { t } = useI18n();
  const store = useDocumentStore();
  const splitStore = useSplitStore();

  let asking = false;

  /** The document's name for messages and file names; a new document has no file yet. */
  function documentName(): string {
    return store.fileName ?? t("app.untitled");
  }

  /** A path in the document's folder; for a new document, the folder of its first file. */
  function pathNextToDocument(fileName: string): string {
    const [firstSource] = store.sources.values();
    return siblingPath(store.filePath ?? firstSource?.path ?? "", fileName);
  }

  /**
   * Call before anything that throws the current document away. Resolves to
   * true if it is fine to go on: nothing to lose, changes saved, or the user
   * chose not to save.
   */
  async function confirmDiscard(): Promise<boolean> {
    // An emptied document cannot be saved, and the file on disk is intact,
    // so there is nothing to ask about.
    if (!store.dirty || store.pages.length === 0) return true;
    // A second request while the question is on screen (for example another
    // click on the window's close button) is refused.
    if (asking) return false;

    asking = true;
    try {
      const choice = await askUnsavedChanges({
        title: t("unsaved.title"),
        message: t("unsaved.message", { name: documentName() }),
        save: t("unsaved.save"),
        discard: t("unsaved.discard"),
        cancel: t("unsaved.cancel"),
      });
      if (choice === "cancel") return false;
      if (choice === "discard") return true;
      // If saving fails or is cancelled the document must stay open.
      return await save();
    } finally {
      asking = false;
    }
  }

  async function open(): Promise<void> {
    if (!(await confirmDiscard())) return;
    const path = await pickPdfFile(t("dialog.pdfFilter"));
    if (path) await store.openPdf(path);
  }

  /** Shows the dialog for adding PDFs and images to the document. */
  async function addFiles(): Promise<void> {
    await store.addFiles(await pickFilesToAdd(t("dialog.addFilter")));
  }

  /**
   * Files dropped into the window. A single PDF dropped on an empty window is
   * opened, so that Save writes back to it. Anything else is added to the
   * document (starting a new one if needed), which never discards work.
   */
  async function openDropped(paths: string[]): Promise<void> {
    if (!store.hasDocument && paths.length === 1 && isPdfPath(paths[0])) {
      await store.openPdf(paths[0]);
    } else {
      await store.addFiles(paths);
    }
  }

  /**
   * Files the program was started with (Explorer menu, Send To, command
   * line). One PDF to open becomes the document, so Save writes back to it.
   * Anything else - several files, images, or a merge - becomes a new unnamed
   * document. Either way the current document is replaced, after asking
   * about unsaved changes.
   */
  async function openLaunch(launch: Launch): Promise<void> {
    if (launch.paths.length === 0) return;
    if (!(await confirmDiscard())) return;

    const [first] = launch.paths;
    if (launch.mode === "open" && launch.paths.length === 1 && isPdfPath(first)) {
      await store.openPdf(first);
    } else {
      await store.newFromFiles(launch.paths);
    }
  }

  /** Resolves to whether the document was written. */
  async function saveAs(): Promise<boolean> {
    if (!store.canSaveAs) return false;
    const suggested = store.filePath ?? pathNextToDocument(`${documentName()}.pdf`);
    const path = await pickSavePath(suggested, t("dialog.pdfFilter"));
    return path !== null && (await store.saveAs(withPdfExtension(path)));
  }

  /** Saves over the document's file; a new document has none yet, so it asks for one. */
  async function save(): Promise<boolean> {
    if (store.filePath === null) return store.dirty && (await saveAs());
    return store.save();
  }

  /** The document's name without ".pdf", for building other file names from it. */
  function documentStem(): string {
    return documentName().replace(/\.pdf$/i, "");
  }

  /** Suggested name for the extracted file, e.g. "report - pages 2-5.pdf". */
  function extractFileName(): string {
    const name = documentStem();
    const positions = store.pages.flatMap((page, index) =>
      store.isSelected(pageKey(page)) ? [index + 1] : [],
    );
    const selection = describeSelection(positions);
    const stem =
      selection.kind === "page"
        ? t("files.extractPage", { name, page: selection.page })
        : selection.kind === "range"
          ? t("files.extractRange", { name, from: selection.from, to: selection.to })
          : t("files.extractMany", { name });
    return `${stem}.pdf`;
  }

  async function extract(): Promise<void> {
    if (!store.canExtract) return;
    const suggested = pathNextToDocument(extractFileName());
    const path = await pickSavePath(suggested, t("dialog.pdfFilter"));
    if (path) await store.extractSelected(withPdfExtension(path));
  }

  /** Name of one file of a split, e.g. "report - pages 4-10.pdf". */
  function partFileName(part: Part): string {
    const name = documentStem();
    const stem =
      part.from === part.to
        ? t("files.extractPage", { name, page: part.from })
        : t("files.extractRange", { name, from: part.from, to: part.to });
    return `${stem}.pdf`;
  }

  /**
   * Writes the document as several files, one per part, into a folder the
   * user picks. The document itself is not changed. Resolves to false if the
   * user backed out before anything was written; how the writing went is in
   * the split store.
   */
  async function split(parts: Part[]): Promise<boolean> {
    // The pages as they are now: the dialogs below take time, and the files
    // must match what the user saw when choosing the parts.
    const pages = store.pages;
    const sources = store.sources;
    if (parts.length === 0 || pages.length === 0) return false;

    const [firstSource] = sources.values();
    const suggested = folderOf(store.filePath ?? firstSource?.path ?? "");
    const folder = await pickFolder(t("split.chooseFolder"), suggested || undefined);
    if (folder === null) return false;

    const files = parts.map((part) => ({
      path: joinPath(folder, partFileName(part)),
      pages: pages.slice(part.from - 1, part.to),
    }));

    const existing = await existingFiles(files.map((file) => file.path));
    if (existing.length > 0) {
      const replace = await askReplaceFiles({
        title: t("split.replaceTitle"),
        message: t("split.replaceMessage", { count: existing.length }, existing.length),
        replace: t("split.replace"),
        cancel: t("split.cancel"),
      });
      if (!replace) return false;
    }

    await splitStore.run(files, sources);
    return true;
  }

  return {
    confirmDiscard,
    open,
    addFiles,
    openDropped,
    openLaunch,
    save,
    saveAs,
    extract,
    split,
  };
}
