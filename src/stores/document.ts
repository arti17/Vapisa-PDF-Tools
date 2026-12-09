import { defineStore } from "pinia";
import { computed, markRaw, ref, shallowRef } from "vue";
import { readFile, writeFile } from "../ipc";
import { A4_PORTRAIT, blankPdf } from "../pdf/blank";
import { buildPdf, ProtectedPdfError } from "../pdf/build";
import { fileProblemOf, FileProblemError, type FileProblem } from "../pdf/errors";
import { imageKindOf, imageToPdf } from "../pdf/images";
import { loadPdf, pageSizeOf, releaseSource } from "../pdf/render";
import { pageKey, type PageRef, type Rotation, type Source } from "../pdf/types";

/** An error to show to the user: an i18n key plus the file it is about. */
export type DocumentError =
  | { key: `errors.file.${FileProblem}`; name: string }
  | { key: "errors.saveFailed"; name: string }
  | { key: "errors.saveProtected" }
  | { key: "errors.blankFailed" };

/** How a click on a page changes the selection. */
export interface ClickModifiers {
  /** Ctrl+click: add or remove this page. */
  toggle?: boolean;
  /** Shift+click: select everything between the anchor and this page. */
  range?: boolean;
}

// Orders file names the way Explorer does: "scan2" before "scan10".
const byName = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" });

/** How many edits can be undone. */
export const HISTORY_LIMIT = 100;

/** File name from a Windows or POSIX path. */
export function baseName(path: string): string {
  return path.split(/[\\/]/).pop() || path;
}

export function isPdfPath(path: string): boolean {
  return path.toLowerCase().endsWith(".pdf");
}

/** The folder part of a path, without the trailing separator; "" if there is none. */
export function folderOf(path: string): string {
  const folderEnd = Math.max(path.lastIndexOf("/"), path.lastIndexOf("\\"));
  return folderEnd === -1 ? "" : path.slice(0, folderEnd);
}

/** A file in a folder, joined with the separator the folder's path already uses. */
export function joinPath(folder: string, fileName: string): string {
  const separator = folder.includes("\\") ? "\\" : "/";
  return folder.replace(/[\\/]+$/, "") + separator + fileName;
}

/** Replaces the file name in a path, keeping the folder and its separator style. */
export function siblingPath(path: string, fileName: string): string {
  const folderEnd = Math.max(path.lastIndexOf("/"), path.lastIndexOf("\\"));
  return path.slice(0, folderEnd + 1) + fileName;
}

export const useDocumentStore = defineStore("document", () => {
  // The document itself. Edits never change this array or its PageRef
  // objects in place: every edit installs a new array, which is what makes
  // the old arrays usable as undo snapshots.
  const pages = shallowRef<PageRef[]>([]);
  // shallowRef + markRaw: sources hold megabytes of bytes and a pdf.js
  // document, which must not be wrapped in Vue's reactive proxies. Sources of
  // deleted pages stay loaded, because undo can bring the pages back.
  const sources = shallowRef<Map<string, Source>>(new Map());
  const filePath = ref<string | null>(null);
  /** Name of the file being opened, or null when idle. */
  const openingName = ref<string | null>(null);
  /** Name of the file being written, or null when idle. */
  const savingName = ref<string | null>(null);
  /** Problems to show to the user, one per file. Empty when all is well. */
  const errors = ref<DocumentError[]>([]);

  // Undo/redo: snapshots of `pages` before (past) and after (future) the
  // current state. The newest snapshot is at the end of `past` and at the
  // start of `future`.
  const past = shallowRef<PageRef[][]>([]);
  const future = shallowRef<PageRef[][]>([]);
  /** The `pages` array as it is on disk. */
  const savedPages = shallowRef<PageRef[]>(pages.value);

  // Selection is not part of the undo history. Pages are identified by
  // pageKey; the anchor is where a Shift+click range starts.
  const selectedKeys = shallowRef<ReadonlySet<string>>(new Set());
  const anchorKey = ref<string | null>(null);
  /** The page clicked last; it is the one Space opens in the large preview. */
  const lastClickedKey = ref<string | null>(null);

  const fileName = computed(() => (filePath.value ? baseName(filePath.value) : null));
  // A document built with "Add files" from nothing has sources but no file yet.
  const hasDocument = computed(() => filePath.value !== null || sources.value.size > 0);
  // Undo and redo put the very same array objects back, so comparing by
  // identity is enough: undoing every edit makes the document clean again.
  const dirty = computed(() => pages.value !== savedPages.value);
  const canUndo = computed(() => past.value.length > 0);
  const canRedo = computed(() => future.value.length > 0);
  const selectedCount = computed(() => selectedKeys.value.size);
  /** Selected pages in document order. */
  const selectedPages = computed(() =>
    pages.value.filter((page) => selectedKeys.value.has(pageKey(page))),
  );
  /** The page a single-page command acts on: the one clicked last, or the first selected. */
  const focusedKey = computed(() => {
    const last = lastClickedKey.value;
    if (last !== null && selectedKeys.value.has(last)) return last;
    const [first] = selectedPages.value;
    return first ? pageKey(first) : null;
  });
  // A PDF cannot have zero pages, so an emptied document cannot be written.
  const canSaveAs = computed(
    () => hasDocument.value && pages.value.length > 0 && savingName.value === null,
  );
  const canSave = computed(() => canSaveAs.value && dirty.value);
  const canExtract = computed(() => selectedCount.value > 0 && savingName.value === null);

  // Each open gets a number; a result is applied only if no newer open has
  // started since, so a slow file cannot replace one opened after it.
  let lastOpenId = 0;

  /** Opens a PDF, replacing the current document. On failure the current document stays. */
  async function openPdf(path: string): Promise<void> {
    const openId = ++lastOpenId;
    const name = baseName(path);
    openingName.value = name;
    errors.value = [];

    try {
      // Only a PDF may become the document's own file: Save writes back to
      // that path, and must never overwrite a picture with a PDF.
      if (!isPdfPath(path)) throw new FileProblemError("unsupported");
      const source = await loadSource(path);
      if (openId !== lastOpenId) {
        releaseSource(source);
        return;
      }

      const previousSources = sources.value;
      sources.value = new Map([[source.id, source]]);
      pages.value = pagesOf([source]);
      filePath.value = path;
      savedPages.value = pages.value;
      past.value = [];
      future.value = [];
      clearSelection();

      for (const previous of previousSources.values()) releaseSource(previous);
    } catch (cause) {
      console.error(`Failed to open ${path}`, cause);
      if (openId === lastOpenId) {
        errors.value = [{ key: `errors.file.${fileProblemOf(cause)}`, name }];
      }
    } finally {
      if (openId === lastOpenId) openingName.value = null;
    }
  }

  /**
   * Reads one file as a source. Images are wrapped in a one-page PDF first.
   * Rejects with a FileProblemError that says what is wrong with the file.
   */
  async function loadSource(path: string): Promise<Source> {
    const imageKind = imageKindOf(path);
    if (!imageKind && !isPdfPath(path)) throw new FileProblemError("unsupported");

    let bytes: ArrayBuffer;
    try {
      bytes = await readFile(path);
    } catch (cause) {
      throw new FileProblemError("unreadable", cause);
    }
    if (imageKind) {
      try {
        bytes = await imageToPdf(bytes, imageKind);
      } catch (cause) {
        throw new FileProblemError("damagedImage", cause);
      }
    }

    // loadPdf rejects with a FileProblemError of its own.
    const { doc, pageCount, firstPageSize } = await loadPdf(bytes);
    return markRaw({
      id: crypto.randomUUID(),
      path,
      bytes,
      pdfjsDoc: doc,
      kind: imageKind ? "image" : "pdf",
      pageCount,
      firstPageSize,
    });
  }

  /**
   * Loads files as sources, in file-name order. Files that cannot be loaded
   * are reported through `errors` and skipped. Resolves to null if another
   * document was opened meanwhile; the loaded files are dropped then.
   */
  async function loadSources(paths: string[], openId: number): Promise<Source[] | null> {
    errors.value = [];
    const loaded: Source[] = [];
    const failed: DocumentError[] = [];
    const sorted = [...paths].sort((a, b) => byName.compare(baseName(a), baseName(b)));
    try {
      for (const path of sorted) {
        openingName.value = baseName(path);
        try {
          loaded.push(await loadSource(path));
        } catch (cause) {
          console.error(`Failed to add ${path}`, cause);
          failed.push({ key: `errors.file.${fileProblemOf(cause)}`, name: baseName(path) });
        }
      }
    } finally {
      if (openId === lastOpenId) openingName.value = null;
    }

    if (openId !== lastOpenId) {
      for (const source of loaded) releaseSource(source);
      return null;
    }
    errors.value = failed;
    return loaded;
  }

  /** One PageRef for every page of the given sources, in order. */
  function pagesOf(sourceList: Source[]): PageRef[] {
    return sourceList.flatMap((source) =>
      Array.from({ length: source.pageCount }, (_, pageIndex) => ({
        sourceId: source.id,
        pageIndex,
        rotation: 0 as const,
      })),
    );
  }

  /**
   * Adds PDFs and images to the document, in file-name order: after the last
   * selected page, or at the end when nothing is selected. With no document
   * open this starts a new, unnamed one. Files that cannot be added are
   * reported and skipped; the rest are still added.
   */
  async function addFiles(paths: string[]): Promise<void> {
    if (paths.length === 0) return;
    const added = await loadSources(paths, lastOpenId);
    if (!added || added.length === 0) return;

    const newPages = pagesOf(added);
    const lastSelected = pages.value.findLastIndex((page) => isSelected(pageKey(page)));
    const insertAt = lastSelected === -1 ? pages.value.length : lastSelected + 1;

    sources.value = new Map([
      ...sources.value,
      ...added.map((source) => [source.id, source] as const),
    ]);
    commit([...pages.value.slice(0, insertAt), ...newPages, ...pages.value.slice(insertAt)]);
    // The added pages become the selection, so they are easy to spot and move.
    selectedKeys.value = new Set(newPages.map(pageKey));
    anchorKey.value = pageKey(newPages[0]);
  }

  /**
   * Inserts an empty page after the last selected page, or at the end when
   * nothing is selected. It gets the size of the page before it, as that
   * page is shown (rotation applied), or A4 when it is the first page. With
   * no document open this starts a new, unnamed one.
   */
  async function insertBlankPage(): Promise<void> {
    const openId = lastOpenId;
    const lastSelected = pages.value.findLastIndex((page) => isSelected(pageKey(page)));
    const before = pages.value[lastSelected === -1 ? pages.value.length - 1 : lastSelected];
    const beforeSource = before && sources.value.get(before.sourceId);

    let source: Source;
    try {
      const size = before && beforeSource ? await pageSizeOf(beforeSource, before) : A4_PORTRAIT;
      const bytes = await blankPdf(size);
      const { doc, pageCount, firstPageSize } = await loadPdf(bytes);
      // A blank page has no file; nothing reads the path of such a source
      // except to suggest a folder, and an empty path suggests none.
      source = markRaw({
        id: crypto.randomUUID(),
        path: "",
        bytes,
        pdfjsDoc: doc,
        kind: "pdf",
        pageCount,
        firstPageSize,
      });
    } catch (cause) {
      console.error("Failed to insert a blank page", cause);
      errors.value = [{ key: "errors.blankFailed" }];
      return;
    }
    // Another document was opened while the page was being made.
    if (openId !== lastOpenId) return releaseSource(source);

    // Found again, not remembered as a number: the pages may have changed
    // while the blank page was being made.
    const beforeIndex = before ? pages.value.indexOf(before) : -1;
    const insertAt = beforeIndex === -1 ? pages.value.length : beforeIndex + 1;
    const [blank] = pagesOf([source]);

    errors.value = [];
    sources.value = new Map([...sources.value, [source.id, source]]);
    commit([...pages.value.slice(0, insertAt), blank, ...pages.value.slice(insertAt)]);
    selectedKeys.value = new Set([pageKey(blank)]);
    anchorKey.value = pageKey(blank);
    lastClickedKey.value = pageKey(blank);
  }

  /**
   * Replaces the current document with a new, unnamed one made of the given
   * PDFs and images, in file-name order. If none of the files can be loaded,
   * the current document stays.
   */
  async function newFromFiles(paths: string[]): Promise<void> {
    if (paths.length === 0) return;
    // Like openPdf, this takes a new number: the newest request wins.
    const loaded = await loadSources(paths, ++lastOpenId);
    if (!loaded || loaded.length === 0) return;

    const previousSources = sources.value;
    sources.value = new Map(loaded.map((source) => [source.id, source] as const));
    pages.value = pagesOf(loaded);
    filePath.value = null;
    // Nothing of this document is on disk yet, so it starts out unsaved.
    savedPages.value = [];
    past.value = [];
    future.value = [];
    clearSelection();

    for (const previous of previousSources.values()) releaseSource(previous);
  }

  function clearErrors(): void {
    errors.value = [];
  }

  // --- Saving ---

  /** Builds a PDF from `pagesToWrite` and writes it to `path`. Resolves to whether it worked. */
  async function writePdf(path: string, pagesToWrite: PageRef[]): Promise<boolean> {
    if (savingName.value !== null) return false;
    const name = baseName(path);
    savingName.value = name;
    errors.value = [];

    try {
      await writeFile(path, await buildPdf(pagesToWrite, sources.value));
      return true;
    } catch (cause) {
      console.error(`Failed to save ${path}`, cause);
      errors.value = [
        cause instanceof ProtectedPdfError
          ? { key: "errors.saveProtected" }
          : { key: "errors.saveFailed", name },
      ];
      return false;
    } finally {
      savingName.value = null;
    }
  }

  /**
   * Writes the document to `path` and makes that the document's file. The
   * document is not re-read from disk: pages keep pointing at the sources in
   * memory, so the undo history stays valid after saving.
   */
  async function saveAs(path: string): Promise<boolean> {
    if (!canSaveAs.value) return false;
    const written = pages.value;
    if (!(await writePdf(path, written))) return false;
    filePath.value = path;
    // Not `pages.value`: an edit made while the file was being written must
    // still count as unsaved.
    savedPages.value = written;
    return true;
  }

  /** Writes the document over its own file. Resolves to false if there is nothing to save. */
  async function save(): Promise<boolean> {
    if (!canSave.value || filePath.value === null) return false;
    return saveAs(filePath.value);
  }

  /** Writes the selected pages to a new file. The open document is not changed. */
  async function extractSelected(path: string): Promise<boolean> {
    if (!canExtract.value) return false;
    return writePdf(path, selectedPages.value);
  }

  // --- Selection ---

  function isSelected(key: string): boolean {
    return selectedKeys.value.has(key);
  }

  function clearSelection(): void {
    if (selectedKeys.value.size > 0) selectedKeys.value = new Set();
    anchorKey.value = null;
  }

  function selectAll(): void {
    selectedKeys.value = new Set(pages.value.map(pageKey));
  }

  /** Applies a click on a page to the selection, the way Explorer does for files. */
  function clickPage(key: string, modifiers: ClickModifiers = {}): void {
    const keys = pages.value.map(pageKey);
    const index = keys.indexOf(key);
    if (index === -1) return;

    lastClickedKey.value = key;
    const anchorIndex = anchorKey.value === null ? -1 : keys.indexOf(anchorKey.value);
    if (modifiers.range && anchorIndex !== -1) {
      // The anchor stays, so another Shift+click re-draws the range from it.
      const [from, to] = anchorIndex < index ? [anchorIndex, index] : [index, anchorIndex];
      selectedKeys.value = new Set(keys.slice(from, to + 1));
      return;
    }

    if (modifiers.toggle) {
      const next = new Set(selectedKeys.value);
      if (!next.delete(key)) next.add(key);
      selectedKeys.value = next;
    } else {
      selectedKeys.value = new Set([key]);
    }
    anchorKey.value = key;
  }

  /** Drops selected pages that are no longer in the document. */
  function pruneSelection(): void {
    const existing = new Set(pages.value.map(pageKey));
    const kept = [...selectedKeys.value].filter((key) => existing.has(key));
    if (kept.length !== selectedKeys.value.size) selectedKeys.value = new Set(kept);
    if (anchorKey.value !== null && !existing.has(anchorKey.value)) anchorKey.value = null;
  }

  // --- Edits and history ---

  /** Installs a new `pages` array as one undoable step. */
  function commit(nextPages: PageRef[]): void {
    past.value = [...past.value, pages.value].slice(-HISTORY_LIMIT);
    future.value = [];
    pages.value = nextPages;
  }

  function deleteSelected(): void {
    if (selectedKeys.value.size === 0) return;
    commit(pages.value.filter((page) => !isSelected(pageKey(page))));
    clearSelection();
  }

  /**
   * Applies a drag: the page `key` was dropped at position `newIndex` of the
   * list. If that page is part of a multi-page selection, the whole selection
   * moves there as one block, keeping its internal order.
   */
  function movePage(key: string, newIndex: number): void {
    const current = pages.value;
    const oldIndex = current.findIndex((page) => pageKey(page) === key);
    if (oldIndex === -1 || newIndex < 0 || newIndex >= current.length) return;

    // The list as the drag left it: only the dragged page has moved.
    const moved = [...current];
    moved.splice(newIndex, 0, ...moved.splice(oldIndex, 1));

    let next = moved;
    if (isSelected(key) && selectedKeys.value.size > 1) {
      // Put the block where the dragged page landed among the other pages.
      const others = moved.filter((page) => !isSelected(pageKey(page)));
      const othersBefore = moved
        .slice(0, newIndex)
        .filter((page) => !isSelected(pageKey(page))).length;
      next = [
        ...others.slice(0, othersBefore),
        ...current.filter((page) => isSelected(pageKey(page))),
        ...others.slice(othersBefore),
      ];
    }

    if (next.every((page, index) => page === current[index])) return;
    commit(next);
  }

  /** Rotates the selected pages a quarter turn; the selection stays. */
  function rotateSelected(direction: "left" | "right"): void {
    if (selectedKeys.value.size === 0) return;
    const delta = direction === "right" ? 90 : 270;
    commit(
      pages.value.map((page) =>
        isSelected(pageKey(page))
          ? { ...page, rotation: ((page.rotation + delta) % 360) as Rotation }
          : page,
      ),
    );
  }

  function undo(): void {
    const previous = past.value[past.value.length - 1];
    if (!previous) return;
    past.value = past.value.slice(0, -1);
    future.value = [pages.value, ...future.value];
    pages.value = previous;
    pruneSelection();
  }

  function redo(): void {
    const next = future.value[0];
    if (!next) return;
    future.value = future.value.slice(1);
    past.value = [...past.value, pages.value];
    pages.value = next;
    pruneSelection();
  }

  return {
    pages,
    sources,
    filePath,
    fileName,
    hasDocument,
    dirty,
    openingName,
    savingName,
    errors,
    openPdf,
    addFiles,
    newFromFiles,
    insertBlankPage,
    clearErrors,
    canSave,
    canSaveAs,
    canExtract,
    save,
    saveAs,
    extractSelected,
    selectedKeys,
    selectedPages,
    selectedCount,
    focusedKey,
    isSelected,
    clickPage,
    selectAll,
    clearSelection,
    canUndo,
    canRedo,
    deleteSelected,
    movePage,
    rotateSelected,
    undo,
    redo,
  };
});
