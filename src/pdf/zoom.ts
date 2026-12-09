import type { PageSize } from "./types";

/**
 * Zoom of the large page preview. A scale is CSS pixels per PDF point; a PDF
 * point is 1/72 inch and a CSS pixel 1/96 inch, so "100%" is 96/72.
 */
export const ACTUAL_SIZE = 96 / 72;
export const MIN_SCALE = 0.1 * ACTUAL_SIZE;
export const MAX_SCALE = 8 * ACTUAL_SIZE;

/** "page" and "width" follow the window size; "custom" is a scale the user chose. */
export type ZoomMode = "page" | "width" | "custom";

/** The zoom buttons move through these percentages. */
const ZOOM_LEVELS = [10, 25, 50, 75, 100, 125, 150, 200, 300, 400, 600, 800];

export function clampScale(scale: number): number {
  return Math.min(Math.max(scale, MIN_SCALE), MAX_SCALE);
}

/** The scale at which a page fits the area whole ("page") or across ("width"). */
export function fitScale(mode: "page" | "width", page: PageSize, area: PageSize): number {
  if (page.width <= 0 || page.height <= 0 || area.width <= 0 || area.height <= 0) {
    return ACTUAL_SIZE;
  }
  const byWidth = area.width / page.width;
  const scale = mode === "width" ? byWidth : Math.min(byWidth, area.height / page.height);
  return clampScale(scale);
}

export function zoomPercent(scale: number): number {
  return Math.round((scale / ACTUAL_SIZE) * 100);
}

/** The next zoom level above (direction 1) or below (-1) the current scale. */
export function stepScale(scale: number, direction: 1 | -1): number {
  const percent = (scale / ACTUAL_SIZE) * 100;
  // Half a percent of slack: a scale that sits on a level moves to the next
  // one instead of "stepping" to itself because of rounding.
  const next =
    direction === 1
      ? ZOOM_LEVELS.find((level) => level > percent + 0.5)
      : ZOOM_LEVELS.findLast((level) => level < percent - 0.5);
  return next === undefined ? clampScale(scale) : (next / 100) * ACTUAL_SIZE;
}

/** Scale after a Ctrl+wheel step or a touchpad pinch; `deltaY` is the wheel event's. */
export function wheelScale(scale: number, deltaY: number): number {
  // A mouse wheel notch is about 100, so one notch is roughly 20%. A pinch
  // sends many small deltas, which makes it smooth.
  return clampScale(scale * Math.exp(-deltaY * 0.002));
}

/**
 * How many canvas pixels to use per CSS pixel for a page shown at the given
 * size: the screen's ratio, lowered when the canvas would exceed `maxPixels`
 * (a deeply zoomed page would otherwise take hundreds of megabytes).
 */
export function renderPixelRatio(
  size: PageSize,
  devicePixelRatio: number,
  maxPixels: number,
): number {
  const ratio = Math.max(devicePixelRatio, 1);
  const pixels = size.width * size.height * ratio * ratio;
  return pixels <= maxPixels ? ratio : ratio * Math.sqrt(maxPixels / pixels);
}
