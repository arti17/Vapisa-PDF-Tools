import { getDocument, GlobalWorkerOptions, PDFWorker, type PDFDocumentProxy } from "pdfjs-dist";
// `?url` makes Vite emit the worker as a separate file and gives us its URL.
import workerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";
import { ThumbCache, type Thumb } from "./cache";
import { FileProblemError, problemFromPdfjsError } from "./errors";
import { TaskQueue, type TaskHandle } from "./queue";
import { thumbRenderWidth } from "./thumbSize";
import type { PageRef, PageSize, Source } from "./types";

GlobalWorkerOptions.workerSrc = workerUrl;

/** Served by the pdfjs-assets plugin in vite.config.ts. */
const ASSETS_URL = "/pdfjs/";

const MAX_PARALLEL_RENDERS = 2;

const queue = new TaskQueue(MAX_PARALLEL_RENDERS);
const cache = new ThumbCache();
const inFlight = new Map<string, TaskHandle<Thumb>>();
/** Sources whose thumbnails must no longer be cached (a render may still be finishing). */
const released = new WeakSet<Source>();

// Left to itself pdf.js starts a worker thread for every document it opens.
// A document here can be made of many sources (each added file, image and
// blank page is one), so they all share one worker, started on first use.
// A shared worker also outlives the documents: closing one leaves it running.
let sharedWorker: PDFWorker | null = null;

function worker(): PDFWorker {
  // A worker whose thread has died (destroyed) cannot be reused.
  if (!sharedWorker || sharedWorker.destroyed) sharedWorker = new PDFWorker();
  return sharedWorker;
}

export interface LoadedPdf {
  doc: PDFDocumentProxy;
  pageCount: number;
  firstPageSize: PageSize;
}

/**
 * Parses a PDF. Rejects with a FileProblemError for files that cannot be
 * used: broken, needing a password, or protected against changes.
 */
export async function loadPdf(bytes: ArrayBuffer): Promise<LoadedPdf> {
  const doc = await openDocument(bytes);

  try {
    // A PDF has permission flags only when it is encrypted. Such a file can
    // be shown, but its pages cannot be copied into a new PDF on save, so
    // it is refused here rather than after the user has edited it.
    if ((await doc.getPermissions()) !== null) throw new FileProblemError("protected");

    const firstPage = await doc.getPage(1);
    const { width, height } = firstPage.getViewport({ scale: 1 });
    return { doc, pageCount: doc.numPages, firstPageSize: { width, height } };
  } catch (error) {
    closePdf(doc);
    throw error instanceof FileProblemError
      ? error
      : new FileProblemError(problemFromPdfjsError(error), error);
  }
}

async function openDocument(bytes: ArrayBuffer): Promise<PDFDocumentProxy> {
  const task = getDocument({
    // pdf.js transfers the buffer to its worker, which empties it on this
    // side. The original bytes are needed again to build the PDF on save, so
    // pdf.js gets a copy.
    data: new Uint8Array(bytes.slice(0)),
    worker: worker(),
    cMapUrl: `${ASSETS_URL}cmaps/`,
    cMapPacked: true,
    standardFontDataUrl: `${ASSETS_URL}standard_fonts/`,
    wasmUrl: `${ASSETS_URL}wasm/`,
    iccUrl: `${ASSETS_URL}iccs/`,
  });

  try {
    return await task.promise;
  } catch (error) {
    void task.destroy();
    throw new FileProblemError(problemFromPdfjsError(error), error);
  }
}

/** Stops the pdf.js worker of a document and frees its memory. */
export function closePdf(doc: PDFDocumentProxy): void {
  // In pdf.js 6 a document is closed through the task that loaded it.
  void doc.loadingTask.destroy();
}

function sourcePrefix(sourceId: string): string {
  return `${sourceId}:`;
}

function thumbKey(page: PageRef): string {
  return `${sourcePrefix(page.sourceId)}${page.pageIndex}:${page.rotation}`;
}

export function getCachedThumb(page: PageRef): Thumb | undefined {
  return cache.get(thumbKey(page));
}

/**
 * Returns the thumbnail for a page, rendering it if needed. The promise
 * resolves to null if the request was cancelled before rendering started or
 * the source was closed meanwhile.
 */
export function requestThumb(source: Source, page: PageRef): TaskHandle<Thumb> {
  const key = thumbKey(page);

  const cached = cache.get(key);
  if (cached) return { promise: Promise.resolve(cached), cancel: () => {} };

  const existing = inFlight.get(key);
  if (existing) return existing;

  const task = queue.add(() => renderThumb(source, page));
  const handle: TaskHandle<Thumb> = {
    cancel: task.cancel,
    promise: task.promise
      .then((thumb) => {
        if (thumb) cache.set(key, thumb);
        return thumb;
      })
      .finally(() => inFlight.delete(key)),
  };
  inFlight.set(key, handle);
  return handle;
}

async function renderThumb(source: Source, pageRef: PageRef): Promise<Thumb | null> {
  const page = await source.pdfjsDoc.getPage(pageRef.pageIndex + 1);
  try {
    // page.rotate is the rotation stored in the PDF itself.
    const rotation = (page.rotate + pageRef.rotation) % 360;
    const size = page.getViewport({ scale: 1, rotation });
    const viewport = page.getViewport({
      scale: thumbRenderWidth(window.devicePixelRatio || 1) / size.width,
      rotation,
    });

    const canvas = document.createElement("canvas");
    canvas.width = Math.ceil(viewport.width);
    canvas.height = Math.ceil(viewport.height);
    await page.render({ canvas, viewport }).promise;

    // A compressed image is kept instead of the canvas: hundreds of live
    // canvases would hold far more memory.
    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, "image/jpeg", 0.85),
    );
    releaseCanvas(canvas);

    if (!blob) throw new Error("Thumbnail encoding failed");
    if (released.has(source)) return null;
    return { url: URL.createObjectURL(blob), width: size.width, height: size.height };
  } finally {
    page.cleanup();
  }
}

// --- Large preview ---

/** Size of a page in PDF points, as it is shown: with both rotations applied. */
export async function pageSizeOf(source: Source, pageRef: PageRef): Promise<PageSize> {
  const page = await source.pdfjsDoc.getPage(pageRef.pageIndex + 1);
  const rotation = (page.rotate + pageRef.rotation) % 360;
  const { width, height } = page.getViewport({ scale: 1, rotation });
  return { width, height };
}

export interface PreviewRender {
  /** Resolves to the drawn canvas, or to null if the render was cancelled. */
  promise: Promise<HTMLCanvasElement | null>;
  /** Stops the render, also in the middle of drawing. */
  cancel(): void;
}

/**
 * Draws one page for the large preview. `pixelsPerPoint` is the canvas
 * resolution: the zoom times the screen's pixel ratio. Unlike thumbnails
 * this is not queued or cached: only one page is on screen, and a new
 * request replaces the old one.
 */
export function renderPreview(
  source: Source,
  pageRef: PageRef,
  pixelsPerPoint: number,
): PreviewRender {
  let cancelled = false;
  let stopDrawing: (() => void) | null = null;

  async function run(): Promise<HTMLCanvasElement | null> {
    const page = await source.pdfjsDoc.getPage(pageRef.pageIndex + 1);
    if (cancelled) return null;

    const rotation = (page.rotate + pageRef.rotation) % 360;
    const viewport = page.getViewport({ scale: pixelsPerPoint, rotation });
    const canvas = document.createElement("canvas");
    canvas.width = Math.ceil(viewport.width);
    canvas.height = Math.ceil(viewport.height);

    const task = page.render({ canvas, viewport });
    stopDrawing = () => task.cancel();
    try {
      await task.promise;
    } catch (error) {
      releaseCanvas(canvas);
      // A cancelled render rejects; that is the expected way for it to end.
      if (cancelled) return null;
      throw error;
    } finally {
      page.cleanup();
    }

    if (cancelled) {
      releaseCanvas(canvas);
      return null;
    }
    return canvas;
  }

  return {
    promise: run(),
    cancel() {
      cancelled = true;
      stopDrawing?.();
    },
  };
}

/** Frees a canvas's pixel memory right away instead of waiting for GC. */
export function releaseCanvas(canvas: HTMLCanvasElement): void {
  canvas.width = 0;
  canvas.height = 0;
}

/** Frees everything held for a source that is no longer part of the document. */
export function releaseSource(source: Source): void {
  released.add(source);
  cache.deleteByPrefix(sourcePrefix(source.id));
  closePdf(source.pdfjsDoc);
}
