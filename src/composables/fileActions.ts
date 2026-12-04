import { useI18n } from "vue-i18n";
import { askUnsavedChanges, pickPdfFile, pickSavePath } from "../ipc";
import { pageKey } from "../pdf/types";
import { isPdfPath, siblingPath, useDocumentStore } from "../stores/document";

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

  let asking = false;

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
        message: t("unsaved.message", { name: store.fileName }),
        save: t("unsaved.save"),
        discard: t("unsaved.discard"),
        cancel: t("unsaved.cancel"),
      });
      if (choice === "cancel") return false;
      if (choice === "discard") return true;
      // If saving fails the document must stay open, with the error shown.
      return await store.save();
    } finally {
      asking = false;
    }
  }

  async function open(): Promise<void> {
    if (!(await confirmDiscard())) return;
    const path = await pickPdfFile(t("dialog.pdfFilter"));
    if (path) await store.openPdf(path);
  }

  async function openDropped(paths: string[]): Promise<void> {
    if (paths.some(isPdfPath) && !(await confirmDiscard())) return;
    await store.openDropped(paths);
  }

  async function save(): Promise<void> {
    await store.save();
  }

  async function saveAs(): Promise<void> {
    if (!store.canSaveAs || store.filePath === null) return;
    const path = await pickSavePath(store.filePath, t("dialog.pdfFilter"));
    if (path) await store.saveAs(withPdfExtension(path));
  }

  /** Suggested name for the extracted file, e.g. "report - pages 2-5.pdf". */
  function extractFileName(): string {
    const name = (store.fileName ?? "").replace(/\.pdf$/i, "");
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
    if (!store.canExtract || store.filePath === null) return;
    const suggested = siblingPath(store.filePath, extractFileName());
    const path = await pickSavePath(suggested, t("dialog.pdfFilter"));
    if (path) await store.extractSelected(withPdfExtension(path));
  }

  return { confirmDiscard, open, openDropped, save, saveAs, extract };
}
