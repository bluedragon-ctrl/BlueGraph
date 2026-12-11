import { describe, expect, it } from "vitest";
import { compileFunction } from "./expression.js";
import { clipVertically, sampleFunction, type SampledCurve } from "./sampling.js";
import type { Vec2 } from "./view.js";

const view = { xMin: -10, xMax: 10, yMin: -7, yMax: 7 };
const W = 800;
const H = 560;
const sx = W / (view.xMax - view.xMin);
const sy = H / (view.yMax - view.yMin);

function fn(source: string): (x: number) => number {
  const r = compileFunction(source);
  if (!r.ok) throw new Error(r.error.message);
  return r.f;
}

function sample(source: string, options: Partial<Parameters<typeof sampleFunction>[1]> = {}): SampledCurve {
  return sampleFunction(fn(source), { view, width: W, height: H, ...options });
}

/** Pixel distance from a point to the nearest polyline (looking only at steps within 2 px in x). */
function distancePx(curve: SampledCurve, x: number, y: number): number {
  const reach = 2 / sx;
  let best = Infinity;
  for (const seg of curve.segments) {
    if (seg[0][0] > x + reach || seg[seg.length - 1][0] < x - reach) continue;
    // First point with x ≥ x - reach (points are in increasing x).
    let lo = 0;
    let hi = seg.length - 1;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (seg[mid][0] < x - reach) lo = mid + 1;
      else hi = mid;
    }
    for (let i = Math.max(1, lo); i < seg.length && seg[i - 1][0] <= x + reach; i++) {
      const [ax, ay] = [seg[i - 1][0] * sx, seg[i - 1][1] * sy];
      const [bx, by] = [seg[i][0] * sx, seg[i][1] * sy];
      const [px, py] = [x * sx, y * sy];
      const dx = bx - ax;
      const dy = by - ay;
      const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy || 1)));
      best = Math.min(best, Math.hypot(px - (ax + t * dx), py - (ay + t * dy)));
    }
  }
  return best;
}

/** Largest pixel distance between the curve and the polylines, over visible points away from breaks. */
function maxErrorPx(curve: SampledCurve, f: (x: number) => number, n = 4000): number {
  let worst = 0;
  for (let i = 0; i <= n; i++) {
    const x = view.xMin + ((view.xMax - view.xMin) * i) / n;
    const y = f(x);
    if (!Number.isFinite(y) || y < view.yMin || y > view.yMax) continue;
    if (curve.breaks.some((b) => Math.abs(b - x) < 1e-3)) continue;
    worst = Math.max(worst, distancePx(curve, x, y));
  }
  return worst;
}

const pointCount = (c: SampledCurve) => c.segments.reduce((n, s) => n + s.length, 0);

/** No polyline step crosses x = a. */
const crosses = (c: SampledCurve, a: number) => c.segments.some((s) => s.some((p, i) => i > 0 && s[i - 1][0] < a && p[0] > a));

describe("sampleFunction", () => {
  it("x^2: one smooth polyline with few points", () => {
    const c = sample("x^2");
    expect(c.segments).toHaveLength(1);
    expect(c.breaks).toEqual([]);
    expect(maxErrorPx(c, fn("x^2"))).toBeLessThan(0.5);
    expect(pointCount(c)).toBeLessThan(600);
    // Cut one view height above the view: y ≤ 21.
    const seg = c.segments[0];
    expect(seg[0][1]).toBeCloseTo(21, 9);
    expect(seg[0][0]).toBeCloseTo(-Math.sqrt(21), 3);
    expect(seg[seg.length - 1][0]).toBeCloseTo(Math.sqrt(21), 3);
  });

  it("1/x: two branches split at the asymptote", () => {
    const c = sample("1/x");
    expect(c.segments).toHaveLength(2);
    expect(c.breaks).toHaveLength(1);
    expect(Math.abs(c.breaks[0])).toBeLessThan(1e-6);
    expect(crosses(c, 0)).toBe(false);
    expect(maxErrorPx(c, fn("1/x"))).toBeLessThan(0.5);
    // Each branch runs off the screen near the asymptote.
    expect(c.segments[0].at(-1)![1]).toBeLessThan(view.yMin);
    expect(c.segments[1][0][1]).toBeGreaterThan(view.yMax);
  });

  it("1/x with an asymptote between grid points", () => {
    const c = sample("1/(x - 0.123)");
    expect(c.segments).toHaveLength(2);
    expect(c.breaks).toHaveLength(1);
    expect(c.breaks[0]).toBeCloseTo(0.123, 9);
    expect(crosses(c, 0.123)).toBe(false);
  });

  it.each([0, 0.3])("1/(x - %d)^2: breaks where both sides go up", (a) => {
    const c = sample(`1/(x - ${a})^2`);
    expect(c.breaks).toHaveLength(1);
    // Both sides go up, so the zoom can't bracket the pole: it is found to the sampling width only.
    expect(c.breaks[0]).toBeCloseTo(a, 6);
    expect(crosses(c, a)).toBe(false);
    expect(c.segments).toHaveLength(2);
  });

  it("tan(x): one branch per period, split at every asymptote", () => {
    const c = sample("tan(x)");
    const asymptotes = [-2.5, -1.5, -0.5, 0.5, 1.5, 2.5].map((k) => k * Math.PI);
    expect(c.breaks).toHaveLength(asymptotes.length);
    c.breaks.forEach((b, i) => expect(b).toBeCloseTo(asymptotes[i], 9));
    expect(c.segments).toHaveLength(asymptotes.length + 1);
    for (const a of asymptotes) expect(crosses(c, a)).toBe(false);
    expect(maxErrorPx(c, fn("tan(x)"))).toBeLessThan(0.5);
  });

  it("sqrt(x): starts exactly at the domain edge", () => {
    const c = sample("sqrt(x)");
    expect(c.segments).toHaveLength(1);
    expect(c.breaks).toEqual([]);
    const [x0, y0] = c.segments[0][0];
    expect(x0).toBeGreaterThanOrEqual(0);
    expect(x0).toBeLessThan(1e-9);
    expect(y0).toBeLessThan(1e-4);
    expect(c.segments[0].at(-1)![0]).toBe(10);
    expect(maxErrorPx(c, fn("sqrt(x)"))).toBeLessThan(0.5);
  });

  it("ln(x): starts at the domain edge, running down off the screen", () => {
    const c = sample("ln(x)");
    expect(c.segments).toHaveLength(1);
    expect(c.breaks).toEqual([]);
    const [x0, y0] = c.segments[0][0];
    expect(x0).toBeGreaterThan(0);
    // Off-screen parts are coarse, so the cut point is only roughly on the curve.
    expect(x0).toBeLessThan(0.01);
    // Cut one view height below the view.
    expect(y0).toBeCloseTo(-21, 9);
    expect(maxErrorPx(c, fn("ln(x)"))).toBeLessThan(0.5);
  });

  it("sin(50x): follows a fast oscillation without aliasing", () => {
    const c = sample("sin(50x)");
    expect(c.segments).toHaveLength(1);
    expect(c.breaks).toEqual([]);
    expect(maxErrorPx(c, fn("sin(50x)"), 20_000)).toBeLessThan(0.5);
    // Every peak is reached.
    const ys = c.segments[0].map((p) => p[1]);
    expect(Math.max(...ys)).toBeGreaterThan(0.999);
    expect(Math.min(...ys)).toBeLessThan(-0.999);
  });

  it("floor(x): a break at every jump, no vertical lines", () => {
    const c = sample("floor(x)");
        // Jumps at -9 … 10 (the last one at the right edge of the view).
    expect(c.breaks).toHaveLength(20);
    c.breaks.forEach((b, i) => expect(b).toBeCloseTo(i - 9, 9));
    for (const seg of c.segments) {
      const ys = new Set(seg.map((p) => p[1]));
      expect(ys.size).toBe(1);
    }
  });

  it("sqrt(4 - x^2): a closed interval of the domain", () => {
    const c = sample("sqrt(4 - x^2)");
    expect(c.segments).toHaveLength(1);
    const seg = c.segments[0];
    expect(seg[0][0]).toBeCloseTo(-2, 9);
    expect(seg.at(-1)![0]).toBeCloseTo(2, 9);
  });

  it("respects a domain restriction", () => {
    const c = sample("x^2", { domain: { min: 0, max: 2 } });
    expect(c.segments).toHaveLength(1);
    expect(c.segments[0][0]).toEqual([0, 0]);
    expect(c.segments[0].at(-1)).toEqual([2, 4]);
    expect(sample("x", { domain: { min: 20 } }).segments).toEqual([]);
  });

  it("gives nothing for a function undefined everywhere", () => {
    expect(sample("sqrt(-1 - x^2)")).toEqual({ segments: [], breaks: [] });
  });

  it("is deterministic", () => {
    expect(sample("sin(3x)/x")).toEqual(sample("sin(3x)/x"));
  });

  it("stays within the evaluation budget on wild functions", () => {
    let calls = 0;
    const f = fn("sin(1/x)");
    const c = sampleFunction((x) => (calls++, f(x)), { view, width: W, height: H, maxEvaluations: 20_000 });
    expect(calls).toBeLessThan(20_000 + 2000);
    expect(c.segments.length).toBeGreaterThan(0);
  });
});

describe("clipVertically", () => {
  it("splits polylines where they leave the band", () => {
    const seg: Vec2[] = [
      [0, 0],
      [1, 2],
      [2, 0],
      [3, -2],
      [4, 0],
    ];
    expect(clipVertically([seg], -1, 1)).toEqual([
      [[0, 0], [0.5, 1]],
      [[1.5, 1], [2, 0], [2.5, -1]],
      [[3.5, -1], [4, 0]],
    ]);
  });

  it("keeps a step that passes straight through the band", () => {
    expect(clipVertically([[[0, 10], [1, -10]]], -1, 1)).toEqual([[[0.45, 1], [0.55, -1]]]);
  });
});
