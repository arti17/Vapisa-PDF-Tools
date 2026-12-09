import { describe, expect, it } from "vitest";
import {
  ACTUAL_SIZE,
  clampScale,
  fitScale,
  MAX_SCALE,
  MIN_SCALE,
  renderPixelRatio,
  stepScale,
  wheelScale,
  zoomPercent,
} from "./zoom";

const A4 = { width: 595, height: 842 };

describe("fitScale", () => {
  it("fits a portrait page by height in a wide area", () => {
    expect(fitScale("page", A4, { width: 1000, height: 421 })).toBeCloseTo(0.5);
  });

  it("fits a page by width in a narrow area", () => {
    expect(fitScale("page", A4, { width: 297.5, height: 2000 })).toBeCloseTo(0.5);
  });

  it("fits the width even when the page is then taller than the area", () => {
    expect(fitScale("width", A4, { width: 1190, height: 300 })).toBeCloseTo(2);
  });

  it("stays within the zoom limits", () => {
    expect(fitScale("page", A4, { width: 1, height: 1 })).toBe(MIN_SCALE);
    expect(fitScale("width", { width: 10, height: 10 }, { width: 5000, height: 5000 })).toBe(
      MAX_SCALE,
    );
  });

  it("falls back to actual size before the sizes are known", () => {
    expect(fitScale("page", A4, { width: 0, height: 0 })).toBe(ACTUAL_SIZE);
    expect(fitScale("page", { width: 0, height: 0 }, { width: 500, height: 500 })).toBe(
      ACTUAL_SIZE,
    );
  });
});

describe("zoomPercent", () => {
  it("is 100 at actual size", () => {
    expect(zoomPercent(ACTUAL_SIZE)).toBe(100);
    expect(zoomPercent(ACTUAL_SIZE * 1.5)).toBe(150);
  });
});

describe("stepScale", () => {
  it("moves to the next level from a level", () => {
    expect(zoomPercent(stepScale(ACTUAL_SIZE, 1))).toBe(125);
    expect(zoomPercent(stepScale(ACTUAL_SIZE, -1))).toBe(75);
  });

  it("moves to the nearest level from in between", () => {
    expect(zoomPercent(stepScale(ACTUAL_SIZE * 0.87, 1))).toBe(100);
    expect(zoomPercent(stepScale(ACTUAL_SIZE * 0.87, -1))).toBe(75);
  });

  it("stops at the ends", () => {
    expect(stepScale(MAX_SCALE, 1)).toBe(MAX_SCALE);
    expect(stepScale(MIN_SCALE, -1)).toBe(MIN_SCALE);
  });

  it("is undone by a step back", () => {
    const zoomedIn = stepScale(ACTUAL_SIZE * 2, 1);
    expect(zoomPercent(stepScale(zoomedIn, -1))).toBe(200);
  });
});

describe("wheelScale", () => {
  it("zooms in when the wheel turns away from the user", () => {
    expect(wheelScale(1, -100)).toBeGreaterThan(1);
    expect(wheelScale(1, 100)).toBeLessThan(1);
  });

  it("is undone by the opposite turn", () => {
    expect(wheelScale(wheelScale(1, -100), 100)).toBeCloseTo(1);
  });

  it("stays within the zoom limits", () => {
    expect(wheelScale(MAX_SCALE, -5000)).toBe(MAX_SCALE);
    expect(wheelScale(MIN_SCALE, 5000)).toBe(MIN_SCALE);
  });
});

describe("clampScale", () => {
  it("leaves a scale within the limits alone", () => {
    expect(clampScale(1)).toBe(1);
  });
});

describe("renderPixelRatio", () => {
  it("uses the screen's ratio for a small canvas", () => {
    expect(renderPixelRatio({ width: 800, height: 1000 }, 2, 16_000_000)).toBe(2);
  });

  it("lowers the ratio to keep a large canvas within the limit", () => {
    const size = { width: 4000, height: 4000 };
    const ratio = renderPixelRatio(size, 2, 16_000_000);
    expect(ratio).toBeCloseTo(1);
    expect(size.width * size.height * ratio * ratio).toBeCloseTo(16_000_000);
  });

  it("treats a ratio below 1 as 1", () => {
    expect(renderPixelRatio({ width: 100, height: 100 }, 0.5, 16_000_000)).toBe(1);
  });
});
