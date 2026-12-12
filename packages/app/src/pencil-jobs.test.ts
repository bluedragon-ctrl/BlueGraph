import { createScene } from "@bluegraph/core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createJobQueue, type PencilJob, type PencilPurpose, type PencilRequest } from "./pencil-jobs.js";

const request = (id: number, purpose: PencilPurpose = "view"): PencilRequest => ({ id, purpose, scene: createScene(), width: 10, height: 10, pixelRatio: 1 });

/** A run function that takes `batches` turns of the event loop and records what happened. */
function recorder(batches = 3) {
  const log: string[] = [];
  const run = async (job: PencilJob) => {
    for (let i = 0; i < batches; i++) {
      if (job.cancelled) {
        log.push(`${job.id} cancelled`);
        return;
      }
      await new Promise((r) => setTimeout(r, 0));
    }
    log.push(`${job.id} done`);
  };
  return { log, run };
}

/** Runs the recorder's timers until the queue is idle. Fake ones: a real setTimeout(0) takes about 15 ms on Windows. */
const settle = () => vi.runAllTimersAsync();

describe("pencil job queue", () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  it("runs jobs one at a time, in order", async () => {
    const { log, run } = recorder();
    const queue = createJobQueue(run);
    queue.submit(request(1, "export"));
    queue.submit(request(2, "export"));
    await settle();
    expect(log).toEqual(["1 done", "2 done"]);
  });

  it("cancels older view jobs, running or queued, but never exports", async () => {
    const { log, run } = recorder();
    const queue = createJobQueue(run);
    queue.submit(request(1));
    queue.submit(request(2, "export"));
    queue.submit(request(3));
    queue.submit(request(4));
    await settle();
    expect(log).toEqual(["1 cancelled", "2 done", "3 cancelled", "4 done"]);
  });

  it("treats draw jobs like view jobs", async () => {
    const { log, run } = recorder();
    const queue = createJobQueue(run);
    queue.submit(request(1, "draw"));
    queue.submit(request(2));
    await settle();
    expect(log).toEqual(["1 cancelled", "2 done"]);
  });

  it("hurries a running draw job when an export is waiting", async () => {
    let drawing: PencilJob | undefined;
    const queue = createJobQueue(async (job) => {
      drawing ??= job;
      await new Promise((r) => setTimeout(r, 0));
    });
    queue.submit(request(1, "draw"));
    expect(drawing!.hurry).toBe(false);
    queue.submit(request(2, "export"));
    expect(drawing!.hurry).toBe(true);
    await settle();
  });
});
