import {
  concatTransformationMatrix,
  drawObject,
  PDFDocument,
  popGraphicsState,
  pushGraphicsState,
} from "@cantoo/pdf-lib";

export type ImageKind = "jpeg" | "png";

/** A4 in PDF points (1/72 inch). */
export const A4_SHORT = 595.28;
export const A4_LONG = 841.89;

/** Image type by file extension, or null if the file is not a supported image. */
export function imageKindOf(path: string): ImageKind | null {
  const lower = path.toLowerCase();
  if (lower.endsWith(".jpg") || lower.endsWith(".jpeg")) return "jpeg";
  if (lower.endsWith(".png")) return "png";
  return null;
}

/**
 * EXIF orientation: how the stored pixels must be turned or mirrored to be
 * shown upright. Cameras do not rotate the pixels of a portrait photo; they
 * store them as shot and write this number instead.
 * 1 = as stored, 3 = upside down, 6 and 8 = quarter turns, the even values
 * and 5, 7 are mirrored variants.
 */
export type ExifOrientation = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8;

const ORIENTATION_TAG = 0x0112;

/**
 * Reads the EXIF orientation of a JPEG. Returns 1 (as stored) when there is
 * no EXIF data or it cannot be parsed; a photo is never rejected because of
 * broken metadata.
 */
export function readExifOrientation(bytes: Uint8Array): ExifOrientation {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  // A JPEG starts with the SOI marker FF D8, followed by segments:
  // FF xx, then a 2-byte length that includes the length field itself.
  if (view.byteLength < 4 || view.getUint16(0) !== 0xffd8) return 1;

  let offset = 2;
  while (offset + 4 <= view.byteLength) {
    if (view.getUint8(offset) !== 0xff) return 1;
    const marker = view.getUint8(offset + 1);
    // Start of scan: the compressed image follows, there is no metadata after it.
    if (marker === 0xda) return 1;
    const length = view.getUint16(offset + 2);
    if (length < 2) return 1;

    // EXIF lives in an APP1 segment whose data starts with "Exif\0\0".
    const isExif =
      marker === 0xe1 &&
      offset + 10 <= view.byteLength &&
      view.getUint32(offset + 4) === 0x45786966 &&
      view.getUint16(offset + 8) === 0;
    if (isExif) return orientationFromTiff(view, offset + 10, offset + 2 + length);

    offset += 2 + length;
  }
  return 1;
}

/** EXIF data is a small TIFF file: a header, then a directory of tagged values. */
function orientationFromTiff(view: DataView, start: number, end: number): ExifOrientation {
  const limit = Math.min(end, view.byteLength);
  if (start + 8 > limit) return 1;

  // "II" = little-endian, "MM" = big-endian.
  const byteOrder = view.getUint16(start);
  if (byteOrder !== 0x4949 && byteOrder !== 0x4d4d) return 1;
  const littleEndian = byteOrder === 0x4949;

  const directory = start + view.getUint32(start + 4, littleEndian);
  if (directory + 2 > limit) return 1;
  const entryCount = view.getUint16(directory, littleEndian);

  // Each entry is 12 bytes: tag (2), type (2), count (4), value (4).
  for (let index = 0; index < entryCount; index++) {
    const entry = directory + 2 + index * 12;
    if (entry + 12 > limit) return 1;
    if (view.getUint16(entry, littleEndian) !== ORIENTATION_TAG) continue;
    const value = view.getUint16(entry + 8, littleEndian);
    return value >= 1 && value <= 8 ? (value as ExifOrientation) : 1;
  }
  return 1;
}

export interface Placement {
  pageWidth: number;
  pageHeight: number;
  /** Where the upright image goes on the page, in points from the bottom-left corner. */
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * Lays an image of the given upright size out on an A4 page: landscape for
 * wide images, portrait otherwise; scaled to fit entirely, centered.
 */
export function fitToA4(imageWidth: number, imageHeight: number): Placement {
  const landscape = imageWidth > imageHeight;
  const pageWidth = landscape ? A4_LONG : A4_SHORT;
  const pageHeight = landscape ? A4_SHORT : A4_LONG;

  const scale = Math.min(pageWidth / imageWidth, pageHeight / imageHeight);
  const width = imageWidth * scale;
  const height = imageHeight * scale;
  return {
    pageWidth,
    pageHeight,
    x: (pageWidth - width) / 2,
    y: (pageHeight - height) / 2,
    width,
    height,
  };
}

/**
 * For each orientation: how a point (u, v) of the stored image maps to a
 * point (s, t) of the upright image, both in a unit square with the origin
 * at the bottom-left. Written as s = su*u + sv*v + s0, t = tu*u + tv*v + t0.
 */
const ORIENTATION_MAPS: Record<ExifOrientation, [number, number, number, number, number, number]> =
  {
    //  su  sv  s0  tu  tv  t0
    1: [1, 0, 0, 0, 1, 0],
    2: [-1, 0, 1, 0, 1, 0],
    3: [-1, 0, 1, 0, -1, 1],
    4: [1, 0, 0, 0, -1, 1],
    5: [0, -1, 1, -1, 0, 1],
    6: [0, 1, 0, -1, 0, 1],
    7: [0, 1, 0, 1, 0, 0],
    8: [0, -1, 1, 1, 0, 0],
  };

/**
 * The PDF transformation matrix [a b c d e f] that draws the stored image
 * upright inside the placement rectangle. A PDF image is always drawn into
 * the unit square; the matrix stretches, turns and moves that square.
 */
export function imageMatrix(
  orientation: ExifOrientation,
  placement: Pick<Placement, "x" | "y" | "width" | "height">,
): [number, number, number, number, number, number] {
  const [su, sv, s0, tu, tv, t0] = ORIENTATION_MAPS[orientation];
  const { x, y, width, height } = placement;
  return [width * su, height * tu, width * sv, height * tv, x + width * s0, y + height * t0];
}

/**
 * Wraps an image in a one-page A4 PDF. From then on the image is an ordinary
 * PDF source: the same code renders its thumbnail and copies it on save.
 * JPEG data is embedded as it is, without recompression.
 */
export async function imageToPdf(bytes: ArrayBuffer, kind: ImageKind): Promise<ArrayBuffer> {
  const doc = await PDFDocument.create();
  const image = kind === "jpeg" ? await doc.embedJpg(bytes) : await doc.embedPng(bytes);
  const orientation = kind === "jpeg" ? readExifOrientation(new Uint8Array(bytes)) : 1;

  // Orientations 5-8 are quarter turns: the upright image is as wide as the
  // stored one is tall.
  const turned = orientation >= 5;
  const placement = fitToA4(
    turned ? image.height : image.width,
    turned ? image.width : image.height,
  );

  const page = doc.addPage([placement.pageWidth, placement.pageHeight]);
  const imageName = page.node.newXObject("Image", image.ref);
  page.pushOperators(
    pushGraphicsState(),
    concatTransformationMatrix(...imageMatrix(orientation, placement)),
    drawObject(imageName),
    popGraphicsState(),
  );

  const saved = await doc.save();
  return saved.buffer.slice(saved.byteOffset, saved.byteOffset + saved.byteLength) as ArrayBuffer;
}
