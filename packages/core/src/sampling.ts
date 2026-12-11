/**
 * Adaptive sampling of y = f(x) into polylines.
 *
 * The x-range is split into a fine uniform grid (about one interval per four
 * pixels); each interval is bisected until the midpoint and quarter points lie
 * within a fraction of a pixel (vertically) of the chord. On top of that:
 *
 * - **Domain gaps** (sqrt(x), ln(x)): where f becomes undefined (NaN or
 *   ±Infinity) the boundary is found by bisection, the polyline ends there and
 *   a new one starts where f is defined again.
 * - **Breaks** (1/x, tan(x), floor(x)): an interval that is still not straight
 *   when it is a tiny fraction of a pixel wide, and jumps on screen, is zoomed
 *   into further; if the jump persists it is a discontinuity. The polyline is
 *   split and the x of the break is reported, so no vertical line is drawn
 *   across an asymptote.
 * - **Off-screen parts** beyond a margin above and below the view are left
 *   coarse (when they are monotone and even) and are cut off at that margin.
 *
 * Everything is deterministic: the same input gives the same points.
 */
import type { Vec2, ViewRange } from "./view.js";

export interface SampleOptions {
  /** The visible part of the plane; x is sampled over it. */
  view: ViewRange;
  /** Screen size in pixels, which sets the precision. */
  width: number;
  height: number;
  /** Restricts x further (both ends inclusive). */
  domain?: { min?: number; max?: number };
  /** Largest allowed vertical distance in pixels between the polyline and the curve (default 0.25). */
  tolerance?: number;
  /** Polylines are cut this many view heights above and below the view (default 1). */
  clipMargin?: number;
  /** Stops refining after this many evaluations of f (default 50 000). */
  maxEvaluations?: number;
}

export interface SampledCurve {
  /** Polylines in world coordinates, in increasing x; each has at least two points (isolated points are dropped). */
  segments: Vec2[][];
  /** x of each detected discontinuity (asymptote, jump, undefined point), increasing. */
  breaks: number[];
}

/** Halvings of a grid interval before it counts as a single point. */
const MAX_DEPTH = 18;
/** Halvings of a grid interval when searching an undefined interval for defined islands. */
const GAP_DEPTH = 4;
/** Further halvings when checking whether a jump is a real discontinuity. */
const ZOOM_STEPS = 30;
/** Off-screen parts are left coarse only when their steps differ by at most this factor. */
const MAX_STEP_RATIO = 4;
/**
 * Inner grid points are shifted by this (irrational) fraction of the grid
 * step, so they rarely land exactly on "nice" x such as 0 or 0.5, where poles
 * and jumps tend to sit.
 */
const GRID_PHASE = Math.SQRT2 - 1;

export function sampleFunction(f: (x: number) => number, options: SampleOptions): SampledCurve {
  const { view, width, height } = options;
  const tolerance = options.tolerance ?? 0.25;
  const clipMargin = options.clipMargin ?? 1;
  const maxEvaluations = options.maxEvaluations ?? 50_000;

  const x0 = Math.max(view.xMin, options.domain?.min ?? -Infinity);
  const x1 = Math.min(view.xMax, options.domain?.max ?? Infinity);
  if (!(x1 > x0) || !(width > 0) || !(height > 0)) return { segments: [], breaks: [] };

  const sx = width / (view.xMax - view.xMin);
  const sy = height / (view.yMax - view.yMin);
  const gridCount = Math.min(2000, Math.max(16, Math.ceil(((x1 - x0) * sx) / 4)));
  const gridWidth = (x1 - x0) / gridCount;
  const minWidth = gridWidth / 2 ** MAX_DEPTH;
  const gapWidth = gridWidth / 2 ** GAP_DEPTH;
  const edgeWidth = Math.max((x1 - x0) * 1e-12, Number.EPSILON * Math.max(Math.abs(x0), Math.abs(x1)) * 4);
  const jumpPx = Math.max(1, 4 * tolerance);

  let evaluations = 0;
  const evaluate = (x: number): number => {
    evaluations++;
    return f(x);
  };
  const exhausted = () => evaluations >= maxEvaluations;

  const segments: Vec2[][] = [];
  const breaks: number[] = [];
  let current: Vec2[] | null = null;
  /** x where the last polyline ended because f became undefined. */
  let lastEdge: number | null = null;

  const emit = (x: number, y: number) => {
    if (current === null) current = [];
    current.push([x, y]);
  };
  const cut = () => {
    if (current !== null && current.length >= 2) segments.push(current);
    current = null;
  };

  const viewHeight = view.yMax - view.yMin;
  const clipLo = view.yMin - clipMargin * viewHeight;
  const clipHi = view.yMax + clipMargin * viewHeight;
  /** Side of a value outside the clip band: 1 above, -1 below, 0 inside (those parts are cut off later). */
  const side = (y: number) => (y > clipHi ? 1 : y < clipLo ? -1 : 0);

  /** Records a discontinuity; neighbouring candidates (both sides of a pole) count once, at the larger jump. */
  let lastBreakJump = 0;
  const addBreak = (x: number, jump: number) => {
    const last = breaks.length - 1;
    if (last >= 0 && x - breaks[last] <= 4 * minWidth) {
      if (jump > lastBreakJump) {
        breaks[last] = x;
        lastBreakJump = jump;
      }
      return;
    }
    breaks.push(x);
    lastBreakJump = jump;
  };

  /**
   * Vertical pixel distance of (x, y) from the chord a–b. Unlike the
   * perpendicular distance it measures bending, not steepness: a steep straight
   * stretch passes, while a pole or a jump (where a near-vertical chord passes
   * close to every point) does not.
   */
  const deviation = (xa: number, ya: number, xb: number, yb: number, x: number, y: number) =>
    Math.abs(y - (ya + ((yb - ya) * (x - xa)) / (xb - xa))) * sy;

  /** Total vertical travel of five values, in pixels. */
  const travel = (y0: number, y1: number, y2: number, y3: number, y4: number) =>
    (Math.abs(y1 - y0) + Math.abs(y2 - y1) + Math.abs(y3 - y2) + Math.abs(y4 - y3)) * sy;

  /**
   * Whether a visible jump within a tiny interval is a real discontinuity:
   * zooms far into the steepest step. A jump or a pole keeps its size (or
   * becomes undefined); a steep but smooth stretch, such as ln(x) close to 0,
   * flattens out. Returns the x of the discontinuity, or null.
   */
  const discontinuity = (xs: number[], ys: number[]): number | null => {
    let k = 0;
    for (let i = 1; i < 4; i++) if (Math.abs(ys[i + 1] - ys[i]) > Math.abs(ys[k + 1] - ys[k])) k = i;
    let xl = xs[k];
    let yl = ys[k];
    let xr = xs[k + 1];
    let yr = ys[k + 1];
    for (let i = 0; i < ZOOM_STEPS; i++) {
      const xm = (xl + xr) / 2;
      if (xm === xl || xm === xr) break;
      const ym = evaluate(xm);
      if (!Number.isFinite(ym)) return xm;
      if (Math.abs(ym - yl) >= Math.abs(yr - ym)) {
        xr = xm;
        yr = ym;
      } else {
        xl = xm;
        yl = ym;
      }
    }
    return Math.abs(yr - yl) * sy > jumpPx ? (xl + xr) / 2 : null;
  };

  /** Bisects between a defined x and an undefined x; returns the last defined point found. */
  const findEdge = (defined: number, yDefined: number, undefinedX: number): Vec2 => {
    let lo = defined;
    let yLo = yDefined;
    let hi = undefinedX;
    while (Math.abs(hi - lo) > edgeWidth) {
      const m = (lo + hi) / 2;
      if (m === lo || m === hi) break;
      const ym = evaluate(m);
      if (Number.isFinite(ym)) {
        lo = m;
        yLo = ym;
      } else hi = m;
    }
    return [lo, yLo];
  };

  /**
   * Emits the curve over (xa, xb]; the point at xa has already been handled.
   * `ym` is f at the midpoint when it is already known.
   */
  const refine = (xa: number, ya: number, xb: number, yb: number, ym?: number): void => {
    const w = xb - xa;
    const xm = xa + w / 2;
    const da = Number.isFinite(ya);
    const db = Number.isFinite(yb);

    if (!da && !db) {
      // Look for small islands where f is defined.
      if (w <= gapWidth || exhausted()) return;
      const y = ym ?? evaluate(xm);
      refine(xa, ya, xm, y);
      refine(xm, y, xb, yb);
      return;
    }

    if (da !== db) {
      // A domain edge (or an undefined point) inside this interval.
      if (da) {
        const [xe, ye] = findEdge(xa, ya, xb);
        if (xe > xa) refine(xa, ya, xe, ye);
        cut();
        lastEdge = xe;
      } else {
        const [xe, ye] = findEdge(xb, yb, xa);
        if (lastEdge !== null && xe - lastEdge <= minWidth) addBreak((lastEdge + xe) / 2, Infinity);
        lastEdge = null;
        emit(xe, ye);
        if (xb > xe) refine(xe, ye, xb, yb);
      }
      return;
    }

    // Both ends defined.
    const y = ym ?? evaluate(xm);
    if (!Number.isFinite(y)) {
      refine(xa, ya, xm, y);
      refine(xm, y, xb, yb);
      return;
    }
    const atMinWidth = w <= minWidth;
    if (exhausted() && !atMinWidth) {
      emit(xb, yb);
      return;
    }

    const xq1 = xa + w / 4;
    const xq3 = xa + (3 * w) / 4;
    const yq1 = evaluate(xq1);
    const yq3 = evaluate(xq3);
    const quartersDefined = Number.isFinite(yq1) && Number.isFinite(yq3);

    if (atMinWidth) {
      const jump = quartersDefined ? travel(ya, yq1, y, yq3, yb) : 0;
      const at = jump > jumpPx ? discontinuity([xa, xq1, xm, xq3, xb], [ya, yq1, y, yq3, yb]) : null;
      if (at !== null) {
        // xa ends this polyline; the next one starts on the far side of the jump.
        cut();
        addBreak(at, jump);
        current = [[xb, yb]];
      } else emit(xb, yb);
      return;
    }

    if (quartersDefined) {
      // Monotone and entirely beyond the clip band on one side: no need for detail.
      const s = side(ya);
      if (s !== 0 && side(yq1) === s && side(y) === s && side(yq3) === s && side(yb) === s) {
        const up = ya <= yq1 && yq1 <= y && y <= yq3 && yq3 <= yb;
        const down = ya >= yq1 && yq1 >= y && y >= yq3 && yq3 >= yb;
        // Steps that grow fast may hide a pole between two samples.
        const d = [Math.abs(yq1 - ya), Math.abs(y - yq1), Math.abs(yq3 - y), Math.abs(yb - yq3)];
        const even = Math.max(...d) <= MAX_STEP_RATIO * Math.min(...d);
        if ((up || down) && even) {
          emit(xb, yb);
          return;
        }
      }
      if (
        deviation(xa, ya, xb, yb, xm, y) <= tolerance &&
        deviation(xa, ya, xb, yb, xq1, yq1) <= tolerance &&
        deviation(xa, ya, xb, yb, xq3, yq3) <= tolerance
      ) {
        emit(xb, yb);
        return;
      }
    }

    refine(xa, ya, xm, y, yq1);
    refine(xm, y, xb, yb, yq3);
  };

  let xa = x0;
  let ya = evaluate(xa);
  if (Number.isFinite(ya)) emit(xa, ya);
  for (let i = 1; i <= gridCount; i++) {
    const xb = i === gridCount ? x1 : x0 + (i - 1 + GRID_PHASE) * gridWidth;
    const yb = evaluate(xb);
    refine(xa, ya, xb, yb);
    xa = xb;
    ya = yb;
  }
  cut();

  const clipped = Number.isFinite(clipMargin) ? clipVertically(segments, clipLo, clipHi) : segments;
  return { segments: clipped, breaks };
}

/** Cuts polylines to the band lo ≤ y ≤ hi, splitting them where they leave it. */
export function clipVertically(segments: Vec2[][], lo: number, hi: number): Vec2[][] {
  const out: Vec2[][] = [];
  const inside = (p: Vec2) => p[1] >= lo && p[1] <= hi;
  const crossing = (p: Vec2, q: Vec2, y: number): Vec2 => [p[0] + ((q[0] - p[0]) * (y - p[1])) / (q[1] - p[1]), y];
  for (const seg of segments) {
    let current: Vec2[] = [];
    const flush = () => {
      if (current.length >= 2) out.push(current);
      current = [];
    };
    if (inside(seg[0])) current.push(seg[0]);
    for (let i = 1; i < seg.length; i++) {
      const p = seg[i - 1];
      const q = seg[i];
      const pin = inside(p);
      const qin = inside(q);
      if (pin && qin) current.push(q);
      else if (pin) {
        current.push(crossing(p, q, q[1] > hi ? hi : lo));
        flush();
      } else if (qin) {
        current.push(crossing(p, q, p[1] > hi ? hi : lo), q);
      } else if ((p[1] > hi && q[1] < lo) || (p[1] < lo && q[1] > hi)) {
        // Passes straight through the band.
        out.push([crossing(p, q, p[1] > hi ? hi : lo), crossing(p, q, q[1] > hi ? hi : lo)]);
      }
    }
    flush();
  }
  return out;
}
