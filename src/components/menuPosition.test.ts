import { describe, expect, it } from "vitest";
import { menuPosition } from "./menuPosition";

const menu = { width: 200, height: 180 };
const viewport = { width: 1000, height: 700 };

describe("menuPosition", () => {
  it("opens at the pointer when there is room", () => {
    expect(menuPosition({ x: 300, y: 200 }, menu, viewport)).toEqual({ x: 300, y: 200 });
  });

  it("opens to the left of the pointer at the right edge", () => {
    expect(menuPosition({ x: 950, y: 200 }, menu, viewport)).toEqual({ x: 750, y: 200 });
  });

  it("opens above the pointer at the bottom edge", () => {
    expect(menuPosition({ x: 300, y: 650 }, menu, viewport)).toEqual({ x: 300, y: 470 });
  });

  it("flips both ways in the bottom right corner", () => {
    expect(menuPosition({ x: 990, y: 690 }, menu, viewport)).toEqual({ x: 790, y: 510 });
  });

  it("keeps a gap to the top left corner", () => {
    expect(menuPosition({ x: 0, y: 0 }, menu, viewport)).toEqual({ x: 4, y: 4 });
  });

  it("stays inside a window smaller than the menu", () => {
    const position = menuPosition({ x: 100, y: 100 }, menu, { width: 150, height: 120 });
    expect(position).toEqual({ x: 4, y: 4 });
  });
});
