// Thin wrappers over Tauri APIs. Components and stores import from here, so
// the rest of the frontend does not depend on Tauri directly and tests can
// mock this one module.
import { getVersion } from "@tauri-apps/api/app";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { message, open, save } from "@tauri-apps/plugin-dialog";
import { relaunch } from "@tauri-apps/plugin-process";
import { check } from "@tauri-apps/plugin-updater";

/** The app version from tauri.conf.json, e.g. "0.1.0". */
export function appVersion(): Promise<string> {
  return getVersion();
}

/** Reads a file through the Rust `read_file` command. Bytes arrive as binary, not JSON. */
export function readFile(path: string): Promise<ArrayBuffer> {
  return invoke<ArrayBuffer>("read_file", { path });
}

/**
 * Writes a file through the Rust `write_file` command, replacing it atomically.
 * The bytes are the raw request body; the path goes in a header, URL-encoded
 * because headers are ASCII only.
 */
export function writeFile(path: string, bytes: Uint8Array): Promise<void> {
  return invoke<void>("write_file", bytes, {
    headers: { "x-file-path": encodeURIComponent(path) },
  });
}

/** Shows the native "Open" dialog for one PDF. Resolves to null if the user cancels. */
export function pickPdfFile(filterName: string): Promise<string | null> {
  return open({
    multiple: false,
    directory: false,
    filters: [{ name: filterName, extensions: ["pdf"] }],
  });
}

/** Shows the native "Open" dialog for any number of PDFs and images. Resolves to [] on cancel. */
export async function pickFilesToAdd(filterName: string): Promise<string[]> {
  const paths = await open({
    multiple: true,
    directory: false,
    filters: [{ name: filterName, extensions: ["pdf", "jpg", "jpeg", "png"] }],
  });
  return paths ?? [];
}

/** Shows the native "Save" dialog for a PDF. Resolves to null if the user cancels. */
export function pickSavePath(defaultPath: string, filterName: string): Promise<string | null> {
  return save({ defaultPath, filters: [{ name: filterName, extensions: ["pdf"] }] });
}

/** Shows the native folder dialog. Resolves to null if the user cancels. */
export function pickFolder(title: string, defaultPath?: string): Promise<string | null> {
  return open({ directory: true, multiple: false, title, defaultPath });
}

/** Asks the Rust `existing_files` command which of the paths are already on disk. */
export function existingFiles(paths: string[]): Promise<string[]> {
  return invoke<string[]>("existing_files", { paths });
}

export interface ReplaceDialogTexts {
  title: string;
  message: string;
  replace: string;
  cancel: string;
}

/** Asks whether existing files may be replaced. Closing the dialog counts as "no". */
export async function askReplaceFiles(texts: ReplaceDialogTexts): Promise<boolean> {
  const pressed = await message(texts.message, {
    title: texts.title,
    kind: "warning",
    buttons: { ok: texts.replace, cancel: texts.cancel },
  });
  // A custom button normally reports its own label; "Ok" is what the same
  // button reports where the system dialog cannot show custom labels.
  return pressed === texts.replace || pressed === "Ok";
}

export type UnsavedChoice = "save" | "discard" | "cancel";

export interface UnsavedDialogTexts {
  title: string;
  message: string;
  save: string;
  discard: string;
  cancel: string;
}

/** Asks what to do with unsaved changes. Closing the dialog counts as cancel. */
export async function askUnsavedChanges(texts: UnsavedDialogTexts): Promise<UnsavedChoice> {
  // With custom buttons the dialog resolves to the label of the pressed one.
  const pressed = await message(texts.message, {
    title: texts.title,
    kind: "warning",
    buttons: { yes: texts.save, no: texts.discard, cancel: texts.cancel },
  });
  if (pressed === texts.save) return "save";
  if (pressed === texts.discard) return "discard";
  return "cancel";
}

export function setWindowTitle(title: string): Promise<void> {
  return getCurrentWindow().setTitle(title);
}

/**
 * Calls `mayClose` when the user tries to close the window; the window stays
 * open if it resolves to false. Resolves to a function that stops listening.
 */
export function onCloseRequested(mayClose: () => Promise<boolean>): Promise<() => void> {
  return getCurrentWindow().onCloseRequested(async (event) => {
    if (!(await mayClose())) event.preventDefault();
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

/** One start of the program: why it was started and with which files. */
export interface Launch {
  mode: "open" | "merge";
  paths: string[];
}

/**
 * Takes the launches that have not been handled yet: the files this process
 * was started with and files forwarded from later starts. Each launch is
 * returned only once.
 */
export function startupFiles(): Promise<Launch[]> {
  return invoke<Launch[]>("startup_files");
}

/**
 * Calls `handler` when a later start of the program has forwarded its files
 * here; they are then waiting in startupFiles(). Resolves to a function that
 * stops listening.
 */
export function onFilesOpened(handler: () => void): Promise<() => void> {
  return listen("files-opened", () => handler());
}

/** A newer version of the app that is ready to be downloaded. */
export interface AvailableUpdate {
  version: string;
  /**
   * Downloads the update and runs its installer. `onProgress` receives the
   * downloaded share from 0 to 1, or null while the total size is unknown.
   */
  install(onProgress: (fraction: number | null) => void): Promise<void>;
}

/**
 * Asks the update server whether a newer version exists. Resolves to null
 * when the app is up to date; rejects when the check itself fails (no
 * network, no update published for this platform).
 */
export async function checkForUpdate(): Promise<AvailableUpdate | null> {
  const update = await check();
  if (!update) return null;

  return {
    version: update.version,
    async install(onProgress) {
      let total: number | undefined;
      let received = 0;
      await update.downloadAndInstall((event) => {
        if (event.event === "Started") {
          total = event.data.contentLength;
          onProgress(total ? 0 : null);
        } else if (event.event === "Progress") {
          received += event.data.chunkLength;
          onProgress(total ? Math.min(received / total, 1) : null);
        } else {
          onProgress(1);
        }
      });
    },
  };
}

/** Starts the app again after an update. On Windows the installer has already closed it. */
export function restartApp(): Promise<void> {
  return relaunch();
}
