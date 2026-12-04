import { defineStore } from "pinia";
import { computed, markRaw, ref, shallowRef } from "vue";
import { readFile } from "../ipc";
import { closePdf, loadPdf, releaseSource } from "../pdf/render";
import { pageKey, type PageRef, type Rotation, type Source } from "../pdf/types";

/** An error to show to the user: an i18n key plus its parameters. */
export interface DocumentError {
  key: "errors.openFailed" | "errors.notPdf";
  name?: string;
}

/** How a click on a page changes the selection. */
export interface ClickModifiers {
  /** Ctrl+click: add or remove this page. */
  toggle?: boolean;
  /** Shift+click: select everything between the anchor and this page. */
  range?: boolean;
}

/** How many edits can be undone. */
export const HISTORY_LIMIT = 100;

/** File name from a Windows or POSIX path. */
export function baseName(path: string): string {
  return path.split(/[\\/]/).pop() || path;
}

export function isPdfPath(path: string): boolean {
  return path.toLowerCase().endsWith(".pdf");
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
  const error = ref<DocumentError | null>(null);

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

  const fileName = computed(() => (filePath.value ? baseName(filePath.value) : null));
  const hasDocument = computed(() => filePath.value !== null);
  // Undo and redo put the very same array objects back, so comparing by
  // identity is enough: undoing every edit makes the document clean again.
  const dirty = computed(() => pages.value !== savedPages.value);
  const canUndo = computed(() => past.value.length > 0);
  const canRedo = computed(() => future.value.length > 0);
  const selectedCount = computed(() => selectedKeys.value.size);

  // Each open gets a number; a result is applied only if no newer open has
  // started since, so a slow file cannot replace one opened after it.
  let lastOpenId = 0;

  /** Opens a PDF, replacing the current document. On failure the current document stays. */
  async function openPdf(path: string): Promise<void> {
    const openId = ++lastOpenId;
    const name = baseName(path);
    openingName.value = name;
    error.value = null;

    try {
      const bytes = await readFile(path);
      const { doc, pageCount, firstPageSize } = await loadPdf(bytes);
      if (openId !== lastOpenId) {
        closePdf(doc);
        return;
      }

      const source: Source = markRaw({
        id: crypto.randomUUID(),
        path,
        bytes,
        pdfjsDoc: doc,
        kind: "pdf",
        pageCount,
        firstPageSize,
      });

      const previousSources = sources.value;
      sources.value = new Map([[source.id, source]]);
      pages.value = Array.from({ length: pageCount }, (_, pageIndex) => ({
        sourceId: source.id,
        pageIndex,
        rotation: 0,
      }));
      filePath.value = path;
      savedPages.value = pages.value;
      past.value = [];
      future.value = [];
      clearSelection();

      for (const previous of previousSources.values()) releaseSource(previous);
    } catch (cause) {
      console.error(`Failed to open ${path}`, cause);
      if (openId === lastOpenId) error.value = { key: "errors.openFailed", name };
    } finally {
      if (openId === lastOpenId) openingName.value = null;
    }
  }

  /** Opens the first PDF among dropped files; other files are ignored. */
  async function openDropped(paths: string[]): Promise<void> {
    const pdfPath = paths.find(isPdfPath);
    if (pdfPath) await openPdf(pdfPath);
    else if (paths.length > 0) error.value = { key: "errors.notPdf" };
  }

  function clearError(): void {
    error.value = null;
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
    error,
    openPdf,
    openDropped,
    clearError,
    selectedKeys,
    selectedCount,
    isSelected,
    clickPage,
    selectAll,
    clearSelection,
    canUndo,
    canRedo,
    deleteSelected,
    rotateSelected,
    undo,
    redo,
  };
});
