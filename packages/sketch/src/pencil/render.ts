/**
 * The pencil renderer: paints a `PencilDrawing` (see sketch.ts) with the brush
 * engine of `@bluegraph/pencil` onto paper.
 *
 * It is much slower than the clean renderer (a few hundred milliseconds for a
 * typical graph), so the app runs it in a Web Worker once interaction stops.
 * `pencilSteps` paints in small batches and yields between them, so a worker
 * can give up on a picture that is already out of date.
 *
 * No DOM globals: the caller passes the context and a canvas factory.
 */
import { createBrushRenderer, finishPainting, type SanitizedStroke, type BrushRenderer, type CanvasFactory, type Context2DLike } from "@bluegraph/pencil";
import { maskToPolygons, polygonBounds } from "./mask.js";
import { sketchScene, type PencilDrawing, type PencilOptions } from "./sketch.js";
import type { Scene } from "@bluegraph/core";

export interface PencilRenderOptions extends PencilOptions {
  /** Creates the scratch canvases of the brush engine. */
  factory: CanvasFactory;
  /** A brush renderer to reuse (its tip cache survives between pictures); default: a new one. */
  renderer?: BrushRenderer;
}

/** Strength of the paper's tooth in the finishing pass (the engine's default, 1, looks crumpled under a graph). */
const PAPER_RELIEF = 0.45;

/** Resolution of the layers of clipped (soft) strokes, relative to the picture. */
const LAYER_SCALE = 0.5;

/** Strokes painted between two yields of `pencilSteps`, unless the caller asks otherwise. */
const BATCH = 16;

/**
 * Paints `drawing` onto `ctx` (whose canvas must be `drawing.width` ×
 * `drawing.height`), yielding the fraction done after every few strokes. The
 * picture is complete when the generator returns. `factory` makes the scratch
 * layers of clipped strokes (smudged tone). `every` is the number of strokes
 * between two yields.
 */
export function* pencilSteps(ctx: Context2DLike, drawing: PencilDrawing, renderer: BrushRenderer, factory: CanvasFactory, every = BATCH): Generator<number, void, void> {
  drawPaper(ctx, drawing);
  renderer.setSurface(ctx, null);
  renderer.dry();
  const { strokes } = drawing;
  const total = Math.max(1, strokes.length);
  const clips = new Map(drawing.clips.map((c) => [c.start, c]));
  let batch = 0;
  for (let i = 0; i < strokes.length; ) {
    const clip = clips.get(i);
    const end = clip ? clip.end : i + 1;
    const rect = clip ? polygonBounds(clip.polygons, drawing.width, drawing.height) : null;
    // Clipped strokes (smudged tone) are soft: they are painted on a layer at a lower resolution, enlarged, cut to the region and laid on the paper.
    const w = rect ? Math.max(1, Math.ceil(rect.width * LAYER_SCALE)) : 0;
    const h = rect ? Math.max(1, Math.ceil(rect.height * LAYER_SCALE)) : 0;
    const small = rect ? factory(w, h).getContext("2d") : null;
    for (let j = i; j < end; j++) {
      if (batch++ % every === 0) yield j / total;
      if (!clip) renderer.renderStroke(ctx, strokes[j]!);
      else if (small && rect) renderer.renderStroke(small, transform(strokes[j]!, -rect.x, -rect.y, LAYER_SCALE));
    }
    if (clip && small && rect) {
      const layer = factory(rect.width, rect.height).getContext("2d");
      if (layer) {
        layer.imageSmoothingEnabled = true;
        layer.drawImage(small.canvas, 0, 0, w / LAYER_SCALE, h / LAYER_SCALE);
        const polygons = clip.polygons.map((p) => p.map(([x, y]): [number, number] => [x - rect.x, y - rect.y]));
        maskToPolygons(layer, polygons, { x: 0, y: 0, width: rect.width, height: rect.height });
        ctx.drawImage(layer.canvas, rect.x, rect.y, rect.width, rect.height);
      }
    }
    i = end;
  }
  renderer.dry();
  yield 1;
  // Light the paper's tooth and the graphite on it.
  finishPainting(ctx, ctx, renderer.surface(ctx), { medium: "pencil", paper: "smooth", strength: PAPER_RELIEF });
}

/** Draws `scene` in pencil onto `ctx` in one go. */
export function renderPencil(ctx: Context2DLike, scene: Scene, options: PencilRenderOptions): PencilDrawing {
  const drawing = sketchScene(scene, options);
  const renderer = options.renderer ?? createBrushRenderer(options.factory);
  for (const _ of pencilSteps(ctx, drawing, renderer, options.factory));
  return drawing;
}

/** A stroke moved by (dx, dy), then scaled by `scale`. */
function transform(stroke: SanitizedStroke, dx: number, dy: number, scale: number): SanitizedStroke {
  const move = (p: readonly [number, number]): [number, number] => [(p[0] + dx) * scale, (p[1] + dy) * scale];
  return {
    ...stroke,
    width: Math.max(1, stroke.width * scale),
    widthEnd: Math.max(1, stroke.widthEnd * scale),
    start: move(stroke.start),
    segments: stroke.segments.map((s) => ({
      end: move(s.end),
      ...(s.c1 ? { c1: move(s.c1) } : {}),
      ...(s.c2 ? { c2: move(s.c2) } : {}),
    })),
  };
}

/** Fills the canvas with paper and, on squared paper, prints the squares. */
export function drawPaper(ctx: Context2DLike, drawing: PencilDrawing): void {
  const { width, height, squares } = drawing;
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = "source-over";
  ctx.fillStyle = drawing.paper;
  ctx.fillRect(0, 0, width, height);
  if (squares && squares.step >= 4) {
    // One device pixel wide, or more on dense screens (printed lines are about 0.2 mm).
    const line = Math.max(1, Math.round(squares.step / 19));
    ctx.fillStyle = squares.color;
    for (let x = squares.offsetX; x < width; x += squares.step) ctx.fillRect(Math.round(x - line / 2), 0, line, height);
    for (let y = squares.offsetY; y < height; y += squares.step) ctx.fillRect(0, Math.round(y - line / 2), width, line);
  }
  ctx.restore();
}
