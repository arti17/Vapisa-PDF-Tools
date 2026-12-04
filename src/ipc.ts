// Thin wrappers over Tauri APIs. Components and stores import from here, so
// the rest of the frontend does not depend on Tauri directly and tests can
// mock this one module.
import { invoke } from "@tauri-apps/api/core";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import { open } from "@tauri-apps/plugin-dialog";

/** Reads a file through the Rust `read_file` command. Bytes arrive as binary, not JSON. */
export function readFile(path: string): Promise<ArrayBuffer> {
  return invoke<ArrayBuffer>("read_file", { path });
}

/** Shows the native "Open" dialog for one PDF. Resolves to null if the user cancels. */
export function pickPdfFile(filterName: string): Promise<string | null> {
  return open({
    multiple: false,
    directory: false,
    filters: [{ name: filterName, extensions: ["pdf"] }],
  });
}

export type FileDropEvent =
  { type: "hover" } | { type: "leave" } | { type: "drop"; paths: string[] };

/**
 * Listens for files dragged from the OS into the window. Tauri's own event is
 * used instead of the HTML5 drop event because only it gives real file paths.
 * Resolves to a function that stops listening.
 */
export function onFileDrop(handler: (event: FileDropEvent) => void): Promise<() => void> {
  return getCurrentWebview().onDragDropEvent(({ payload }) => {
    if (payload.type === "drop") handler({ type: "drop", paths: payload.paths });
    else if (payload.type === "leave") handler({ type: "leave" });
    else handler({ type: "hover" });
  });
}
