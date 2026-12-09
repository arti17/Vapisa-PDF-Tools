import { defineStore } from "pinia";
import { ref } from "vue";
import { writeFile } from "../ipc";
import { buildPdf, ProtectedPdfError } from "../pdf/build";
import type { PageRef, Source } from "../pdf/types";
import { baseName } from "./document";

/** One file to write: where, and which pages go into it. */
export interface SplitFile {
  path: string;
  pages: PageRef[];
}

export type SplitStatus =
  /** Nothing has been asked for yet. */
  | "idle"
  | "writing"
  /** Every file was written. */
  | "done"
  /** The user stopped it; the files written until then stay. */
  | "cancelled"
  | "failed";

/**
 * Writes a document out as several files (the Split command). The files are
 * written one after another, so the progress can be shown and the work can
 * be stopped between two files.
 */
export const useSplitStore = defineStore("split", () => {
  const status = ref<SplitStatus>("idle");
  /** Files written so far. */
  const written = ref(0);
  const total = ref(0);
  /** After a failure: the file that could not be written. */
  const failedName = ref<string | null>(null);
  /** After a failure: true if the cause is a password-protected source. */
  const failedProtected = ref(false);

  let cancelRequested = false;

  function reset(): void {
    if (status.value === "writing") return;
    status.value = "idle";
    written.value = 0;
    total.value = 0;
    failedName.value = null;
    failedProtected.value = false;
  }

  /** Asks the running split to stop before its next file. */
  function cancel(): void {
    if (status.value === "writing") cancelRequested = true;
  }

  async function run(
    files: SplitFile[],
    sources: ReadonlyMap<string, Pick<Source, "bytes">>,
  ): Promise<void> {
    if (status.value === "writing" || files.length === 0) return;
    reset();
    status.value = "writing";
    total.value = files.length;
    cancelRequested = false;

    for (const file of files) {
      if (cancelRequested) {
        status.value = "cancelled";
        return;
      }
      try {
        await writeFile(file.path, await buildPdf(file.pages, sources));
      } catch (cause) {
        console.error(`Failed to write ${file.path}`, cause);
        failedName.value = baseName(file.path);
        failedProtected.value = cause instanceof ProtectedPdfError;
        status.value = "failed";
        return;
      }
      written.value++;
      // Lets the window repaint, so the count is seen going up.
      await new Promise((resolve) => setTimeout(resolve));
    }
    status.value = "done";
  }

  return { status, written, total, failedName, failedProtected, reset, cancel, run };
});
