import { defineStore } from "pinia";
import { computed, markRaw, ref, shallowRef } from "vue";
import { readFile } from "../ipc";
import { closePdf, loadPdf, releaseSource } from "../pdf/render";
import type { PageRef, Source } from "../pdf/types";

/** An error to show to the user: an i18n key plus its parameters. */
export interface DocumentError {
  key: "errors.openFailed" | "errors.notPdf";
  name?: string;
}

/** File name from a Windows or POSIX path. */
export function baseName(path: string): string {
  return path.split(/[\\/]/).pop() || path;
}

export function isPdfPath(path: string): boolean {
  return path.toLowerCase().endsWith(".pdf");
}

export const useDocumentStore = defineStore("document", () => {
  /** The document itself: edits only ever change this array. */
  const pages = ref<PageRef[]>([]);
  // shallowRef + markRaw: sources hold megabytes of bytes and a pdf.js
  // document, which must not be wrapped in Vue's reactive proxies.
  const sources = shallowRef<Map<string, Source>>(new Map());
  const filePath = ref<string | null>(null);
  const dirty = ref(false);
  /** Name of the file being opened, or null when idle. */
  const openingName = ref<string | null>(null);
  const error = ref<DocumentError | null>(null);

  const fileName = computed(() => (filePath.value ? baseName(filePath.value) : null));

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
      dirty.value = false;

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

  return {
    pages,
    sources,
    filePath,
    fileName,
    dirty,
    openingName,
    error,
    openPdf,
    openDropped,
    clearError,
  };
});
