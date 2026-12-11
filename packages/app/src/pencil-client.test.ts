import { createScene } from "@bluegraph/core";
import { describe, expect, it, vi } from "vitest";
import { createPencilClient, type WorkerLike } from "./pencil-client.js";
import type { PencilRequest, PencilResponse } from "./pencil-jobs.js";

function fakeWorker() {
  const sent: PencilRequest[] = [];
  const listeners: Record<string, ((event: never) => void)[]> = { message: [], error: [] };
  const worker: WorkerLike = {
    postMessage: (m) => sent.push(m),
    addEventListener: (type: string, listener: (event: never) => void) => listeners[type]!.push(listener),
    terminate: vi.fn(),
  } as WorkerLike;
  const answer = (response: PencilResponse) => listeners.message!.forEach((l) => l({ data: response } as never));
  const fail = (message: string) => listeners.error!.forEach((l) => l({ message } as never));
  return { worker, sent, answer, fail };
}

const size = { width: 300, height: 200, pixelRatio: 2 };

describe("pencil client", () => {
  it("sends requests and resolves them by id", async () => {
    const { worker, sent, answer } = fakeWorker();
    const client = createPencilClient(worker);
    const scene = createScene();
    const a = client.render(scene, size, "view");
    const b = client.render(scene, size, "export");
    expect(sent.map((r) => [r.id, r.purpose, r.width, r.pixelRatio])).toEqual([
      [1, "view", 300, 2],
      [2, "export", 300, 2],
    ]);
    expect(sent[0]!.scene).toBe(scene);
    const png = new Blob(["png"]);
    answer({ id: 2, status: "done", png });
    answer({ id: 1, status: "cancelled" });
    await expect(b).resolves.toEqual({ png, bitmap: undefined });
    await expect(a).resolves.toBeNull();
  });

  it("hands progress pictures to the caller of a draw request", async () => {
    const { worker, answer } = fakeWorker();
    const client = createPencilClient(worker);
    const seen: unknown[] = [];
    const a = client.render(createScene(), size, "draw", (b) => seen.push(b));
    const frame = { close: vi.fn() } as unknown as ImageBitmap;
    answer({ id: 1, status: "progress", bitmap: frame });
    expect(seen).toEqual([frame]);
    // Without a listener the bitmap is closed; unknown ids too.
    const lone = { close: vi.fn() } as unknown as ImageBitmap;
    answer({ id: 9, status: "progress", bitmap: lone });
    expect(lone.close).toHaveBeenCalled();
    answer({ id: 1, status: "cancelled" });
    await expect(a).resolves.toBeNull();
  });

  it("rejects failed requests and all pending ones when the worker breaks", async () => {
    const { worker, answer, fail } = fakeWorker();
    const client = createPencilClient(worker);
    const a = client.render(createScene(), size, "view");
    answer({ id: 1, status: "failed", message: "boom" });
    await expect(a).rejects.toThrow("boom");
    const b = client.render(createScene(), size, "view");
    fail("worker crashed");
    await expect(b).rejects.toThrow("worker crashed");
  });

  it("settles pending requests on dispose", async () => {
    const { worker } = fakeWorker();
    const client = createPencilClient(worker);
    const a = client.render(createScene(), size, "view");
    client.dispose();
    await expect(a).resolves.toBeNull();
    expect(worker.terminate).toHaveBeenCalled();
  });
});
