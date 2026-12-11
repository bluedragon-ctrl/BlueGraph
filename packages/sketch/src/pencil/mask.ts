/**
 * Masks a painted layer with polygons: used for smudged tone, whose wide,
 * soft strokes are painted beyond the region and then cut to it, like shading
 * rubbed up to a line.
 */
import type { Vec2 } from "@bluegraph/core";
import type { Context2DLike } from "@bluegraph/pencil";
import { clipLine } from "../shading.js";

/** Sub-rows per pixel row for anti-aliased edges. */
const SUBROWS = 4;

/** A pixel rectangle. */
export interface PixelRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** The pixels `polygons` touch, within a `width` × `height` canvas (null if none). */
export function polygonBounds(polygons: readonly (readonly Vec2[])[], width: number, height: number): PixelRect | null {
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const polygon of polygons) {
    for (const [x, y] of polygon) {
      x0 = Math.min(x0, x);
      y0 = Math.min(y0, y);
      x1 = Math.max(x1, x);
      y1 = Math.max(y1, y);
    }
  }
  const x = Math.max(0, Math.floor(x0));
  const y = Math.max(0, Math.floor(y0));
  const w = Math.min(width, Math.ceil(x1)) - x;
  const h = Math.min(height, Math.ceil(y1)) - y;
  return w > 0 && h > 0 ? { x, y, width: w, height: h } : null;
}

/**
 * How much of each pixel of `rect` lies inside `polygons` (even-odd), 0..1,
 * row by row. Exact along x, sampled at four heights per row.
 */
export function polygonCoverage(polygons: readonly (readonly Vec2[])[], rect: PixelRect): Float32Array {
  const { x: rx, y: ry, width: w, height: h } = rect;
  const coverage = new Float32Array(w * h);
  for (let row = 0; row < h; row++) {
    for (let s = 0; s < SUBROWS; s++) {
      const y = ry + row + (s + 0.5) / SUBROWS;
      for (const [a0, b0] of clipLine(polygons, [0, y], [1, 0])) {
        const a = Math.max(rx, a0);
        const b = Math.min(rx + w, b0);
        if (!(b > a)) continue;
        const base = row * w - rx;
        for (let px = Math.floor(a); px < b; px++) {
          const overlap = Math.min(b, px + 1) - Math.max(a, px);
          if (overlap > 0) coverage[base + px]! += overlap / SUBROWS;
        }
      }
    }
  }
  return coverage;
}

/** Multiplies the alpha of `ctx` within `rect` by the coverage of `polygons`, and clears the rest of `rect`. */
export function maskToPolygons(ctx: Context2DLike, polygons: readonly (readonly Vec2[])[], rect: PixelRect): void {
  const coverage = polygonCoverage(polygons, rect);
  const img = ctx.getImageData(rect.x, rect.y, rect.width, rect.height);
  const d = img.data;
  for (let i = 0; i < coverage.length; i++) d[i * 4 + 3] = Math.round(d[i * 4 + 3]! * Math.min(1, coverage[i]!));
  ctx.putImageData(img, rect.x, rect.y);
}
