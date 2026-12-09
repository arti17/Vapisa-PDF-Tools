import { describe, expect, it } from "vitest";
import { everyN, everyPage, parseRanges } from "./split";

describe("everyPage", () => {
  it("makes one part per page", () => {
    expect(everyPage(3)).toEqual([
      { from: 1, to: 1 },
      { from: 2, to: 2 },
      { from: 3, to: 3 },
    ]);
  });
});

describe("everyN", () => {
  it("cuts the document into equal parts", () => {
    expect(everyN(6, 2)).toEqual([
      { from: 1, to: 2 },
      { from: 3, to: 4 },
      { from: 5, to: 6 },
    ]);
  });

  it("gives the last part what is left", () => {
    expect(everyN(7, 3)).toEqual([
      { from: 1, to: 3 },
      { from: 4, to: 6 },
      { from: 7, to: 7 },
    ]);
  });

  it("makes one part when the size covers the whole document", () => {
    expect(everyN(4, 10)).toEqual([{ from: 1, to: 4 }]);
  });

  it("makes nothing for a size that is not a positive whole number", () => {
    expect(everyN(4, 0)).toEqual([]);
    expect(everyN(4, -2)).toEqual([]);
    expect(everyN(4, 1.5)).toEqual([]);
    expect(everyN(4, Number.NaN)).toEqual([]);
  });
});

describe("parseRanges", () => {
  it("reads pages and ranges", () => {
    expect(parseRanges("1-3, 4-10, 12", 12)).toEqual({
      parts: [
        { from: 1, to: 3 },
        { from: 4, to: 10 },
        { from: 12, to: 12 },
      ],
    });
  });

  it("is relaxed about spaces, separators and a trailing comma", () => {
    expect(parseRanges(" 1 - 2 ;3,, 5,", 5)).toEqual({
      parts: [
        { from: 1, to: 2 },
        { from: 3, to: 3 },
        { from: 5, to: 5 },
      ],
    });
  });

  it("accepts the dashes that word processors put in place of a hyphen", () => {
    expect(parseRanges("1–2, 3—4", 4)).toEqual({
      parts: [
        { from: 1, to: 2 },
        { from: 3, to: 4 },
      ],
    });
  });

  it("allows any order and overlapping ranges", () => {
    expect(parseRanges("5-6, 1-5", 6)).toEqual({
      parts: [
        { from: 5, to: 6 },
        { from: 1, to: 5 },
      ],
    });
  });

  it("reports empty input", () => {
    expect(parseRanges("", 5)).toEqual({ problem: { kind: "empty" } });
    expect(parseRanges(" , ", 5)).toEqual({ problem: { kind: "empty" } });
  });

  it("reports text that is not a range", () => {
    expect(parseRanges("1-3, abc", 5)).toEqual({ problem: { kind: "invalid", text: "abc" } });
    expect(parseRanges("3-", 5)).toEqual({ problem: { kind: "invalid", text: "3-" } });
    expect(parseRanges("1-2-3", 5)).toEqual({ problem: { kind: "invalid", text: "1-2-3" } });
    expect(parseRanges("1.5", 5)).toEqual({ problem: { kind: "invalid", text: "1.5" } });
    expect(parseRanges("1 2", 5)).toEqual({ problem: { kind: "invalid", text: "1 2" } });
  });

  it("reports a range that runs backwards", () => {
    expect(parseRanges("4-2", 5)).toEqual({ problem: { kind: "reversed", text: "4-2" } });
  });

  it("reports pages the document does not have", () => {
    expect(parseRanges("1-3, 15", 12)).toEqual({
      problem: { kind: "outOfRange", page: 15, pageCount: 12 },
    });
    expect(parseRanges("10-14", 12)).toEqual({
      problem: { kind: "outOfRange", page: 14, pageCount: 12 },
    });
    expect(parseRanges("0-2", 12)).toEqual({
      problem: { kind: "outOfRange", page: 0, pageCount: 12 },
    });
  });

  it("reports the same range given twice", () => {
    expect(parseRanges("1-2, 3, 1-2", 5)).toEqual({
      problem: { kind: "duplicate", text: "1-2" },
    });
    expect(parseRanges("3, 3-3", 5)).toEqual({ problem: { kind: "duplicate", text: "3-3" } });
  });
});
