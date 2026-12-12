/**
 * The lite pencil painter: paints a `PencilDrawing` (the same strokes the
 * pencil renderer paints) as plain canvas paths, without the brush engine.
 *
 * It is 25 to 100 times faster than `pencilSteps` (a few milliseconds for a
 * graph), so the app can show it on every pointer move in the pencil look:
 * dragging, zooming and turning a 3D graph stay in pencil. The full pencil
 * picture fades in over it once interaction stops; since both come from the
 * same seeded strokes, the lines do not move, only the texture gets finer.
 *
 * The brush engine lays down less graphite than a solid path of the same
 * width and opacity (the pencil skips over the paper's tooth), so strokes are
 * painted fainter (`INK`, measured stroke by stroke against the engine), and an
 * optional grain lightens them in specks, like paper showing through.
 *
 * No DOM globals: the caller passes the context, and a canvas factory for the
 * grain.
 */
import type { CanvasFactory, CanvasLike, SanitizedStroke, VectorContext2DLike } from "@bluegraph/pencil";
import { drawPaper } from "./render.js";
import { createRng } from "./random.js";
import { sketchScene, type PencilDrawing, type PencilOptions } from "./sketch.js";
import type { Scene } from "@bluegraph/core";

/** A vector context that can also draw curves and clip (browser canvases and @napi-rs/canvas can). */
export interface LiteContext2DLike extends VectorContext2DLike {
  bezierCurveTo(c1x: number, c1y: number, c2x: number, c2y: number, x: number, y: number): void;
  quadraticCurveTo(cx: number, cy: number, x: number, y: number): void;
  clip(fillRule?: "nonzero" | "evenodd"): void;
}

export interface LitePaintOptions {
  /** Makes the grain tile; without it strokes are painted without grain. */
  factory?: CanvasFactory;
}

/**
 * Graphite of an engine stroke relative to a solid path of the same width and
 * opacity: about 0.3 for firm lines, 0.4 for wide soft ones (smudged tone),
 * which the engine also paints narrower than their nominal width.
 */
const INK = 0.8;
const SOFT_INK = 0.75;
const SOFT_WIDTH = 0.8;
/** A stroke this soft or softer counts as a soft one. */
const SOFT_HARDNESS = 0.3;
/** Firm strokes come out a little narrower than their nominal width, too. */
const WIDTH = 0.9;

/** Side of the grain tile in device pixels, and how much paper a speck lets through at most. */
const GRAIN_TILE = 96;
const GRAIN_STRENGTH = 0.7;

/** Paints `drawing` onto `ctx` (whose canvas must be `drawing.width` × `drawing.height`). */
export function paintLite(ctx: LiteContext2DLike, drawing: PencilDrawing, options: LitePaintOptions = {}): void {
  drawPaper(ctx, drawing);
  const { strokes } = drawing;
  const clips = new Map(drawing.clips.map((c) => [c.start, c]));
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalCompositeOperation = "source-over";
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  for (let i = 0; i < strokes.length; ) {
    const clip = clips.get(i);
    const end = clip ? clip.end : i + 1;
    if (clip) {
      ctx.save();
      ctx.beginPath();
      for (const polygon of clip.polygons) {
        polygon.forEach(([x, y], k) => (k === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)));
        ctx.closePath();
      }
      ctx.clip("evenodd");
    }
    for (let j = i; j < end; j++) paintStroke(ctx, strokes[j]!);
    if (clip) ctx.restore();
    i = end;
  }
  ctx.restore();
  if (options.factory) {
    const paper = drawing.paper;
    const tile = grainTile(options.factory, paper);
    if (tile) {
      ctx.save();
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = "source-over";
      for (let y = 0; y < drawing.height; y += GRAIN_TILE) {
        for (let x = 0; x < drawing.width; x += GRAIN_TILE) ctx.drawImage(tile, x, y, GRAIN_TILE, GRAIN_TILE);
      }
      ctx.restore();
    }
  }
}

function paintStroke(ctx: LiteContext2DLike, s: SanitizedStroke): void {
  const soft = s.hardness <= SOFT_HARDNESS;
  ctx.globalAlpha = Math.min(1, s.opacity * (soft ? SOFT_INK : INK));
  ctx.strokeStyle = s.color;
  ctx.lineWidth = Math.max(0.5, ((s.width + s.widthEnd) / 2) * (soft ? SOFT_WIDTH : WIDTH));
  ctx.beginPath();
  ctx.moveTo(s.start[0], s.start[1]);
  for (const g of s.segments) {
    if (g.c1 && g.c2) ctx.bezierCurveTo(g.c1[0], g.c1[1], g.c2[0], g.c2[1], g.end[0], g.end[1]);
    else if (g.c1) ctx.quadraticCurveTo(g.c1[0], g.c1[1], g.end[0], g.end[1]);
    else ctx.lineTo(g.end[0], g.end[1]);
  }
  ctx.stroke();
}

/** One grain tile per factory and paper colour (made once: the same specks every frame). */
const tiles = new WeakMap<CanvasFactory, Map<string, CanvasLike | null>>();

function grainTile(factory: CanvasFactory, paper: string): CanvasLike | null {
  let byPaper = tiles.get(factory);
  if (!byPaper) tiles.set(factory, (byPaper = new Map()));
  if (byPaper.has(paper)) return byPaper.get(paper)!;
  const canvas = factory(GRAIN_TILE, GRAIN_TILE);
  const ctx = canvas.getContext("2d");
  let tile: CanvasLike | null = null;
  const rgb = parseHex(paper);
  const image = ctx && rgb ? ctx.createImageData(GRAIN_TILE, GRAIN_TILE) : null;
  if (ctx && rgb && image?.data) {
    const rng = createRng(0x9a17);
    const d = image.data;
    for (let i = 0; i < d.length; i += 4) {
      // Mostly nothing; now and then a speck of paper (cubed, so most are faint).
      const r = rng.next();
      d[i] = rgb[0];
      d[i + 1] = rgb[1];
      d[i + 2] = rgb[2];
      d[i + 3] = Math.round(255 * GRAIN_STRENGTH * r * r * r);
    }
    ctx.putImageData(image, 0, 0);
    tile = canvas;
  }
  byPaper.set(paper, tile);
  return tile;
}

function parseHex(color: string): [number, number, number] | null {
  const m = /^#([0-9a-f]{6})$/i.exec(color);
  if (!m) return null;
  const n = parseInt(m[1]!, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

export interface LiteRenderOptions extends PencilOptions, LitePaintOptions {}

/** Sketches `scene` and paints it with the lite painter in one go. */
export function renderLite(ctx: LiteContext2DLike, scene: Scene, options: LiteRenderOptions): PencilDrawing {
  const drawing = sketchScene(scene, options);
  paintLite(ctx, drawing, options);
  return drawing;
}
