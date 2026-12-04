import { onBeforeUnmount, onMounted } from "vue";
import { onFilesOpened, startupFiles, type Launch } from "../ipc";

/**
 * How long to wait for more launches before acting. With several files
 * selected, Explorer starts one process per file, a moment apart; they must
 * end up in one document, not replace each other.
 */
export const LAUNCH_QUIET_MS = 300;

/** Combines launches into one: all files, without repeats; merge if any of them asked for it. */
export function combineLaunches(launches: Launch[]): Launch {
  return {
    mode: launches.some((launch) => launch.mode === "merge") ? "merge" : "open",
    paths: [...new Set(launches.flatMap((launch) => launch.paths))],
  };
}

/**
 * Collects launches and passes them to `handle` as one batch once no new
 * launch has arrived for `quietMs`. Batches are handled one at a time: while
 * `handle` is running (it may be showing a dialog), new launches wait.
 */
export function createLaunchCollector(
  handle: (launch: Launch) => Promise<void>,
  quietMs: number = LAUNCH_QUIET_MS,
) {
  let waiting: Launch[] = [];
  let timer: ReturnType<typeof setTimeout> | undefined;
  let busy = false;

  function schedule(): void {
    clearTimeout(timer);
    timer = setTimeout(() => void flush(), quietMs);
  }

  async function flush(): Promise<void> {
    if (busy) {
      schedule();
      return;
    }
    const batch = combineLaunches(waiting);
    waiting = [];
    if (batch.paths.length === 0) return;

    busy = true;
    try {
      await handle(batch);
    } catch (error) {
      console.error("Failed to handle launch files", error);
    } finally {
      busy = false;
    }
  }

  return {
    /** Adds launches to the current batch and restarts the quiet period. */
    add(launches: Launch[]): void {
      const withFiles = launches.filter((launch) => launch.paths.length > 0);
      if (withFiles.length === 0) return;
      waiting.push(...withFiles);
      schedule();
    },
    /** Forgets everything that has not been handled yet. */
    stop(): void {
      clearTimeout(timer);
      waiting = [];
    },
  };
}

/**
 * Opens the files the program was started with, and files from later starts
 * that were forwarded to this window, while the component is mounted.
 */
export function useLaunchFiles(handle: (launch: Launch) => Promise<void>): void {
  const collector = createLaunchCollector(handle);
  let stopListening: (() => void) | null = null;
  let unmounted = false;

  // The Rust side keeps every launch until it is taken, so the event is only
  // a signal to go and take them.
  async function takePending(): Promise<void> {
    try {
      collector.add(await startupFiles());
    } catch (error) {
      console.error("Failed to read launch files", error);
    }
  }

  onMounted(async () => {
    // Listen first, then take: a launch that arrives in between is either
    // already in the list or announces itself with an event. Never lost.
    const stop = await onFilesOpened(() => void takePending());
    if (unmounted) {
      stop();
      return;
    }
    stopListening = stop;
    await takePending();
  });

  onBeforeUnmount(() => {
    unmounted = true;
    stopListening?.();
    collector.stop();
  });
}
