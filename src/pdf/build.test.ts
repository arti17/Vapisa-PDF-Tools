// @vitest-environment node
import { degrees, PDFDocument } from "@cantoo/pdf-lib";
import { describe, expect, it } from "vitest";
import { buildPdf, ProtectedPdfError } from "./build";
import type { PageRef, Rotation } from "./types";

/**
 * Makes a real PDF whose pages can be told apart by width: page `i` of a
 * source with base width `w` is `w + i` points wide.
 */
async function makeSource(
  baseWidth: number,
  pageCount: number,
  setup?: (doc: PDFDocument) => void | Promise<void>,
): Promise<{ bytes: ArrayBuffer }> {
  const doc = await PDFDocument.create();
  for (let index = 0; index < pageCount; index++) doc.addPage([baseWidth + index, 800]);
  await setup?.(doc);
  const saved = await doc.save();
  return { bytes: saved.buffer.slice(saved.byteOffset, saved.byteOffset + saved.byteLength) };
}

function ref(sourceId: string, pageIndex: number, rotation: Rotation = 0): PageRef {
  return { sourceId, pageIndex, rotation };
}

async function describeOutput(bytes: Uint8Array) {
  const doc = await PDFDocument.load(bytes);
  return doc
    .getPages()
    .map((page) => ({ width: page.getWidth(), rotation: page.getRotation().angle }));
}

describe("buildPdf", () => {
  it("writes the pages in document order, skipping deleted ones", async () => {
    const sources = new Map([["a", await makeSource(100, 5)]]);

    const output = await buildPdf([ref("a", 4), ref("a", 0), ref("a", 2)], sources);

    expect((await describeOutput(output)).map((page) => page.width)).toEqual([104, 100, 102]);
  });

  it("applies the user's rotation", async () => {
    const sources = new Map([["a", await makeSource(100, 4)]]);

    const output = await buildPdf(
      [ref("a", 0), ref("a", 1, 90), ref("a", 2, 180), ref("a", 3, 270)],
      sources,
    );

    expect((await describeOutput(output)).map((page) => page.rotation)).toEqual([0, 90, 180, 270]);
  });

  it("adds the user's rotation to the rotation stored in the source page", async () => {
    const sources = new Map([
      [
        "a",
        await makeSource(100, 3, (doc) => {
          doc.getPage(0).setRotation(degrees(90));
          doc.getPage(1).setRotation(degrees(270));
          doc.getPage(2).setRotation(degrees(-90));
        }),
      ],
    ]);

    const output = await buildPdf([ref("a", 0, 90), ref("a", 1, 180), ref("a", 2)], sources);

    expect((await describeOutput(output)).map((page) => page.rotation)).toEqual([180, 90, 270]);
  });

  it("interleaves pages from several sources", async () => {
    const sources = new Map([
      ["a", await makeSource(100, 3)],
      ["b", await makeSource(200, 3)],
    ]);

    const output = await buildPdf(
      [ref("b", 2), ref("a", 0), ref("b", 0, 90), ref("a", 2)],
      sources,
    );

    expect(await describeOutput(output)).toEqual([
      { width: 202, rotation: 0 },
      { width: 100, rotation: 0 },
      { width: 200, rotation: 90 },
      { width: 102, rotation: 0 },
    ]);
  });

  it("can write the same source page twice with different rotations", async () => {
    const sources = new Map([["a", await makeSource(100, 2)]]);

    const output = await buildPdf([ref("a", 1), ref("a", 1, 90)], sources);

    expect(await describeOutput(output)).toEqual([
      { width: 101, rotation: 0 },
      { width: 101, rotation: 90 },
    ]);
  });

  it("does not modify the source bytes", async () => {
    const source = await makeSource(100, 2);
    const before = new Uint8Array(source.bytes).slice();

    await buildPdf([ref("a", 1, 90)], new Map([["a", source]]));

    expect(new Uint8Array(source.bytes)).toEqual(before);
  });

  it("keeps the title and author of the source and sets the producer", async () => {
    const sources = new Map([
      [
        "a",
        await makeSource(100, 1, (doc) => {
          doc.setTitle("Annual report");
          doc.setAuthor("Vapisa");
        }),
      ],
    ]);

    const output = await PDFDocument.load(await buildPdf([ref("a", 0)], sources), {
      updateMetadata: false,
    });

    expect(output.getTitle()).toBe("Annual report");
    expect(output.getAuthor()).toBe("Vapisa");
    expect(output.getProducer()).toBe("Vapisa PDF Tools");
  });

  it("rejects a password-protected source with ProtectedPdfError", async () => {
    const sources = new Map([
      [
        "a",
        await makeSource(100, 1, (doc) => {
          doc.encrypt({ userPassword: "secret", ownerPassword: "owner" });
        }),
      ],
    ]);

    await expect(buildPdf([ref("a", 0)], sources)).rejects.toBeInstanceOf(ProtectedPdfError);
  });

  it("rejects an empty page list and an unknown source", async () => {
    const sources = new Map([["a", await makeSource(100, 1)]]);

    await expect(buildPdf([], sources)).rejects.toThrow("at least one page");
    await expect(buildPdf([ref("missing", 0)], sources)).rejects.toThrow("Unknown source");
  });
});
