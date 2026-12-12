/**
 * Shaded regions → polygons in world coordinates.
 *
 * A region is the set lower(x) < y < upper(x) over an x-range, where either
 * bound may be open (an inequality such as y > 2x + 1 has no upper bound).
 * Between two graphs the lower bound is the smaller of the two at each x.
 *
 * The bounds are evaluated on an x grid of about one sample per pixel. The
 * region is cut into separate polygons wherever it ends: where the bounds
 * meet or cross (found by bisection, so the polygon comes to a point there),
 * where a bound is undefined (sqrt, ln), at breaks (1/x, tan x), and where it
 * leaves the view. Open bounds and parts far above or below the view are cut
 * off at a small margin around the view, so the polygons stay small.
 */
import { graphFunction, resolveDomain } from "./geometry.js";
import { type ExpressionError, type Params } from "./expression.js";
import { parseInequality } from "./inequality.js";
import { sampleFunction } from "./sampling.js";
import type { Item, RegionItem } from "./scene.js";
import type { Vec2, ViewRange } from "./view.js";

export interface ShadeOptions {
  view: ViewRange;
  /** Screen size in pixels, which sets the sampling density. */
  width: number;
  height: number;
  domain?: { min?: number; max?: number };
  /** x of discontinuities of the bounds: the region is split there. */
  breaks?: readonly number[];
  /** Polygons are cut off this fraction of the view height above and below it (default 0.05). */
  margin?: number;
}

/** Most samples across the view. */
const MAX_SAMPLES = 4000;
/** Bisection steps to find where a region starts or ends between two samples. */
const EDGE_STEPS = 40;

/**
 * The polygons of the region lower(x) < y < upper(x); `null` is an open
 * bound. Each polygon runs along the upper bound left to right and back
 * along the lower bound, and has at least three points.
 */
export function shadeBetween(lower: ((x: number) => number) | null, upper: ((x: number) => number) | null, options: ShadeOptions): Vec2[][] {
  const { view, width, height } = options;
  const x0 = Math.max(view.xMin, options.domain?.min ?? -Infinity);
  const x1 = Math.min(view.xMax, options.domain?.max ?? Infinity);
  if (!(x1 > x0) || !(width > 0) || !(height > 0)) return [];

  const margin = (options.margin ?? 0.05) * (view.yMax - view.yMin);
  const yLo = view.yMin - margin;
  const yHi = view.yMax + margin;
  const clamp = (y: number) => Math.min(yHi, Math.max(yLo, y));

  /** The clamped bounds at x, or null where there is nothing to shade. */
  const at = (x: number): [number, number] | null => {
    const lo = lower ? lower(x) : -Infinity;
    const hi = upper ? upper(x) : Infinity;
    if ((lower && !Number.isFinite(lo)) || (upper && !Number.isFinite(hi))) return null;
    if (!(hi > lo)) return null;
    const a = clamp(lo);
    const b = clamp(hi);
    return b > a ? [a, b] : null;
  };

  // The grid, plus points just either side of each break; the region is never joined across a break.
  const count = Math.min(MAX_SAMPLES, Math.max(32, Math.ceil(((x1 - x0) * width) / (view.xMax - view.xMin))));
  const xs: number[] = [];
  for (let i = 0; i <= count; i++) xs.push(i === count ? x1 : x0 + ((x1 - x0) * i) / count);
  const eps = (x1 - x0) * 1e-9;
  const splitAfter = new Set<number>();
  for (const b of options.breaks ?? []) {
    if (!(b > x0 && b < x1)) continue;
    xs.push(b - eps, b + eps);
  }
  xs.sort((a, b) => a - b);
  for (const b of options.breaks ?? []) {
    if (!(b > x0 && b < x1)) continue;
    const i = xs.indexOf(b - eps);
    if (i >= 0) splitAfter.add(i);
  }

  /** Bisects between a sample inside the region and one outside; returns the last x inside and its bounds. */
  const edge = (inside: number, outside: number, bounds: [number, number]): [number, [number, number]] => {
    let a = inside;
    let ab = bounds;
    let b = outside;
    for (let i = 0; i < EDGE_STEPS; i++) {
      const m = (a + b) / 2;
      if (m === a || m === b) break;
      const mb = at(m);
      if (mb) {
        a = m;
        ab = mb;
      } else b = m;
    }
    return [a, ab];
  };

  const polygons: Vec2[][] = [];
  let top: Vec2[] = [];
  let bottom: Vec2[] = [];
  const push = (x: number, [lo, hi]: [number, number]) => {
    top.push([x, hi]);
    bottom.push([x, lo]);
  };
  const close = () => {
    if (top.length >= 2) polygons.push([...top, ...bottom.reverse()]);
    top = [];
    bottom = [];
  };

  let prev: [number, number] | null = null;
  for (let i = 0; i < xs.length; i++) {
    const x = xs[i]!;
    const cur = at(x);
    const joined = i > 0 && !splitAfter.has(i - 1);
    if (cur && prev && joined) push(x, cur);
    else if (cur && !prev && joined) {
      // The region starts between the previous sample and this one.
      const [xe, be] = edge(x, xs[i - 1]!, cur);
      push(xe, be);
      if (xe !== x) push(x, cur);
    } else if (!cur && prev && joined) {
      const [xe, be] = edge(xs[i - 1]!, x, prev);
      if (xe !== xs[i - 1]) push(xe, be);
      close();
    } else {
      // The first sample, or the far side of a break.
      close();
      if (cur) push(x, cur);
    }
    prev = cur;
  }
  close();
  return polygons;
}

/** A boundary curve of a region, in world coordinates. */
export interface RegionBoundary {
  segments: Vec2[][];
  /** Strict inequalities leave the boundary out of the region: drawn dashed. */
  dashed: boolean;
}

export interface RegionShape {
  polygons: Vec2[][];
  /** Boundary curves to draw with the region (inequalities only). */
  boundaries: RegionBoundary[];
}

/** Which text of the item an error is in: an expression, a function id, or an end of the x-range. */
export type RegionField = "f" | "g" | "fId" | "gId" | "inequality" | "min" | "max";

export type RegionGeometry = { ok: true; region: RegionShape } | { ok: false; field: RegionField; error: ExpressionError };

/**
 * The polygons (and boundaries) of a region item for a view shown at
 * `width` × `height` pixels. `items` are the scene's items: the functions a
 * region between graphs may name by id.
 */
export function regionGeometry(item: RegionItem, view: ViewRange, width: number, height: number, params: Params = {}, items: readonly Item[] = []): RegionGeometry {
  const resolved = resolveDomain(item.domain, params);
  if (!resolved.ok) return { ok: false, field: resolved.end, error: resolved.error };
  const domain = resolved.domain;
  const sample = (f: (x: number) => number) => sampleFunction(f, { view, width, height, domain });

  if (item.shape === "between") {
    const f = graphFunction(item.fId, item.f, items, params);
    if (!f.ok) return { ok: false, field: f.reference ? "fId" : "f", error: f.error };
    const g = graphFunction(item.gId, item.g.trim() === "" ? "0" : item.g, items, params);
    if (!g.ok) return { ok: false, field: g.reference ? "gId" : "g", error: g.error };
    const breaks = [...sample(f.f).breaks, ...sample(g.f).breaks];
    const lower = (x: number) => Math.min(f.f(x), g.f(x));
    const upper = (x: number) => Math.max(f.f(x), g.f(x));
    return { ok: true, region: { polygons: shadeBetween(lower, upper, { view, width, height, ...(domain ? { domain } : {}), breaks }), boundaries: [] } };
  }

  const parsed = parseInequality(item.inequality, params);
  if (!parsed.ok) return { ok: false, field: "inequality", error: parsed.error };
  const { lower, upper } = parsed.inequality;
  const breaks: number[] = [];
  const boundaries: RegionBoundary[] = [];
  for (const bound of [lower, upper]) {
    if (!bound) continue;
    const curve = sample(bound.f);
    breaks.push(...curve.breaks);
    boundaries.push({ segments: curve.segments, dashed: bound.strict });
  }
  const polygons = shadeBetween(lower?.f ?? null, upper?.f ?? null, { view, width, height, ...(domain ? { domain } : {}), breaks });
  return { ok: true, region: { polygons, boundaries } };
}
