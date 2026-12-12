/**
 * Shading geometry shared by the clean and the pencil look: region polygons
 * in screen space, hatch lines clipped to them, and dashed lines.
 *
 * Hatch lines are clipped to the polygons before they become strokes (even-odd
 * rule over all polygons of a region), so the pencil's tapered ends stay
 * inside the region. Lines are laid out on the page (screen space): 45° looks
 * like 45° whatever the scales of the axes. They are anchored to the origin
 * of the maths plane, so the hatching moves with the graph when it is panned.
 */
import { regionGeometry, type ExpressionError, type Item, type Params, type RegionField, type RegionItem, type ShadingStyle, type Vec2, type ViewTransform } from "@bluegraph/core";
import { simplify } from "./pencil/hand.js";

/** One layer of parallel hatch lines. */
export interface HatchLayer {
  /** Direction on the page in degrees, counter-clockwise from the x-axis. */
  angle: number;
  /** Distance between neighbouring lines in CSS pixels. */
  spacing: number;
}

/** Hatch spacing in CSS pixels at tone 0 (light) and tone 1 (dark). */
const LIGHT_SPACING = 13;
const DARK_SPACING = 4.5;

/** The hatch layers of a style: one for hatching, two crossing for cross-hatching, none for smudge. */
export function hatchLayers(style: ShadingStyle, tone: number, angle: number): HatchLayer[] {
  const t = Math.min(1, Math.max(0, tone));
  const spacing = LIGHT_SPACING + (DARK_SPACING - LIGHT_SPACING) * t;
  if (style === "hatch") return [{ angle, spacing }];
  // Two layers make each a bit sparser for the same tone.
  if (style === "crosshatch") return [{ angle, spacing: spacing * 1.3 }, { angle: angle + 90, spacing: spacing * 1.3 }];
  return [];
}

/** Unit direction of a page angle (degrees, counter-clockwise; screen y points down). */
export function pageDirection(angle: number): Vec2 {
  const a = (angle * Math.PI) / 180;
  return [Math.cos(a), -Math.sin(a)];
}

/**
 * The parts of the line `origin + t · dir` inside `polygons` (even-odd rule),
 * as increasing parameter intervals [t0, t1].
 */
export function clipLine(polygons: readonly (readonly Vec2[])[], origin: Vec2, dir: Vec2): [number, number][] {
  const [ox, oy] = origin;
  const [dx, dy] = dir;
  // Signed distance (times |dir|) of a point from the line.
  const side = (p: Vec2) => (p[0] - ox) * -dy + (p[1] - oy) * dx;
  const dd = dx * dx + dy * dy;
  const ts: number[] = [];
  for (const polygon of polygons) {
    const n = polygon.length;
    for (let i = 0; i < n; i++) {
      const p = polygon[i]!;
      const q = polygon[(i + 1) % n]!;
      const sp = side(p);
      const sq = side(q);
      // Half-open rule: a vertex on the line counts for one of its edges only.
      if (sp > 0 === sq > 0) continue;
      const k = sp / (sp - sq);
      const x = p[0] + (q[0] - p[0]) * k;
      const y = p[1] + (q[1] - p[1]) * k;
      ts.push(((x - ox) * dx + (y - oy) * dy) / dd);
    }
  }
  ts.sort((a, b) => a - b);
  const out: [number, number][] = [];
  for (let i = 0; i + 1 < ts.length; i += 2) if (ts[i + 1]! > ts[i]!) out.push([ts[i]!, ts[i + 1]!]);
  return out;
}

/** A straight piece of a hatch line, in screen pixels. */
export type HatchSegment = [Vec2, Vec2];

export interface HatchOptions {
  /** A point every layer has a line through (the origin of the maths plane), so hatching moves with the graph. */
  anchor?: Vec2;
  /**
   * Called for each line before clipping: returns a small change of its
   * offset (px) and angle (degrees), so hand-made hatching is uneven.
   */
  jitter?: () => { offset: number; angle: number };
}

/** The hatch lines of one layer clipped to `polygons` (screen pixels). */
export function hatchSegments(polygons: readonly (readonly Vec2[])[], layer: HatchLayer, options: HatchOptions = {}): HatchSegment[] {
  if (polygons.length === 0 || !(layer.spacing > 0)) return [];
  const dir = pageDirection(layer.angle);
  const normal: Vec2 = [-dir[1], dir[0]];
  const along = (p: Vec2) => p[0] * normal[0] + p[1] * normal[1];
  let lo = Infinity;
  let hi = -Infinity;
  for (const polygon of polygons) {
    for (const p of polygon) {
      const c = along(p);
      if (c < lo) lo = c;
      if (c > hi) hi = c;
    }
  }
  const anchor = options.anchor ? along(options.anchor) : 0;
  const first = Math.ceil((lo - anchor) / layer.spacing);
  const last = Math.floor((hi - anchor) / layer.spacing);
  const out: HatchSegment[] = [];
  for (let k = first; k <= last; k++) {
    const j = options.jitter?.() ?? { offset: 0, angle: 0 };
    const c = anchor + k * layer.spacing + j.offset;
    const d = j.angle === 0 ? dir : pageDirection(layer.angle + j.angle);
    // A point of the line: on the normal through the anchor (or the page origin).
    const origin: Vec2 = [normal[0] * c, normal[1] * c];
    for (const [t0, t1] of clipLine(polygons, origin, d)) {
      out.push([
        [origin[0] + d[0] * t0, origin[1] + d[1] * t0],
        [origin[0] + d[0] * t1, origin[1] + d[1] * t1],
      ]);
    }
  }
  return out;
}

/** Cuts a polyline into dashes `dash` long with `gap` between them. */
export function dashPolyline(points: readonly Vec2[], dash: number, gap: number, phase = 0): Vec2[][] {
  const out: Vec2[][] = [];
  if (points.length < 2 || !(dash > 0) || !(gap >= 0)) return out;
  const period = dash + gap;
  // Position within the pattern: [0, dash) draws, [dash, period) is a gap.
  let pos = ((phase % period) + period) % period;
  let current: Vec2[] | null = pos < dash ? [[points[0]![0], points[0]![1]]] : null;
  for (let i = 1; i < points.length; i++) {
    const [ax, ay] = points[i - 1]!;
    const [bx, by] = points[i]!;
    const len = Math.hypot(bx - ax, by - ay);
    let done = 0;
    while (done < len) {
      const boundary = pos < dash ? dash : period;
      const step = Math.min(boundary - pos, len - done);
      done += step;
      pos += step;
      const t = done / len;
      const p: Vec2 = [ax + (bx - ax) * t, ay + (by - ay) * t];
      if (current) current.push(p);
      if (pos >= boundary - 1e-9) {
        if (boundary === dash) {
          if (current && current.length >= 2) out.push(current);
          current = null;
        } else {
          pos = 0;
          current = [p];
        }
      }
    }
  }
  if (current && current.length >= 2) out.push(current);
  return out;
}

/** A region ready to draw: polygons and boundaries in screen pixels (CSS). */
export interface ScreenRegion {
  polygons: Vec2[][];
  boundaries: { segments: Vec2[][]; dashed: boolean }[];
}

export type ScreenRegionResult = { ok: true; region: ScreenRegion } | { ok: false; field: RegionField; error: ExpressionError };

/** The geometry of a region item in screen pixels, simplified to a fraction of a pixel. */
export function screenRegion(item: RegionItem, t: ViewTransform, params: Params = {}, items: readonly Item[] = []): ScreenRegionResult {
  const g = regionGeometry(item, t.view, t.width, t.height, params, items);
  if (!g.ok) return g;
  const toScreen = (points: readonly Vec2[]) => points.map(([x, y]) => t.toScreen(x, y));
  return {
    ok: true,
    region: {
      polygons: g.region.polygons.map((p) => simplify(toScreen(p), 0.2)).filter((p) => p.length >= 3),
      boundaries: g.region.boundaries.map((b) => ({ dashed: b.dashed, segments: b.segments.map(toScreen) })),
    },
  };
}

/** Length of the dashes and gaps of strict boundaries, in CSS pixels. */
export const DASH = 7;
export const DASH_GAP = 5;
