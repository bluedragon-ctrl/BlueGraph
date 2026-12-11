import type { Vec2 } from "@bluegraph/core";
import { describe, expect, it } from "vitest";
import { arcLengths, handCurve, handLine, resample, rulerLine, simplify, slice, wobble } from "./hand.js";
import { createRng, hashString, mixSeed, noise1D } from "./random.js";

const length = (points: readonly Vec2[]) => arcLengths(points).at(-1)!;
/** Distance from p to the segment ab. */
function distToSegment(p: Vec2, a: Vec2, b: Vec2): number {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / (dx * dx + dy * dy)));
  return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy);
}

describe("random", () => {
  it("is deterministic and depends on the seed", () => {
    const a = createRng(42);
    const b = createRng(42);
    const c = createRng(43);
    const xs = [a.next(), a.next(), a.next()];
    expect([b.next(), b.next(), b.next()]).toEqual(xs);
    expect(c.next()).not.toBe(xs[0]);
    for (const x of xs) expect(x).toBeGreaterThanOrEqual(0);
    for (const x of xs) expect(x).toBeLessThan(1);
  });

  it("hashes strings and mixes seeds", () => {
    expect(hashString("parabola")).toBe(hashString("parabola"));
    expect(hashString("parabola")).not.toBe(hashString("parabolb"));
    expect(mixSeed(1, 2)).not.toBe(mixSeed(2, 1));
  });

  it("has smooth, bounded noise", () => {
    for (let x = 0; x < 20; x += 0.1) {
      expect(Math.abs(noise1D(x, 7))).toBeLessThanOrEqual(1);
      expect(Math.abs(noise1D(x + 0.01, 7) - noise1D(x, 7))).toBeLessThan(0.05);
    }
  });
});

describe("polylines", () => {
  it("resamples at even spacing and keeps the ends", () => {
    const out = resample([[0, 0], [10, 0], [10, 5]], 2);
    expect(out[0]).toEqual([0, 0]);
    expect(out.at(-1)).toEqual([10, 5]);
    for (let i = 1; i < out.length - 1; i++) expect(Math.hypot(out[i]![0] - out[i - 1]![0], out[i]![1] - out[i - 1]![1])).toBeLessThanOrEqual(2 + 1e-9);
    expect(out).toHaveLength(9);
  });

  it("simplifies straight runs to their ends", () => {
    const line = resample([[0, 0], [100, 50]], 1);
    expect(simplify(line, 0.1)).toEqual([line[0], line.at(-1)]);
    const corner = simplify([[0, 0], [5, 0.01], [10, 0], [10, 10]], 0.1);
    expect(corner).toEqual([[0, 0], [10, 0], [10, 10]]);
  });

  it("slices by arc length", () => {
    const pts: Vec2[] = [[0, 0], [10, 0], [10, 10]];
    const part = slice(pts, arcLengths(pts), 5, 15);
    expect(part).toEqual([[5, 0], [10, 0], [10, 5]]);
  });

  it("wobbles within the amplitude", () => {
    const line = resample([[0, 0], [300, 0]], 2);
    const out = wobble(line, { amplitude: 3, wavelength: 50, seed: 1 });
    const ys = out.map((p) => p[1]);
    expect(Math.max(...ys.map(Math.abs))).toBeLessThanOrEqual(3);
    expect(Math.max(...ys) - Math.min(...ys)).toBeGreaterThan(1);
  });
});

describe("hand-drawn lines", () => {
  const curve = resample([[0, 100], [200, 20], [400, 100], [600, 20]], 5);

  it("stays on the exact path when neat", () => {
    const pieces = handCurve(curve, { looseness: 0, rng: createRng(1) });
    expect(pieces.length).toBeGreaterThan(1);
    for (const piece of pieces) {
      for (const p of piece) {
        const d = Math.min(...curve.slice(1).map((q, i) => distToSegment(p, curve[i]!, q)));
        expect(d).toBeLessThan(0.5);
      }
    }
  });

  it("wanders further and uses shorter strokes when loose", () => {
    const deviation = (looseness: number) => {
      let worst = 0;
      for (const piece of handCurve(curve, { looseness, rng: createRng(1) })) {
        for (const p of piece) worst = Math.max(worst, Math.min(...curve.slice(1).map((q, i) => distToSegment(p, curve[i]!, q))));
      }
      return worst;
    };
    expect(deviation(1)).toBeGreaterThan(1.5);
    expect(deviation(1)).toBeLessThan(8);
    const count = (looseness: number) => handCurve(curve, { looseness, rng: createRng(2) }).length;
    expect(count(1)).toBeGreaterThan(count(0));
  });

  it("covers the whole curve", () => {
    for (const looseness of [0, 0.5, 1]) {
      const pieces = handCurve(curve, { looseness, rng: createRng(3) });
      const drawn = pieces.reduce((sum, p) => sum + length(p), 0);
      expect(drawn).toBeGreaterThan(length(curve) * 0.95);
    }
  });

  it("keeps a lone point as a dot", () => {
    expect(handCurve([[3, 4]], { looseness: 1, rng: createRng(1) })).toEqual([[[3, 4]]]);
  });

  it("draws ruler lines straight, in overlapping strokes when long", () => {
    const pieces = rulerLine([0, 50], [1000, 50], { looseness: 0, rng: createRng(1) });
    expect(pieces.length).toBe(4);
    for (const piece of pieces) for (const p of piece) expect(p[1]).toBe(50);
    expect(pieces[0]![0]).toEqual([0, 50]);
    expect(pieces.at(-1)!.at(-1)).toEqual([1000, 50]);
    for (let i = 1; i < pieces.length; i++) expect(pieces[i]![0]![0]).toBeLessThan(pieces[i - 1]![1]![0]);
  });

  it("draws short lines exactly when neat and a little off when loose", () => {
    const neat = handLine([0, 0], [0, 6], { looseness: 0, rng: createRng(1) });
    [0, 0, 0, 6].forEach((v, i) => expect(neat[i >> 1]![i & 1]).toBeCloseTo(v, 9));
    const loose = handLine([0, 0], [0, 6], { looseness: 1, rng: createRng(1) });
    expect(loose).not.toEqual([[0, 0], [0, 6]]);
    expect(length(loose)).toBeGreaterThan(6 * 0.69);
    expect(length(loose)).toBeLessThan(6 * 1.31);
  });
});
