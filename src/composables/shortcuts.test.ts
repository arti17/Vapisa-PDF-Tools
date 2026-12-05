import { describe, expect, it } from "vitest";
import en from "../i18n/en.json";
import { shortcutAction, shortcutLabelKey, type ShortcutAction } from "./shortcuts";

/** A key press; only the given fields differ from "no modifiers". */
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

describe("shortcutAction on Windows", () => {
  const action = (fields: Parameters<typeof press>[0]) => shortcutAction(press(fields), false);

  it("maps the Ctrl shortcuts", () => {
    expect(action({ key: "z", code: "KeyZ", ctrl: true })).toBe("undo");
    expect(action({ key: "y", code: "KeyY", ctrl: true })).toBe("redo");
    expect(action({ key: "Z", code: "KeyZ", ctrl: true, shift: true })).toBe("redo");
    expect(action({ key: "a", code: "KeyA", ctrl: true })).toBe("selectAll");
    expect(action({ key: "l", code: "KeyL", ctrl: true })).toBe("rotateLeft");
    expect(action({ key: "r", code: "KeyR", ctrl: true })).toBe("rotateRight");
    expect(action({ key: "o", code: "KeyO", ctrl: true })).toBe("open");
    expect(action({ key: "s", code: "KeyS", ctrl: true })).toBe("save");
    expect(action({ key: "S", code: "KeyS", ctrl: true, shift: true })).toBe("saveAs");
  });

  it("maps the keys without modifiers", () => {
    expect(action({ key: "Delete", code: "Delete" })).toBe("delete");
    expect(action({ key: "Backspace", code: "Backspace" })).toBe("delete");
    expect(action({ key: "Escape", code: "Escape" })).toBe("clearSelection");
    expect(action({ key: "F1", code: "F1" })).toBe("about");
  });

  it("works with a non-Latin keyboard layout", () => {
    // Russian layout: the Z key types "я", the R key types "к".
    expect(action({ key: "я", code: "KeyZ", ctrl: true })).toBe("undo");
    expect(action({ key: "к", code: "KeyR", ctrl: true })).toBe("rotateRight");
  });

  it("ignores everything else", () => {
    expect(action({ key: "z", code: "KeyZ" })).toBeNull();
    expect(action({ key: "z", code: "KeyZ", meta: true })).toBeNull();
    expect(action({ key: "z", code: "KeyZ", ctrl: true, alt: true })).toBeNull();
    expect(action({ key: "R", code: "KeyR", ctrl: true, shift: true })).toBeNull();
    expect(action({ key: "p", code: "KeyP", ctrl: true })).toBeNull();
    expect(action({ key: "Delete", code: "Delete", ctrl: true })).toBeNull();
    expect(action({ key: "Delete", code: "Delete", shift: true })).toBeNull();
  });
});

describe("shortcutAction on macOS", () => {
  const action = (fields: Parameters<typeof press>[0]) => shortcutAction(press(fields), true);

  it("uses Cmd instead of Ctrl", () => {
    expect(action({ key: "z", code: "KeyZ", meta: true })).toBe("undo");
    expect(action({ key: "z", code: "KeyZ", meta: true, shift: true })).toBe("redo");
    expect(action({ key: "r", code: "KeyR", meta: true })).toBe("rotateRight");
    expect(action({ key: "z", code: "KeyZ", ctrl: true })).toBeNull();
  });
});

describe("shortcutLabelKey", () => {
  it("points at the key names for each platform", () => {
    expect(shortcutLabelKey("undo", false)).toBe("shortcuts.windows.undo");
    expect(shortcutLabelKey("undo", true)).toBe("shortcuts.mac.undo");
  });

  it("has a label in en.json for every action shown in a tooltip, on both platforms", () => {
    const shown: ShortcutAction[] = [
      "open",
      "save",
      "saveAs",
      "undo",
      "redo",
      "rotateLeft",
      "rotateRight",
      "delete",
      "about",
    ];
    for (const action of shown) {
      expect(en.shortcuts.windows).toHaveProperty(action);
      expect(en.shortcuts.mac).toHaveProperty(action);
    }
    expect(en.shortcuts.windows.undo).toBe("Ctrl+Z");
  });
});
