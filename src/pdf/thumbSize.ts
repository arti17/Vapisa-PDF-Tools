/** Thumbnail width on screen, in CSS pixels. The slider in the toolbar moves within these. */
export const MIN_THUMB_SIZE = 100;
export const MAX_THUMB_SIZE = 320;
export const DEFAULT_THUMB_SIZE = 160;
export const THUMB_SIZE_STEP = 10;

/**
 * Thumbnails are rendered once, at this many pixels across at most, and the
 * slider only changes how large they are shown. Rendering each size anew
 * would redraw every page on every move of the slider.
 */
export const MAX_THUMB_PIXELS = 480;

/** Width in pixels to render a thumbnail at on a screen with this pixel ratio. */
export function thumbRenderWidth(pixelRatio: number): number {
  return Math.min(Math.round(MAX_THUMB_SIZE * Math.max(pixelRatio, 1)), MAX_THUMB_PIXELS);
}

/** Brings any value (also a broken stored one) to a size the slider can show. */
export function clampThumbSize(value: unknown): number {
  const size = typeof value === "number" ? value : Number.parseFloat(String(value));
  if (!Number.isFinite(size)) return DEFAULT_THUMB_SIZE;
  const stepped = Math.round(size / THUMB_SIZE_STEP) * THUMB_SIZE_STEP;
  return Math.min(Math.max(stepped, MIN_THUMB_SIZE), MAX_THUMB_SIZE);
}
