import { onBeforeUnmount, onMounted } from "vue";
import { useDocumentStore } from "../stores/document";

/** Shortcuts that edit the document; these are handled by the store. */
type EditAction =
  "delete" | "rotateLeft" | "rotateRight" | "undo" | "redo" | "selectAll" | "clearSelection";
/** Shortcuts that need dialogs; whoever calls useShortcuts supplies the handlers. */
type FileAction = "open" | "save" | "saveAs";
export type ShortcutAction = EditAction | FileAction;

type KeyInfo = Pick<KeyboardEvent, "key" | "code" | "ctrlKey" | "metaKey" | "shiftKey" | "altKey">;

/** The app targets Windows; on a Mac (development) Cmd stands in for Ctrl. */
export const isMac = typeof navigator !== "undefined" && /Mac/i.test(navigator.platform);

/** Maps a key press to an action, or null if it is not a shortcut. */
export function shortcutAction(event: KeyInfo, mac: boolean = isMac): ShortcutAction | null {
  if (event.altKey) return null;
  const primary = mac ? event.metaKey && !event.ctrlKey : event.ctrlKey && !event.metaKey;
  const anyModifier = event.ctrlKey || event.metaKey;

  if (!anyModifier && !event.shiftKey) {
    if (event.key === "Delete" || event.key === "Backspace") return "delete";
    if (event.key === "Escape") return "clearSelection";
    return null;
  }
  if (!primary) return null;

  // Letters are matched by physical key (`code`), not by `key`: with a
  // non-Latin keyboard layout `key` is a different character, and Ctrl+Z
  // must keep working.
  if (event.shiftKey) {
    if (event.code === "KeyZ") return "redo";
    if (event.code === "KeyS") return "saveAs";
    return null;
  }
  switch (event.code) {
    case "KeyO":
      return "open";
    case "KeyS":
      return "save";
    case "KeyZ":
      return "undo";
    case "KeyY":
      return "redo";
    case "KeyA":
      return "selectAll";
    case "KeyL":
      return "rotateLeft";
    case "KeyR":
      return "rotateRight";
    default:
      return null;
  }
}

const WINDOWS_LABELS: Partial<Record<ShortcutAction, string>> = {
  open: "Ctrl+O",
  save: "Ctrl+S",
  saveAs: "Ctrl+Shift+S",
  delete: "Del",
  rotateLeft: "Ctrl+L",
  rotateRight: "Ctrl+R",
  undo: "Ctrl+Z",
  redo: "Ctrl+Y",
};

const MAC_LABELS: Partial<Record<ShortcutAction, string>> = {
  open: "⌘O",
  save: "⌘S",
  saveAs: "⇧⌘S",
  delete: "⌫",
  rotateLeft: "⌘L",
  rotateRight: "⌘R",
  undo: "⌘Z",
  redo: "⇧⌘Z",
};

/** Key combination to show in a tooltip, e.g. "Ctrl+Z". */
export function shortcutLabel(action: ShortcutAction, mac: boolean = isMac): string {
  return (mac ? MAC_LABELS : WINDOWS_LABELS)[action] ?? "";
}

function isTextInput(target: EventTarget | null): boolean {
  return (
    target instanceof HTMLElement &&
    (target.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName))
  );
}

/** Handles the keyboard shortcuts while the component is mounted. */
export function useShortcuts(fileActions: Record<FileAction, () => void>): void {
  const store = useDocumentStore();

  const run: Record<ShortcutAction, () => void> = {
    ...fileActions,
    delete: () => store.deleteSelected(),
    rotateLeft: () => store.rotateSelected("left"),
    rotateRight: () => store.rotateSelected("right"),
    undo: () => store.undo(),
    redo: () => store.redo(),
    selectAll: () => store.selectAll(),
    clearSelection: () => store.clearSelection(),
  };

  function onKeydown(event: KeyboardEvent): void {
    if (isTextInput(event.target)) return;
    const action = shortcutAction(event);
    if (!action) return;
    // Also stops the webview's own handling: without this Ctrl+R reloads the
    // page, Ctrl+A selects the interface text and Ctrl+S offers to save the
    // page as HTML.
    event.preventDefault();
    run[action]();
  }

  onMounted(() => window.addEventListener("keydown", onKeydown));
  onBeforeUnmount(() => window.removeEventListener("keydown", onKeydown));
}
