/**
 * The pencil worker: paints pencil pictures off the main thread, so dragging
 * and typing never wait for them. Answers each `PencilRequest` with an
 * `ImageBitmap` (view) or a PNG blob (export).
 */
import { createBrushRenderer, type CanvasFactory, type Context2DLike } from "@bluegraph/pencil";
import { pencilSteps, sketchScene } from "@bluegraph/sketch";
import { createJobQueue, type PencilJob, type PencilRequest, type PencilResponse } from "./pencil-jobs.js";

const factory = ((w: number, h: number) => new OffscreenCanvas(w, h)) as unknown as CanvasFactory;
// One renderer for all pictures: its brush tips are cached between them.
const renderer = createBrushRenderer(factory);

function reply(response: PencilResponse, transfer: Transferable[] = []): void {
  postMessage(response, { transfer });
}

/** Lets queued messages (newer requests) in, without the 4 ms clamp of nested timeouts. */
const channel = new MessageChannel();
const waiting: (() => void)[] = [];
channel.port1.onmessage = () => waiting.shift()?.();
function yieldToEvents(): Promise<void> {
  return new Promise((resolve) => {
    waiting.push(resolve);
    channel.port2.postMessage(null);
  });
}

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

async function run(job: PencilJob): Promise<void> {
  try {
    if (job.cancelled) return reply({ id: job.id, status: "cancelled" });
    const drawing = sketchScene(job.scene, { width: job.width, height: job.height, pixelRatio: job.pixelRatio });
    const canvas = new OffscreenCanvas(drawing.width, drawing.height);
    const ctx = canvas.getContext("2d") as unknown as Context2DLike;
    let lastFrame = 0;
    const drawMs = job.purpose === "draw" ? (job.drawMs ?? 0) : 0;
    const started = performance.now();
    // A timed drawing grows in smaller steps, so it does not move in jumps.
    for (const done of pencilSteps(ctx, drawing, renderer, factory, drawMs ? 2 : undefined)) {
      await yieldToEvents();
      if (job.cancelled) return reply({ id: job.id, status: "cancelled" });
      // "Being drawn": show the picture so far, at most about 12 times a second.
      if (job.purpose === "draw" && performance.now() - lastFrame > 80) {
        const bitmap = await createImageBitmap(canvas);
        lastFrame = performance.now();
        reply({ id: job.id, status: "progress", bitmap }, [bitmap]);
      }
      // Wait until this share of the picture is due.
      while (!job.hurry && performance.now() - started < done * drawMs) {
        await sleep(20);
        if (job.cancelled) return reply({ id: job.id, status: "cancelled" });
      }
    }
    if (job.purpose === "export") {
      reply({ id: job.id, status: "done", png: await canvas.convertToBlob({ type: "image/png" }) });
    } else {
      const bitmap = canvas.transferToImageBitmap();
      reply({ id: job.id, status: "done", bitmap }, [bitmap]);
    }
  } catch (error) {
    reply({ id: job.id, status: "failed", message: error instanceof Error ? error.message : String(error) });
  }
}

const queue = createJobQueue(run);
addEventListener("message", (event: MessageEvent<PencilRequest>) => queue.submit(event.data));
