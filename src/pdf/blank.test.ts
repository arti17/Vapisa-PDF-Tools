// @vitest-environment node
import { PDFDocument } from "@cantoo/pdf-lib";
import { describe, expect, it } from "vitest";
import { A4_PORTRAIT, blankPdf } from "./blank";
import { buildPdf } from "./build";

describe("blankPdf", () => {
  it("makes a PDF with one empty page of the given size", async () => {
    const doc = await PDFDocument.load(await blankPdf({ width: 300, height: 500 }));

    expect(doc.getPageCount()).toBe(1);
    expect(doc.getPage(0).getSize()).toEqual({ width: 300, height: 500 });
  });

  it("can be saved as part of a document, also rotated", async () => {
    const bytes = await blankPdf(A4_PORTRAIT);
    const built = await buildPdf(
      [
        { sourceId: "blank", pageIndex: 0, rotation: 0 },
        { sourceId: "blank", pageIndex: 0, rotation: 90 },
      ],
      new Map([["blank", { bytes }]]),
    );

    const doc = await PDFDocument.load(built);
    expect(doc.getPageCount()).toBe(2);
    expect(doc.getPage(0).getWidth()).toBeCloseTo(595.28);
    expect(doc.getPage(1).getRotation().angle).toBe(90);
  });
});
