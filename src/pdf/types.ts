import type { PDFDocumentProxy } from "pdfjs-dist";

export type Rotation = 0 | 90 | 180 | 270;

/** One page of the edited document: a reference into a source, never a copy of it. */
export interface PageRef {
  sourceId: string;
  pageIndex: number;
  /** Extra rotation applied by the user, on top of the page's own rotation. */
  rotation: Rotation;
}

/**
 * Identifies a page within the document, whatever its position or rotation.
 * Unique as long as the same source page is not in the document twice.
 */
export function pageKey(page: PageRef): string {
  return `${page.sourceId}:${page.pageIndex}`;
}

export interface PageSize {
  width: number;
  height: number;
}

/** A file loaded into memory. Its bytes are never mutated. */
export interface Source {
  id: string;
  path: string;
  bytes: ArrayBuffer;
  pdfjsDoc: PDFDocumentProxy;
  kind: "pdf" | "image";
  pageCount: number;
  /** Size of the first page; used for thumbnail placeholders before a page is rendered. */
  firstPageSize: PageSize;
}
