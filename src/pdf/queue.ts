export interface TaskHandle<T> {
  /** Resolves to the task result, or to null if the task was cancelled before it started. */
  promise: Promise<T | null>;
  /** Removes the task from the queue. Does nothing once the task has started. */
  cancel(): void;
}

interface Job {
  run(): Promise<void>;
  cancel(): void;
}

/**
 * Runs async tasks in order, at most `concurrency` at a time. Used for
 * thumbnails: rendering every visible page at once would stall scrolling.
 */
export class TaskQueue {
  private readonly concurrency: number;
  private readonly pending: Job[] = [];
  private running = 0;

  constructor(concurrency: number) {
    this.concurrency = concurrency;
  }

  add<T>(task: () => Promise<T>): TaskHandle<T> {
    let job!: Job;
    const promise = new Promise<T | null>((resolve, reject) => {
      job = {
        run: () => task().then(resolve, reject),
        cancel: () => resolve(null),
      };
    });

    this.pending.push(job);
    this.pump();

    return {
      promise,
      cancel: () => {
        const index = this.pending.indexOf(job);
        if (index === -1) return;
        this.pending.splice(index, 1);
        job.cancel();
      },
    };
  }

  private pump(): void {
    while (this.running < this.concurrency && this.pending.length > 0) {
      const job = this.pending.shift()!;
      this.running++;
      void job.run().finally(() => {
        this.running--;
        this.pump();
      });
    }
  }
}
