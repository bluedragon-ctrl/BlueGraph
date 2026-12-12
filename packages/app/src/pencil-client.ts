/**
 * The main thread's side of the pencil worker: sends requests and resolves
 * each one's promise with its answer.
 */
import type { Scene } from "@bluegraph/core";
import type { PencilPurpose, PencilRequest, PencilResponse } from "./pencil-jobs.js";

/** The parts of a Worker the client uses (a fake in tests). */
export interface WorkerLike {
  postMessage(message: PencilRequest): void;
  addEventListener(type: "message", listener: (event: MessageEvent<PencilResponse>) => void): void;
  addEventListener(type: "error", listener: (event: ErrorEvent) => void): void;
  terminate(): void;
}

export interface PencilSize {
  width: number;
  height: number;
  pixelRatio: number;
}

/** A finished picture; `null` from `render` means it was cancelled by a newer view request. */
export interface PencilResult {
  bitmap?: ImageBitmap;
  png?: Blob;
}

export interface PencilClient {
  /** `onProgress` gets the picture so far (the caller closes the bitmap) for "draw" requests. */
  render(scene: Scene, size: PencilSize, purpose: PencilPurpose, onProgress?: (bitmap: ImageBitmap) => void, drawMs?: number): Promise<PencilResult | null>;
  dispose(): void;
}

export function createPencilClient(worker: WorkerLike): PencilClient {
  let nextId = 1;
  const pending = new Map<number, { resolve: (r: PencilResult | null) => void; reject: (e: Error) => void; onProgress?: (bitmap: ImageBitmap) => void }>();

  worker.addEventListener("message", (event) => {
    const response = event.data;
    const entry = pending.get(response.id);
    if (!entry) {
      if (response.status === "done" || response.status === "progress") response.bitmap?.close();
      return;
    }
    if (response.status === "progress") {
      if (entry.onProgress) entry.onProgress(response.bitmap);
      else response.bitmap.close();
      return;
    }
    pending.delete(response.id);
    if (response.status === "done") entry.resolve({ bitmap: response.bitmap, png: response.png });
    else if (response.status === "cancelled") entry.resolve(null);
    else entry.reject(new Error(response.message));
  });
  worker.addEventListener("error", (event) => {
    const error = new Error(event.message || "The pencil worker failed.");
    for (const entry of pending.values()) entry.reject(error);
    pending.clear();
  });

  return {
    render(scene, size, purpose, onProgress, drawMs) {
      const id = nextId++;
      return new Promise((resolve, reject) => {
        pending.set(id, { resolve, reject, onProgress });
        worker.postMessage({ id, purpose, scene, ...size, ...(drawMs ? { drawMs } : {}) });
      });
    },
    dispose() {
      worker.terminate();
      for (const entry of pending.values()) entry.resolve(null);
      pending.clear();
    },
  };
}

/** Starts the pencil worker, or returns null where workers or OffscreenCanvas are missing. */
export function startPencilWorker(): PencilClient | null {
  if (typeof Worker === "undefined" || typeof OffscreenCanvas === "undefined") return null;
  try {
    const worker = new Worker(new URL("./pencil-worker.ts", import.meta.url), { type: "module" });
    return createPencilClient(worker as unknown as WorkerLike);
  } catch {
    return null;
  }
}
