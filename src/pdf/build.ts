import { degrees, EncryptedPDFError, PDFDocument } from "@cantoo/pdf-lib";
import type { PageRef, Source } from "./types";

/** A source PDF is encrypted, so its pages cannot be copied into a new file. */
export class ProtectedPdfError extends Error {
  constructor() {
    super("The PDF is password-protected");
    this.name = "ProtectedPdfError";
  }
}

const PRODUCER = "Vapisa PDF Tools";

function normalizeAngle(angle: number): number {
  return ((angle % 360) + 360) % 360;
}

async function loadSource(bytes: ArrayBuffer): Promise<PDFDocument> {
  try {
    // updateMetadata: false keeps pdf-lib from stamping the source with
    // today's date; the source is only read from.
    return await PDFDocument.load(bytes, { updateMetadata: false });
  } catch (error) {
    if (error instanceof EncryptedPDFError) throw new ProtectedPdfError();
    throw error;
  }
}

/**
 * Builds a new PDF from page references. This is the only place where the
 * document model turns into real PDF bytes; the sources are not modified.
 *
 * Page content is copied as-is. Document-level features (bookmarks, form
 * fields, links between pages) are not carried over.
 */
export async function buildPdf(
  pages: readonly PageRef[],
  sources: ReadonlyMap<string, Pick<Source, "bytes">>,
): Promise<Uint8Array> {
  if (pages.length === 0) throw new Error("A PDF needs at least one page");

  const output = await PDFDocument.create();

  // Copy each source's pages in one call: pdf-lib then shares fonts and
  // images between pages of the same source instead of duplicating them.
  const indicesBySource = new Map<string, number[]>();
  for (const page of pages) {
    const indices = indicesBySource.get(page.sourceId) ?? [];
    indices.push(page.pageIndex);
    indicesBySource.set(page.sourceId, indices);
  }

  // Copies per source, in the order they were requested.
  const copiesBySource = new Map<string, ReturnType<PDFDocument["getPages"]>>();
  let firstSource: PDFDocument | null = null;
  for (const [sourceId, indices] of indicesBySource) {
    const source = sources.get(sourceId);
    if (!source) throw new Error(`Unknown source ${sourceId}`);
    const sourceDoc = await loadSource(source.bytes);
    firstSource ??= sourceDoc;
    copiesBySource.set(sourceId, await output.copyPages(sourceDoc, indices));
  }

  for (const page of pages) {
    const copy = copiesBySource.get(page.sourceId)!.shift()!;
    // The user's rotation is added to the rotation stored in the source page.
    copy.setRotation(degrees(normalizeAngle(copy.getRotation().angle + page.rotation)));
    output.addPage(copy);
  }

  // Keep the descriptive metadata of the document the first page came from.
  if (firstSource) {
    const title = firstSource.getTitle();
    const author = firstSource.getAuthor();
    const subject = firstSource.getSubject();
    if (title) output.setTitle(title);
    if (author) output.setAuthor(author);
    if (subject) output.setSubject(subject);
  }
  output.setProducer(PRODUCER);

  return output.save();
}
