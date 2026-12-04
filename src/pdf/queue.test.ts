import { describe, expect, it, vi } from "vitest";
import { TaskQueue } from "./queue";

/** A task whose completion the test controls. */
function deferredTask<T>() {
  let finish!: (value: T) => void;
  let fail!: (error: Error) => void;
  const task = vi.fn(
    () =>
      new Promise<T>((resolve, reject) => {
        finish = resolve;
        fail = reject;
      }),
  );
  return { task, finish: (value: T) => finish(value), fail: (error: Error) => fail(error) };
}

describe("TaskQueue", () => {
  it("runs at most `concurrency` tasks at a time, in order", async () => {
    const queue = new TaskQueue(2);
    const a = deferredTask<string>();
    const b = deferredTask<string>();
    const c = deferredTask<string>();

    const handleA = queue.add(a.task);
    queue.add(b.task);
    const handleC = queue.add(c.task);

    expect(a.task).toHaveBeenCalledTimes(1);
    expect(b.task).toHaveBeenCalledTimes(1);
    expect(c.task).not.toHaveBeenCalled();

    a.finish("a");
    await expect(handleA.promise).resolves.toBe("a");
    await vi.waitFor(() => expect(c.task).toHaveBeenCalledTimes(1));

    c.finish("c");
    await expect(handleC.promise).resolves.toBe("c");
  });

  it("resolves a cancelled pending task to null and never runs it", async () => {
    const queue = new TaskQueue(1);
    const first = deferredTask<string>();
    const second = deferredTask<string>();
    const third = deferredTask<string>();

    const handleFirst = queue.add(first.task);
    const handleSecond = queue.add(second.task);
    const handleThird = queue.add(third.task);

    handleSecond.cancel();
    await expect(handleSecond.promise).resolves.toBeNull();

    first.finish("first");
    await handleFirst.promise;
    await vi.waitFor(() => expect(third.task).toHaveBeenCalledTimes(1));
    expect(second.task).not.toHaveBeenCalled();

    third.finish("third");
    await expect(handleThird.promise).resolves.toBe("third");
  });

  it("ignores cancel once the task has started", async () => {
    const queue = new TaskQueue(1);
    const running = deferredTask<string>();

    const handle = queue.add(running.task);
    handle.cancel();
    running.finish("done");

    await expect(handle.promise).resolves.toBe("done");
  });

  it("passes a task failure to its promise and keeps processing the queue", async () => {
    const queue = new TaskQueue(1);
    const failing = deferredTask<string>();
    const next = deferredTask<string>();

    const handleFailing = queue.add(failing.task);
    const handleNext = queue.add(next.task);

    failing.fail(new Error("render failed"));
    await expect(handleFailing.promise).rejects.toThrow("render failed");

    await vi.waitFor(() => expect(next.task).toHaveBeenCalledTimes(1));
    next.finish("next");
    await expect(handleNext.promise).resolves.toBe("next");
  });
});
