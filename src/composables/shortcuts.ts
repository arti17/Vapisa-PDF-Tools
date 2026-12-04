import { onBeforeUnmount, onMounted } from "vue";
import { useDocumentStore } from "../stores/document";

export type ShortcutAction =
  "delete" | "rotateLeft" | "rotateRight" | "undo" | "redo" | "selectAll" | "clearSelection";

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
  if (event.shiftKey) return event.code === "KeyZ" ? "redo" : null;
  switch (event.code) {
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
  delete: "Del",
  rotateLeft: "Ctrl+L",
  rotateRight: "Ctrl+R",
  undo: "Ctrl+Z",
  redo: "Ctrl+Y",
};

const MAC_LABELS: Partial<Record<ShortcutAction, string>> = {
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

/** Wires the keyboard shortcuts to the document store while the component is mounted. */
export function useShortcuts(): void {
  const store = useDocumentStore();

  const run: Record<ShortcutAction, () => void> = {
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
    // page and Ctrl+A selects the interface text.
    event.preventDefault();
    run[action]();
  }

  onMounted(() => window.addEventListener("keydown", onKeydown));
  onBeforeUnmount(() => window.removeEventListener("keydown", onKeydown));
}
