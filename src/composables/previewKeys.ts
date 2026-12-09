import { isMac } from "./shortcuts";

export type PreviewAction =
  | "close"
  | "previous"
  | "next"
  | "first"
  | "last"
  | "zoomIn"
  | "zoomOut"
  | "fitPage"
  | "rotateLeft"
  | "rotateRight";

type KeyInfo = Pick<KeyboardEvent, "key" | "code" | "ctrlKey" | "metaKey" | "shiftKey" | "altKey">;

/** Maps a key press to an action of the large page preview, or null. */
export function previewKeyAction(event: KeyInfo, mac: boolean = isMac): PreviewAction | null {
  if (event.altKey) return null;
  const primary = mac ? event.metaKey && !event.ctrlKey : event.ctrlKey && !event.metaKey;
  const anyModifier = event.ctrlKey || event.metaKey;

  if (!anyModifier) {
    // Space closes as well as opens, so a page can be peeked at and put away
    // with the same key.
    if (event.shiftKey) return null;
    if (event.key === "Escape" || event.code === "Space") return "close";
    if (event.key === "ArrowLeft" || event.key === "PageUp") return "previous";
    if (event.key === "ArrowRight" || event.key === "PageDown") return "next";
    if (event.key === "Home") return "first";
    if (event.key === "End") return "last";
    return null;
  }
  if (!primary) return null;

  // Matched by physical key, like the other shortcuts. "Equal" is the key
  // that carries "+"; Shift is allowed because some layouts need it for "+".
  switch (event.code) {
    case "Equal":
    case "NumpadAdd":
      return "zoomIn";
    case "Minus":
    case "NumpadSubtract":
      return "zoomOut";
    case "Digit0":
    case "Numpad0":
      return "fitPage";
    case "KeyL":
      return event.shiftKey ? null : "rotateLeft";
    case "KeyR":
      return event.shiftKey ? null : "rotateRight";
    default:
      return null;
  }
}
