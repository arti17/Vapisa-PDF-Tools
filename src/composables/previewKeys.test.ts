import { describe, expect, it } from "vitest";
import { previewKeyAction } from "./previewKeys";

function press(fields: {
  key?: string;
  code?: string;
  ctrl?: boolean;
  meta?: boolean;
  shift?: boolean;
  alt?: boolean;
}) {
  return {
    key: fields.key ?? "",
    code: fields.code ?? "",
    ctrlKey: fields.ctrl ?? false,
    metaKey: fields.meta ?? false,
    shiftKey: fields.shift ?? false,
    altKey: fields.alt ?? false,
  };
}

describe("previewKeyAction on Windows", () => {
  const action = (fields: Parameters<typeof press>[0]) => previewKeyAction(press(fields), false);

  it("closes with Esc and Space", () => {
    expect(action({ key: "Escape", code: "Escape" })).toBe("close");
    expect(action({ key: " ", code: "Space" })).toBe("close");
  });

  it("moves between pages", () => {
    expect(action({ key: "ArrowLeft", code: "ArrowLeft" })).toBe("previous");
    expect(action({ key: "PageUp", code: "PageUp" })).toBe("previous");
    expect(action({ key: "ArrowRight", code: "ArrowRight" })).toBe("next");
    expect(action({ key: "PageDown", code: "PageDown" })).toBe("next");
    expect(action({ key: "Home", code: "Home" })).toBe("first");
    expect(action({ key: "End", code: "End" })).toBe("last");
  });

  it("zooms with Ctrl and the plus, minus and zero keys", () => {
    expect(action({ key: "=", code: "Equal", ctrl: true })).toBe("zoomIn");
    expect(action({ key: "+", code: "Equal", ctrl: true, shift: true })).toBe("zoomIn");
    expect(action({ key: "+", code: "NumpadAdd", ctrl: true })).toBe("zoomIn");
    expect(action({ key: "-", code: "Minus", ctrl: true })).toBe("zoomOut");
    expect(action({ key: "-", code: "NumpadSubtract", ctrl: true })).toBe("zoomOut");
    expect(action({ key: "0", code: "Digit0", ctrl: true })).toBe("fitPage");
  });

  it("rotates with the same keys as the grid", () => {
    expect(action({ key: "l", code: "KeyL", ctrl: true })).toBe("rotateLeft");
    expect(action({ key: "к", code: "KeyR", ctrl: true })).toBe("rotateRight");
    expect(action({ key: "R", code: "KeyR", ctrl: true, shift: true })).toBeNull();
  });

  it("leaves the other keys to the rest of the app", () => {
    expect(action({ key: "z", code: "KeyZ", ctrl: true })).toBeNull();
    expect(action({ key: "s", code: "KeyS", ctrl: true })).toBeNull();
    expect(action({ key: "Delete", code: "Delete" })).toBeNull();
    expect(action({ key: "ArrowDown", code: "ArrowDown" })).toBeNull();
    expect(action({ key: "ArrowLeft", code: "ArrowLeft", alt: true })).toBeNull();
    expect(action({ key: "=", code: "Equal" })).toBeNull();
    expect(action({ key: "=", code: "Equal", meta: true })).toBeNull();
  });
});

describe("previewKeyAction on macOS", () => {
  it("uses Cmd instead of Ctrl", () => {
    expect(previewKeyAction(press({ key: "=", code: "Equal", meta: true }), true)).toBe("zoomIn");
    expect(previewKeyAction(press({ key: "=", code: "Equal", ctrl: true }), true)).toBeNull();
  });
});
