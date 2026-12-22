/**
 * Finding the interesting points of graphs: where they cross the axes, where
 * they have a local maximum or minimum, and where two graphs meet. Used by the
 * app's "Analyze" panel and the MCP `analyze` tool, so students and Claude see
 * the same numbers.
 *
 * Everything is numeric and works on the visible part of the plane (and on a
 * function's own x-range): the graph is sampled on a fine grid, sign changes
 * and turning points are found between neighbouring samples, and refined by
 * bisection or golden-section search. Asymptotes and domain edges are not
 * reported as zeros or extrema.
 */
import { resolveDomain } from "./geometry.js";
import { compileFunction } from "./expression.js";
import { sceneParams, type FunctionItem, type Scene } from "./scene.js";

export interface AnalysisPoint {
  x: number;
  y: number;
}

export interface FunctionAnalysis {
  id: string;
  expr: string;
  /** Where the graph crosses or touches the x-axis. */
  zeros: AnalysisPoint[];
  maxima: AnalysisPoint[];
  minima: AnalysisPoint[];
  /** Where it crosses the y-axis (null if x = 0 is outside the x-range or f(0) is undefined). */
  yIntercept: AnalysisPoint | null;
}

/** The points where two graphs meet. */
export interface Intersections {
  a: string;
  b: string;
  points: AnalysisPoint[];
}

export interface SceneAnalysis {
  functions: FunctionAnalysis[];
  intersections: Intersections[];
}

export interface AnalysisOptions {
  /** Look only between these x (default: the view of the scene). */
  xMin?: number;
  xMax?: number;
}

/** Samples across the x-range. */
const SAMPLES = 2000;
/** Most points reported of one kind per function or pair. */
export const MAX_ANALYSIS_POINTS = 40;

type Fn = (x: number) => number;

/** Analyses the visible functions of `scene` that can be read. */
export function analyzeScene(scene: Scene, options: AnalysisOptions = {}): SceneAnalysis {
  const params = sceneParams(scene);
  const yScale = scene.view.yMax - scene.view.yMin;
  const lo = options.xMin ?? scene.view.xMin;
  const hi = options.xMax ?? scene.view.xMax;

  interface Compiled {
    item: FunctionItem;
    f: Fn;
    x0: number;
    x1: number;
  }
  const compiled: Compiled[] = [];
  for (const item of scene.items) {
    if (item.kind !== "function" || !item.visible || item.expr.trim() === "") continue;
    const c = compileFunction(item.expr, params);
    const d = resolveDomain(item.domain, params);
    if (!c.ok || !d.ok) continue;
    compiled.push({ item, f: c.f, x0: Math.max(lo, d.domain?.min ?? -Infinity), x1: Math.min(hi, d.domain?.max ?? Infinity) });
  }

  const functions = compiled.map(({ item, f, x0, x1 }): FunctionAnalysis => {
    const { zeros, maxima, minima } = x1 > x0 ? scan(f, x0, x1, yScale) : { zeros: [], maxima: [], minima: [] };
    const y0 = x0 <= 0 && 0 <= x1 ? f(0) : NaN;
    return { id: item.id, expr: item.expr, zeros: zeros.map((x) => ({ x, y: 0 })), maxima, minima, yIntercept: Number.isFinite(y0) ? { x: 0, y: y0 } : null };
  });

  const intersections: Intersections[] = [];
  for (let i = 0; i < compiled.length; i++) {
    for (let j = i + 1; j < compiled.length; j++) {
      const a = compiled[i]!;
      const b = compiled[j]!;
      const x0 = Math.max(a.x0, b.x0);
      const x1 = Math.min(a.x1, b.x1);
      if (!(x1 > x0)) continue;
      const { zeros } = scan((x) => a.f(x) - b.f(x), x0, x1, yScale);
      const points = zeros.map((x) => ({ x, y: a.f(x) }));
      if (points.length > 0) intersections.push({ a: a.item.id, b: b.item.id, points });
    }
  }
  return { functions, intersections };
}

/** Zeros and turning points of `f` on [x0, x1]. */
function scan(f: Fn, x0: number, x1: number, yScale: number): { zeros: number[]; maxima: AnalysisPoint[]; minima: AnalysisPoint[] } {
  const n = SAMPLES;
  const h = (x1 - x0) / n;
  const xs: number[] = [];
  const ys: number[] = [];
  for (let i = 0; i <= n; i++) {
    const x = i === n ? x1 : x0 + h * i;
    xs.push(x);
    ys.push(f(x));
  }
  const finite = ys.filter(Number.isFinite);
  // A function that is zero everywhere (such as f - f) has no isolated points.
  if (finite.length > 0 && finite.every((y) => y === 0)) return { zeros: [], maxima: [], minima: [] };

  const tol = 1e-6 * Math.max(1, yScale);
  const zeros: number[] = [];
  for (let i = 0; i < n; i++) {
    const [ya, yb] = [ys[i]!, ys[i + 1]!];
    if (ya === 0) zeros.push(xs[i]!);
    else if (Number.isFinite(ya) && Number.isFinite(yb) && ya * yb < 0) {
      const root = bisect(f, xs[i]!, xs[i + 1]!, ya);
      // Across an asymptote the sign changes too, but the value stays large.
      if (Math.abs(f(root)) <= tol) zeros.push(root);
    }
  }
  if (ys[n] === 0) zeros.push(xs[n]!);

  const maxima: AnalysisPoint[] = [];
  const minima: AnalysisPoint[] = [];
  for (let i = 1; i < n; i++) {
    const [a, b, c] = [ys[i - 1]!, ys[i]!, ys[i + 1]!];
    if (!Number.isFinite(a) || !Number.isFinite(b) || !Number.isFinite(c)) continue;
    const isMax = b > a && b >= c;
    const isMin = b < a && b <= c;
    if (!isMax && !isMin) continue;
    const x = golden(f, xs[i - 1]!, xs[i + 1]!, isMax);
    const y = f(x);
    if (!smooth(f, x, y, h / 50, yScale)) continue;
    (isMax ? maxima : minima).push({ x, y });
    // A graph that only touches the x-axis has no sign change.
    if (Math.abs(y) <= 1e-9 * Math.max(1, yScale) && !zeros.some((z) => Math.abs(z - x) <= 2 * h)) zeros.push(x);
  }

  zeros.sort((p, q) => p - q);
  return { zeros: dedupe(zeros, h * 1e-3).slice(0, MAX_ANALYSIS_POINTS), maxima: maxima.slice(0, MAX_ANALYSIS_POINTS), minima: minima.slice(0, MAX_ANALYSIS_POINTS) };
}

/** Bisection for the root between a and b, where f(a) has the sign of `fa`. */
function bisect(f: Fn, a: number, b: number, fa: number): number {
  let lo = a;
  let hi = b;
  for (let i = 0; i < 80; i++) {
    const m = (lo + hi) / 2;
    if (m === lo || m === hi) break;
    const fm = f(m);
    if (fm === 0) return m;
    if (Math.sign(fm) === Math.sign(fa)) lo = m;
    else hi = m;
  }
  return (lo + hi) / 2;
}

/** Golden-section search for the maximum (or minimum) of f on [a, b]. */
function golden(f: Fn, a: number, b: number, max: boolean): number {
  const g = (x: number) => (max ? -f(x) : f(x));
  const r = (Math.sqrt(5) - 1) / 2;
  let lo = a;
  let hi = b;
  let c = hi - r * (hi - lo);
  let d = lo + r * (hi - lo);
  let gc = g(c);
  let gd = g(d);
  for (let i = 0; i < 100 && hi - lo > 1e-14 * Math.max(1, Math.abs(lo)); i++) {
    if (gc < gd) {
      hi = d;
      d = c;
      gd = gc;
      c = hi - r * (hi - lo);
      gc = g(c);
    } else {
      lo = c;
      c = d;
      gc = gd;
      d = lo + r * (hi - lo);
      gd = g(d);
    }
  }
  return (lo + hi) / 2;
}

/** Whether the graph is continuous around (x, y): not an asymptote or the edge of the domain. */
function smooth(f: Fn, x: number, y: number, delta: number, yScale: number): boolean {
  if (!Number.isFinite(y)) return false;
  const limit = 0.25 * Math.max(yScale, Math.abs(y));
  return [x - delta, x + delta].every((p) => Number.isFinite(f(p)) && Math.abs(f(p) - y) <= limit);
}

/** Sorted values without neighbours closer than `eps`. */
function dedupe(values: number[], eps: number): number[] {
  return values.filter((v, i) => i === 0 || v - values[i - 1]! > eps);
}

/** A number for display: four significant digits, no trailing zeros, "0" for tiny values. */
export function formatValue(v: number): string {
  if (!Number.isFinite(v)) return String(v);
  if (Math.abs(v) < 1e-6) return "0";
  return String(Number(v.toPrecision(4)));
}
