import { describe, expect, it } from "vitest";
import {
  clampThumbSize,
  DEFAULT_THUMB_SIZE,
  MAX_THUMB_PIXELS,
  MAX_THUMB_SIZE,
  MIN_THUMB_SIZE,
  thumbRenderWidth,
} from "./thumbSize";

describe("clampThumbSize", () => {
  it("keeps a size within the range", () => {
    expect(clampThumbSize(200)).toBe(200);
  });

  it("limits a size to the range", () => {
    expect(clampThumbSize(5)).toBe(MIN_THUMB_SIZE);
    expect(clampThumbSize(5000)).toBe(MAX_THUMB_SIZE);
  });

  it("snaps to the slider step", () => {
    expect(clampThumbSize(163)).toBe(160);
    expect(clampThumbSize(166)).toBe(170);
  });

  it("reads a stored string", () => {
    expect(clampThumbSize("240")).toBe(240);
  });

  it("falls back to the default for anything that is not a number", () => {
    expect(clampThumbSize("large")).toBe(DEFAULT_THUMB_SIZE);
    expect(clampThumbSize(null)).toBe(DEFAULT_THUMB_SIZE);
    expect(clampThumbSize(Number.NaN)).toBe(DEFAULT_THUMB_SIZE);
  });
});

describe("thumbRenderWidth", () => {
  it("covers the largest thumbnail on an ordinary screen", () => {
    expect(thumbRenderWidth(1)).toBe(MAX_THUMB_SIZE);
  });

  it("stops growing on dense screens", () => {
    expect(thumbRenderWidth(1.25)).toBe(400);
    expect(thumbRenderWidth(2)).toBe(MAX_THUMB_PIXELS);
    expect(thumbRenderWidth(3)).toBe(MAX_THUMB_PIXELS);
  });

  it("never renders below the largest thumbnail", () => {
    expect(thumbRenderWidth(0.5)).toBe(MAX_THUMB_SIZE);
  });
});
