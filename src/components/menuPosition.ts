interface Point {
  x: number;
  y: number;
}

interface Size {
  width: number;
  height: number;
}

/** Gap kept between a menu and the edge of the window. */
const MARGIN = 4;

/**
 * Where to put the top left corner of a context menu opened at `point`: at
 * the pointer, or on its other side when there is no room to the right or
 * below, and always inside the window.
 */
export function menuPosition(point: Point, menu: Size, viewport: Size): Point {
  return {
    x: place(point.x, menu.width, viewport.width),
    y: place(point.y, menu.height, viewport.height),
  };
}

function place(pointer: number, size: number, available: number): number {
  const fits = pointer + size + MARGIN <= available;
  const position = fits ? pointer : pointer - size;
  const max = Math.max(available - size - MARGIN, MARGIN);
  return Math.min(Math.max(position, MARGIN), max);
}
