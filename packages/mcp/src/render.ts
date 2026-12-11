/**
 * Headless rendering of a scene to PNG with @napi-rs/canvas: the same clean
 * and pencil renderers the app uses, so Claude sees what the student sees.
 * 3D scenes are drawn clean until they get a pencil look (step 13).
 */
import type { Scene, View } from "@bluegraph/core";
import { createBrushRenderer, type BrushRenderer, type CanvasFactory, type Context2DLike, type VectorContext2DLike } from "@bluegraph/pencil";
import { renderClean, renderPencil, type ItemError } from "@bluegraph/sketch";
import { createCanvas } from "@napi-rs/canvas";

export type Look = "pencil" | "clean";

export interface RenderOptions {
  /** Default: pencil. */
  look?: Look;
  /** Size in CSS pixels; a missing side follows the view's shape (see `imageSize`). */
  width?: number;
  height?: number;
  /** Pixels per CSS pixel of the PNG (default 1). */
  scale?: number;
}

export interface RenderedImage {
  png: Buffer;
  /** Size of the PNG in pixels. */
  width: number;
  height: number;
  /** The look it was drawn in (3D scenes are always clean for now). */
  look: Look;
  /** Visible items whose expressions could not be read. */
  errors: ItemError[];
}

/** Longest side of a picture whose size is not given, in CSS pixels. */
export const DEFAULT_SIDE = 720;
/** Pictures are at least this many CSS pixels and at most `MAX_SIDE` on each side. */
export const MIN_SIDE = 120;
export const MAX_SIDE = 2400;
/** Widest and tallest shapes chosen automatically; beyond these the two axes get different scales. */
const MAX_ASPECT = 2.5;

/**
 * The picture size for `view`: one unit equally long on both axes where the
 * view's shape allows it (between 1 : 2.5 and 2.5 : 1). A given side is kept;
 * with none, the longer side is `DEFAULT_SIDE`.
 */
export function imageSize(view: View, width?: number, height?: number): { width: number; height: number } {
  const clamp = (n: number) => Math.round(Math.min(MAX_SIDE, Math.max(MIN_SIDE, n)));
  const aspect = Math.min(MAX_ASPECT, Math.max(1 / MAX_ASPECT, (view.xMax - view.xMin) / (view.yMax - view.yMin)));
  if (width !== undefined && height !== undefined) return { width: clamp(width), height: clamp(height) };
  if (width !== undefined) return { width: clamp(width), height: clamp(width / aspect) };
  if (height !== undefined) return { width: clamp(height * aspect), height: clamp(height) };
  return aspect >= 1 ? { width: DEFAULT_SIDE, height: clamp(DEFAULT_SIDE / aspect) } : { width: clamp(DEFAULT_SIDE * aspect), height: DEFAULT_SIDE };
}

/** Height of a 3D picture relative to its width, when not given. */
const ASPECT_3D = 5 / 6;

/** The picture size of a 3D scene: 720 × 600 unless a side is given. */
export function imageSize3D(width?: number, height?: number): { width: number; height: number } {
  const clamp = (n: number) => Math.round(Math.min(MAX_SIDE, Math.max(MIN_SIDE, n)));
  if (width !== undefined && height !== undefined) return { width: clamp(width), height: clamp(height) };
  if (width !== undefined) return { width: clamp(width), height: clamp(width * ASPECT_3D) };
  if (height !== undefined) return { width: clamp(height / ASPECT_3D), height: clamp(height) };
  return { width: DEFAULT_SIDE, height: clamp(DEFAULT_SIDE * ASPECT_3D) };
}

const factory = ((w: number, h: number) => createCanvas(w, h)) as unknown as CanvasFactory;
// One brush renderer for all pictures: its tips are cached between them.
let brushes: BrushRenderer | null = null;

/** Renders `scene` to a PNG. */
export function renderScene(scene: Scene, options: RenderOptions = {}): RenderedImage {
  const { width, height } = scene.dimension === "3d" ? imageSize3D(options.width, options.height) : imageSize(scene.view, options.width, options.height);
  const look: Look = scene.dimension === "3d" ? "clean" : (options.look ?? "pencil");
  const scale = Math.min(4, Math.max(0.25, options.scale ?? 1));
  const canvas = createCanvas(Math.round(width * scale), Math.round(height * scale));
  const ctx = canvas.getContext("2d");
  let errors: ItemError[];
  if (look === "clean") {
    errors = renderClean(ctx as unknown as VectorContext2DLike, scene, { width, height, pixelRatio: scale }).errors;
  } else {
    brushes ??= createBrushRenderer(factory);
    errors = renderPencil(ctx as unknown as Context2DLike, scene, { width, height, pixelRatio: scale, factory, renderer: brushes }).errors;
  }
  return { png: canvas.toBuffer("image/png"), width: canvas.width, height: canvas.height, look, errors };
}
