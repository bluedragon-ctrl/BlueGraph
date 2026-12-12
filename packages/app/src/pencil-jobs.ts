/**
 * The messages between the app and the pencil worker, and the worker's job
 * queue.
 *
 * Pencil pictures take a few hundred milliseconds. A picture for the view is
 * out of date as soon as the next one is asked for, so a new view job cancels
 * the view jobs before it ("draw" jobs count as view jobs) (queued ones are skipped, a running one stops at its
 * next batch of strokes). Export jobs are never cancelled.
 */
import type { Scene } from "@bluegraph/core";

/** "draw" is a view that sends the picture as it is painted, stroke by stroke ("being drawn"). */
export type PencilPurpose = "view" | "draw" | "export";

export interface PencilRequest {
  id: number;
  purpose: PencilPurpose;
  scene: Scene;
  /** Size in CSS pixels and device pixels per CSS pixel. */
  width: number;
  height: number;
  pixelRatio: number;
  /** How long a "draw" job should take (ms); without it, as fast as it paints. */
  drawMs?: number;
}

export type PencilResponse =
  | { id: number; status: "progress"; bitmap: ImageBitmap }
  | { id: number; status: "done"; bitmap?: ImageBitmap; png?: Blob }
  | { id: number; status: "cancelled" }
  | { id: number; status: "failed"; message: string };

export interface PencilJob extends PencilRequest {
  /** Set when a newer view job makes this one pointless. */
  cancelled: boolean;
  /** Set when an export is waiting: a slow "draw" job then stops holding back. */
  hurry: boolean;
}

export interface JobQueue {
  submit(request: PencilRequest): void;
}

/**
 * Runs jobs one at a time, in order. `run` gets each job (also cancelled
 * ones, which it should answer at once) and should check `job.cancelled`
 * between batches of work.
 */
export function createJobQueue(run: (job: PencilJob) => Promise<void>): JobQueue {
  const queue: PencilJob[] = [];
  let current: PencilJob | null = null;

  async function pump(): Promise<void> {
    if (current) return;
    while (queue.length > 0) {
      current = queue.shift()!;
      try {
        await run(current);
      } finally {
        current = null;
      }
    }
  }

  return {
    submit(request) {
      if (request.purpose !== "export") {
        for (const job of queue) if (job.purpose !== "export") job.cancelled = true;
        if (current && current.purpose !== "export") current.cancelled = true;
      } else if (current?.purpose === "draw") current.hurry = true;
      queue.push({ ...request, cancelled: false, hurry: false });
      void pump();
    },
  };
}
