import { onBeforeUnmount, onMounted } from "vue";
import { useDocumentStore } from "../stores/document";
import { useViewStore } from "../stores/view";

/** Shortcuts that edit the document; these are handled by the store. */
type EditAction =
  | "delete"
  | "rotateLeft"
  | "rotateRight"
  | "undo"
  | "redo"
  | "selectAll"
  | "clearSelection"
  | "preview";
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
    if (event.code === "Space") return "preview";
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

/** Keys of the large preview that are shown in its tooltips. */
type PreviewKeyLabel =
  "closePreview" | "previousPage" | "nextPage" | "zoomIn" | "zoomOut" | "fitPage";

/**
 * The i18n key of the key combination to show in a tooltip for an action,
 * e.g. "shortcuts.windows.undo" ("Ctrl+Z"). The names of the keys are in
 * en.json like every other string.
 */
export function shortcutLabelKey(
  action: ShortcutAction | PreviewKeyLabel,
  mac: boolean = isMac,
): string {
  return `shortcuts.${mac ? "mac" : "windows"}.${action}`;
}

/** Inputs that are not typed into; a shortcut pressed while one has focus still works. */
const NON_TEXT_INPUT_TYPES = ["range", "checkbox", "radio", "button"];

/** True if the key press is being typed into a field. */
export function isTextInput(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target instanceof HTMLInputElement) return !NON_TEXT_INPUT_TYPES.includes(target.type);
  return target.isContentEditable || ["TEXTAREA", "SELECT"].includes(target.tagName);
}

/** True if Space pressed on this element already means "press it". */
export function isPressable(target: EventTarget | null): boolean {
  return target instanceof HTMLElement && target.closest("button, a[href], input") !== null;
}

/**
 * What still works while the large preview covers the grid. The preview has
 * its own keys (see previewKeys.ts); the rest would change pages the user
 * cannot see.
 */
const ACTIONS_DURING_PREVIEW: ReadonlySet<ShortcutAction> = new Set([
  "save",
  "saveAs",
  "undo",
  "redo",
  "about",
]);

/** Handles the keyboard shortcuts while the component is mounted. */
export function useShortcuts(appActions: Record<AppAction, () => void>): void {
  const store = useDocumentStore();
  const view = useViewStore();

  const run: Record<ShortcutAction, () => void> = {
    ...appActions,
    delete: () => store.deleteSelected(),
    rotateLeft: () => store.rotateSelected("left"),
    rotateRight: () => store.rotateSelected("right"),
    undo: () => store.undo(),
    redo: () => store.redo(),
    selectAll: () => store.selectAll(),
    clearSelection: () => store.clearSelection(),
    preview: () => {
      if (store.focusedKey !== null) view.openPreview(store.focusedKey);
    },
  };

  function onKeydown(event: KeyboardEvent): void {
    if (isTextInput(event.target)) return;
    // While a modal dialog (About) is open, keys belong to the dialog:
    // Delete must not remove pages behind it.
    if (document.querySelector("dialog[open]")) return;
    const action = shortcutAction(event);
    if (!action) return;
    // Space on a focused button presses that button, as everywhere else.
    if (action === "preview" && isPressable(event.target)) return;
    // Also stops the webview's own handling: without this Ctrl+R reloads the
    // page, Ctrl+A selects the interface text, Ctrl+S offers to save the
    // page as HTML and F1 opens the browser's help.
    event.preventDefault();
    if (view.previewKey !== null && !ACTIONS_DURING_PREVIEW.has(action)) return;
    run[action]();
  }

  onMounted(() => window.addEventListener("keydown", onKeydown));
  onBeforeUnmount(() => window.removeEventListener("keydown", onKeydown));
}
