import { defineStore } from "pinia";
import { ref, shallowRef } from "vue";
import { checkForUpdate, restartApp, type AvailableUpdate } from "../ipc";

export type UpdateStatus =
  /** Nothing has been checked yet, or a background check found nothing to report. */
  | "idle"
  | "checking"
  | "upToDate"
  | "available"
  | "downloading"
  /** Looking for an update did not work. */
  | "checkFailed"
  /** An update was found but could not be downloaded or installed. */
  | "installFailed";

/**
 * App updates. Checking happens on its own; installing never does - it
 * always starts from a button.
 */
export const useUpdateStore = defineStore("update", () => {
  const status = ref<UpdateStatus>("idle");
  /** The version on offer, once one has been found. */
  const version = ref<string | null>(null);
  /** Downloaded share from 0 to 1, or null while the size is unknown. */
  const progress = ref<number | null>(null);
  /** The user closed the "update available" banner; About still shows the update. */
  const dismissed = ref(false);

  // Not reactive: the object wraps a native resource.
  const update = shallowRef<AvailableUpdate | null>(null);

  /**
   * Looks for a newer version. A background check (at startup) keeps quiet
   * when it fails: no network is not worth a message. A check the user asked
   * for reports failure.
   */
  async function check(options: { background?: boolean } = {}): Promise<void> {
    if (status.value === "checking" || status.value === "downloading") return;
    // A found update stays on offer; there is no need to look again.
    if (status.value === "available") {
      dismissed.value = false;
      return;
    }

    status.value = "checking";
    try {
      const found = await checkForUpdate();
      update.value = found;
      version.value = found?.version ?? null;
      dismissed.value = false;
      status.value = found ? "available" : options.background ? "idle" : "upToDate";
    } catch (error) {
      console.error("Failed to check for updates", error);
      status.value = options.background ? "idle" : "checkFailed";
    }
  }

  /**
   * Downloads and installs the update, then restarts the app. `mayDiscard`
   * is asked first, because the running app will be closed: it resolves to
   * false if the user wants to stay (unsaved changes).
   */
  async function install(mayDiscard: () => Promise<boolean>): Promise<void> {
    const found = update.value;
    if (!found || status.value === "downloading") return;
    if (!(await mayDiscard())) return;

    status.value = "downloading";
    progress.value = null;
    try {
      await found.install((fraction) => (progress.value = fraction));
      await restartApp();
    } catch (error) {
      console.error("Failed to install the update", error);
      status.value = "installFailed";
    }
  }

  function dismiss(): void {
    dismissed.value = true;
  }

  return { status, version, progress, dismissed, check, install, dismiss };
});
