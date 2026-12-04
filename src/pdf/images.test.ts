// @vitest-environment node
import { PDFDocument } from "@cantoo/pdf-lib";
import { describe, expect, it } from "vitest";
import {
  A4_LONG,
  A4_SHORT,
  fitToA4,
  imageKindOf,
  imageMatrix,
  imageToPdf,
  readExifOrientation,
  type ExifOrientation,
} from "./images";
import {
  exifSegment,
  IMAGE_HEIGHT,
  IMAGE_WIDTH,
  jpegBytes,
  jpegWithOrientation,
  pngBytes,
  toArrayBuffer,
} from "./testImages";

describe("imageKindOf", () => {
  it("recognizes JPEG and PNG by extension, whatever the case", () => {
    expect(imageKindOf("C:\\scans\\page.JPG")).toBe("jpeg");
    expect(imageKindOf("/scans/page.jpeg")).toBe("jpeg");
    expect(imageKindOf("/scans/page.Png")).toBe("png");
  });

  it("returns null for anything else", () => {
    expect(imageKindOf("/scans/page.pdf")).toBeNull();
    expect(imageKindOf("/scans/photo.heic")).toBeNull();
    expect(imageKindOf("/scans/jpg")).toBeNull();
  });
});

describe("readExifOrientation", () => {
  it("reads every orientation value, in both byte orders", () => {
    for (let orientation = 1; orientation <= 8; orientation++) {
      expect(readExifOrientation(jpegWithOrientation(orientation, false))).toBe(orientation);
      expect(readExifOrientation(jpegWithOrientation(orientation, true))).toBe(orientation);
    }
  });

  it("returns 1 when the EXIF data has no orientation tag", () => {
    // The fixture as written by an image tool: EXIF present, orientation absent.
    expect(readExifOrientation(jpegBytes())).toBe(1);
  });

  it("returns 1 for values outside 1-8", () => {
    expect(readExifOrientation(jpegWithOrientation(0))).toBe(1);
    expect(readExifOrientation(jpegWithOrientation(9))).toBe(1);
  });

  it("returns 1 for data that is not a JPEG or is cut short", () => {
    expect(readExifOrientation(pngBytes())).toBe(1);
    expect(readExifOrientation(new Uint8Array())).toBe(1);
    expect(readExifOrientation(jpegWithOrientation(6).subarray(0, 20))).toBe(1);
    // An EXIF header that promises a directory far beyond the data.
    const broken = jpegWithOrientation(6);
    new DataView(broken.buffer).setUint32(2 + 10 + 4, 0xffffff);
    expect(readExifOrientation(broken)).toBe(1);
  });

  it("reads a view that does not start at the beginning of its buffer", () => {
    const jpeg = jpegWithOrientation(8);
    const padded = new Uint8Array(jpeg.length + 7);
    padded.set(jpeg, 7);

    expect(readExifOrientation(padded.subarray(7))).toBe(8);
    expect(exifSegment(8)).toHaveLength(36);
  });
});

describe("fitToA4", () => {
  it("uses a portrait page for tall and square images", () => {
    expect(fitToA4(600, 900)).toMatchObject({ pageWidth: A4_SHORT, pageHeight: A4_LONG });
    expect(fitToA4(500, 500)).toMatchObject({ pageWidth: A4_SHORT, pageHeight: A4_LONG });
  });

  it("uses a landscape page for wide images", () => {
    expect(fitToA4(900, 600)).toMatchObject({ pageWidth: A4_LONG, pageHeight: A4_SHORT });
  });

  it("scales the image to touch the page edges on its tighter side, centered", () => {
    // Much wider than A4 landscape: full width, centered vertically.
    const wide = fitToA4(4000, 1000);
    expect(wide.width).toBeCloseTo(A4_LONG);
    expect(wide.height).toBeCloseTo(A4_LONG / 4);
    expect(wide.x).toBeCloseTo(0);
    expect(wide.y).toBeCloseTo((A4_SHORT - A4_LONG / 4) / 2);

    // Much taller than A4 portrait: full height, centered horizontally.
    const tall = fitToA4(1000, 4000);
    expect(tall.height).toBeCloseTo(A4_LONG);
    expect(tall.width).toBeCloseTo(A4_LONG / 4);
    expect(tall.x).toBeCloseTo((A4_SHORT - A4_LONG / 4) / 2);
    expect(tall.y).toBeCloseTo(0);
  });

  it("keeps the image proportions and enlarges small images", () => {
    const small = fitToA4(40, 20);

    expect(small.width / small.height).toBeCloseTo(2);
    expect(small.width).toBeCloseTo(A4_LONG);
  });
});

describe("imageMatrix", () => {
  const placement = { x: 10, y: 20, width: 100, height: 50 };

  /** Where the matrix puts a point of the stored image's unit square. */
  function apply(orientation: ExifOrientation, u: number, v: number): [number, number] {
    const [a, b, c, d, e, f] = imageMatrix(orientation, placement);
    return [a * u + c * v + e, b * u + d * v + f];
  }

  // Corners of the placement rectangle on the page.
  const bottomLeft = [10, 20];
  const bottomRight = [110, 20];
  const topLeft = [10, 70];
  const topRight = [110, 70];

  // For each orientation: where the stored image's top-left corner (u=0, v=1)
  // and top-right corner (u=1, v=1) must end up. These follow from the EXIF
  // definition, which says where the stored first row and first column are
  // in the upright picture.
  it.each([
    [1, topLeft, topRight],
    [2, topRight, topLeft],
    [3, bottomRight, bottomLeft],
    [4, bottomLeft, bottomRight],
    [5, topLeft, bottomLeft],
    [6, topRight, bottomRight],
    [7, bottomRight, topRight],
    [8, bottomLeft, topLeft],
  ] as const)(
    "orientation %i puts the stored top edge where it belongs",
    (orientation, left, right) => {
      expect(apply(orientation, 0, 1)).toEqual(left);
      expect(apply(orientation, 1, 1)).toEqual(right);
    },
  );

  it("always covers exactly the placement rectangle", () => {
    for (let orientation = 1; orientation <= 8; orientation++) {
      const corners = [
        apply(orientation as ExifOrientation, 0, 0),
        apply(orientation as ExifOrientation, 1, 0),
        apply(orientation as ExifOrientation, 0, 1),
        apply(orientation as ExifOrientation, 1, 1),
      ];
      expect(Math.min(...corners.map(([x]) => x))).toBe(10);
      expect(Math.max(...corners.map(([x]) => x))).toBe(110);
      expect(Math.min(...corners.map(([, y]) => y))).toBe(20);
      expect(Math.max(...corners.map(([, y]) => y))).toBe(70);
    }
  });
});

describe("imageToPdf", () => {
  async function pageSize(pdf: ArrayBuffer): Promise<[number, number]> {
    const doc = await PDFDocument.load(pdf);
    expect(doc.getPageCount()).toBe(1);
    const { width, height } = doc.getPage(0).getSize();
    return [width, height];
  }

  it("puts a wide PNG on a landscape A4 page", async () => {
    expect(IMAGE_WIDTH).toBeGreaterThan(IMAGE_HEIGHT);

    const pdf = await imageToPdf(toArrayBuffer(pngBytes()), "png");

    expect(await pageSize(pdf)).toEqual([A4_LONG, A4_SHORT]);
  });

  it("puts a wide JPEG on a landscape A4 page", async () => {
    const pdf = await imageToPdf(toArrayBuffer(jpegBytes()), "jpeg");

    expect(await pageSize(pdf)).toEqual([A4_LONG, A4_SHORT]);
  });

  it("uses a portrait page when EXIF says the wide JPEG is a turned portrait photo", async () => {
    for (const orientation of [5, 6, 7, 8]) {
      const pdf = await imageToPdf(toArrayBuffer(jpegWithOrientation(orientation)), "jpeg");
      expect(await pageSize(pdf)).toEqual([A4_SHORT, A4_LONG]);
    }
    for (const orientation of [2, 3, 4]) {
      const pdf = await imageToPdf(toArrayBuffer(jpegWithOrientation(orientation)), "jpeg");
      expect(await pageSize(pdf)).toEqual([A4_LONG, A4_SHORT]);
    }
  });

  it("embeds JPEG data as it is, without recompression", async () => {
    const jpeg = jpegBytes();
    const pdf = new Uint8Array(await imageToPdf(toArrayBuffer(jpeg), "jpeg"));

    // The last 64 bytes of the JPEG appear verbatim somewhere in the PDF.
    const tail = jpeg.subarray(jpeg.length - 64);
    const found = pdf.some((_, start) => tail.every((byte, index) => pdf[start + index] === byte));
    expect(found).toBe(true);
  });

  it("rejects data that is not an image", async () => {
    await expect(imageToPdf(toArrayBuffer(new Uint8Array([1, 2, 3, 4])), "png")).rejects.toThrow();
  });
});
