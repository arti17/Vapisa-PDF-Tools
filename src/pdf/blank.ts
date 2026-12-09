import { PDFDocument } from "@cantoo/pdf-lib";
import { A4_LONG, A4_SHORT } from "./images";
import type { PageSize } from "./types";

/** Size of a blank page when there is no neighbouring page to copy it from. */
export const A4_PORTRAIT: PageSize = { width: A4_SHORT, height: A4_LONG };

/**
 * Makes a one-page PDF with nothing on the page. A blank page is then an
 * ordinary source, like a file that was added: the document model, undo and
 * saving need no special case for it.
 */
export async function blankPdf(size: PageSize): Promise<ArrayBuffer> {
  const doc = await PDFDocument.create();
  doc.addPage([size.width, size.height]);
  const saved = await doc.save();
  return saved.buffer.slice(saved.byteOffset, saved.byteOffset + saved.byteLength) as ArrayBuffer;
}
