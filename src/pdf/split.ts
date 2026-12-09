/** A run of pages that becomes one file: 1-based positions, both ends included. */
export interface Part {
  from: number;
  to: number;
}

/** Why the text typed into the ranges field cannot be used. */
export type RangeProblem =
  | { kind: "empty" }
  /** Not a page or a range, e.g. "abc" or "3-". */
  | { kind: "invalid"; text: string }
  /** The range runs backwards, e.g. "7-3". */
  | { kind: "reversed"; text: string }
  /** A page number the document does not have. */
  | { kind: "outOfRange"; page: number; pageCount: number }
  /** The same range twice: both files would get the same name. */
  | { kind: "duplicate"; text: string };

export type RangesResult = { parts: Part[] } | { problem: RangeProblem };

/** One file per page. */
export function everyPage(pageCount: number): Part[] {
  return everyN(pageCount, 1);
}

/** Files of `size` pages each; the last one gets what is left. */
export function everyN(pageCount: number, size: number): Part[] {
  if (!Number.isInteger(size) || size < 1) return [];
  const parts: Part[] = [];
  for (let from = 1; from <= pageCount; from += size) {
    parts.push({ from, to: Math.min(from + size - 1, pageCount) });
  }
  return parts;
}

// One page ("12") or a range ("4-10"). Word processors turn "-" into a dash,
// so pasted text may contain one.
const RANGE = /^(\d+)(?:\s*[-–—]\s*(\d+))?$/;

/**
 * Reads ranges such as "1-3, 4-10, 12". They may be in any order and may
 * overlap; pages that no range mentions are simply not written.
 */
export function parseRanges(text: string, pageCount: number): RangesResult {
  const tokens = text
    .split(/[,;]/)
    .map((token) => token.trim())
    .filter((token) => token !== "");
  if (tokens.length === 0) return { problem: { kind: "empty" } };

  const parts: Part[] = [];
  for (const token of tokens) {
    const match = RANGE.exec(token);
    if (!match) return { problem: { kind: "invalid", text: token } };

    const from = Number(match[1]);
    const to = match[2] === undefined ? from : Number(match[2]);
    if (from > to) return { problem: { kind: "reversed", text: token } };
    // Checked in this order so the message names the number that is wrong.
    if (from < 1) return { problem: { kind: "outOfRange", page: from, pageCount } };
    if (to > pageCount) return { problem: { kind: "outOfRange", page: to, pageCount } };
    if (parts.some((part) => part.from === from && part.to === to)) {
      return { problem: { kind: "duplicate", text: token } };
    }
    parts.push({ from, to });
  }
  return { parts };
}
