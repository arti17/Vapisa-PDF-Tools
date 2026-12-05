import { onBeforeUnmount, onMounted } from "vue";
import { useDocumentStore } from "../stores/document";

/** Shortcuts that edit the document; these are handled by the store. */
type EditAction =
  "delete" | "rotateLeft" | "rotateRight" | "undo" | "redo" | "selectAll" | "clearSelection";
/** Shortcuts that need dialogs; whoever calls useShortcuts supplies the handlers. */
type AppAction = "open" | "save" | "saveAs" | "about";
export type ShortcutAction = EditAction | AppAction;

type KeyInfo = Pick<KeyboardEvent, "key" | "code" | "ctrlKey" | "metaKey" | "shiftKey" | "altKey">;

/** The app targets Windows; on a Mac (development) Cmd stands in for Ctrl. */
export const isMac = typeof navigator !== "undefined" && /Mac/i.test(navigator.platform);

/** Maps a key press to an action, or null if it is not a shortcut. */
export function shortcutAction(event: KeyInfo, mac: boolean = isMac): ShortcutAction | null {
  if (event.altKey) return null;
  const primary = mac ? event.metaKey && !event.ctrlKey : event.ctrlKey && !event.metaKey;
  const anyModifier = event.ctrlKey || event.metaKey;

  if (!anyModifier && !event.shiftKey) {
    if (event.key === "F1") return "about";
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

/**
 * The i18n key of the key combination to show in a tooltip for an action,
 * e.g. "shortcuts.windows.undo" ("Ctrl+Z"). The names of the keys are in
 * en.json like every other string.
 */
export function shortcutLabelKey(action: ShortcutAction, mac: boolean = isMac): string {
  return `shortcuts.${mac ? "mac" : "windows"}.${action}`;
}

function isTextInput(target: EventTarget | null): boolean {
  return (
    target instanceof HTMLElement &&
    (target.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName))
  );
}

/** Handles the keyboard shortcuts while the component is mounted. */
export function useShortcuts(appActions: Record<AppAction, () => void>): void {
  const store = useDocumentStore();

  const run: Record<ShortcutAction, () => void> = {
    ...appActions,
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
    // While a modal dialog (About) is open, keys belong to the dialog:
    // Delete must not remove pages behind it.
    if (document.querySelector("dialog[open]")) return;
    const action = shortcutAction(event);
    if (!action) return;
    // Also stops the webview's own handling: without this Ctrl+R reloads the
    // page, Ctrl+A selects the interface text, Ctrl+S offers to save the
    // page as HTML and F1 opens the browser's help.
    event.preventDefault();
    run[action]();
  }

  onMounted(() => window.addEventListener("keydown", onKeydown));
  onBeforeUnmount(() => window.removeEventListener("keydown", onKeydown));
}
