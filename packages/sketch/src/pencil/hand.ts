/**
 * Turns exact lines into the motions of a hand holding a pencil.
 *
 * - `handCurve`: a free-hand curve. It wobbles slowly around the exact path
 *   and is drawn in several strokes; each stroke lands a little off and
 *   corrects itself, and neighbouring strokes overlap or leave small gaps.
 * - `rulerLine`: a line drawn along a ruler. It stays straight; a long line is
 *   drawn in a few overlapping strokes (the pencil is lifted and set down
 *   again), which may sit a hair apart when the drawing is loose.
 * - `handLine`: a short free-hand line (tick, arrowhead) with a small error in
 *   angle, length and position.
 *
 * All lengths are in CSS pixels. How much of each effect shows is set by
 * `looseness` (0 = ruler-precise, 1 = loose sketch), which is 1 − neatness.
 */
import type { Vec2 } from "@bluegraph/core";
import { noise1D, type Rng } from "./random.js";

/** Distance between points after resampling (fine enough for a smooth stroke, coarse enough to be cheap). */
const STEP = 2;

/** Points along `points` every `spacing` pixels (the last point is kept). */
export function resample(points: readonly Vec2[], spacing: number): Vec2[] {
  if (points.length < 2) return points.map((p): Vec2 => [p[0], p[1]]);
  const out: Vec2[] = [[points[0]![0], points[0]![1]]];
  let carry = 0;
  for (let i = 1; i < points.length; i++) {
    const [ax, ay] = points[i - 1]!;
    const [bx, by] = points[i]!;
    const len = Math.hypot(bx - ax, by - ay);
    if (len === 0) continue;
    let d = spacing - carry;
    while (d <= len) {
      const t = d / len;
      out.push([ax + (bx - ax) * t, ay + (by - ay) * t]);
      d += spacing;
    }
    carry = len - (d - spacing);
  }
  const last = points[points.length - 1]!;
  const end = out[out.length - 1]!;
  if (Math.hypot(last[0] - end[0], last[1] - end[1]) > 1e-6) out.push([last[0], last[1]]);
  return out;
}

/** Cumulative arc length at each point. */
export function arcLengths(points: readonly Vec2[]): number[] {
  const s = [0];
  for (let i = 1; i < points.length; i++) {
    s.push(s[i - 1]! + Math.hypot(points[i]![0] - points[i - 1]![0], points[i]![1] - points[i - 1]![1]));
  }
  return s;
}

/** Unit normals (left of the direction of travel) at each point. */
function normals(points: readonly Vec2[]): Vec2[] {
  return points.map((_, i): Vec2 => {
    const a = points[Math.max(0, i - 1)]!;
    const b = points[Math.min(points.length - 1, i + 1)]!;
    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    const len = Math.hypot(dx, dy) || 1;
    return [-dy / len, dx / len];
  });
}

/** Ramer–Douglas–Peucker: drops points that lie within `tolerance` of the simplified line. */
export function simplify(points: readonly Vec2[], tolerance: number): Vec2[] {
  if (points.length <= 2) return points.slice();
  const keep = new Uint8Array(points.length);
  keep[0] = 1;
  keep[points.length - 1] = 1;
  const stack: [number, number][] = [[0, points.length - 1]];
  while (stack.length > 0) {
    const [first, last] = stack.pop()!;
    const [ax, ay] = points[first]!;
    const [bx, by] = points[last]!;
    const dx = bx - ax;
    const dy = by - ay;
    const len = Math.hypot(dx, dy);
    let worst = -1;
    let index = -1;
    for (let i = first + 1; i < last; i++) {
      const [px, py] = points[i]!;
      const d = len === 0 ? Math.hypot(px - ax, py - ay) : Math.abs(dy * (px - ax) - dx * (py - ay)) / len;
      if (d > worst) {
        worst = d;
        index = i;
      }
    }
    if (worst > tolerance) {
      keep[index] = 1;
      stack.push([first, index], [index, last]);
    }
  }
  return points.filter((_, i) => keep[i] === 1);
}

export interface WobbleOptions {
  /** Largest sideways displacement in pixels. */
  amplitude: number;
  /** Typical distance between two bulges in pixels. */
  wavelength: number;
  seed: number;
}

/** Displaces points sideways by smooth noise along the arc length (two octaves). */
export function wobble(points: readonly Vec2[], options: WobbleOptions): Vec2[] {
  if (options.amplitude === 0 || points.length < 2) return points.slice();
  const s = arcLengths(points);
  const n = normals(points);
  const { amplitude, wavelength, seed } = options;
  return points.map(([x, y], i): Vec2 => {
    const u = s[i]! / wavelength;
    const d = amplitude * (0.75 * noise1D(u, seed) + 0.25 * noise1D(u * 3.7, seed + 1));
    return [x + n[i]![0] * d, y + n[i]![1] * d];
  });
}

/** The part of a polyline between arc lengths `from` and `to` (clamped to the line). */
export function slice(points: readonly Vec2[], s: readonly number[], from: number, to: number): Vec2[] {
  const total = s[s.length - 1]!;
  const a = Math.max(0, from);
  const b = Math.min(total, to);
  if (!(b > a)) return [];
  const at = (d: number): Vec2 => {
    let i = 1;
    while (i < s.length - 1 && s[i]! < d) i++;
    const s0 = s[i - 1]!;
    const s1 = s[i]!;
    const t = s1 > s0 ? (d - s0) / (s1 - s0) : 0;
    const p = points[i - 1]!;
    const q = points[i]!;
    return [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t];
  };
  const out: Vec2[] = [at(a)];
  for (let i = 0; i < s.length; i++) if (s[i]! > a && s[i]! < b) out.push(points[i]!);
  out.push(at(b));
  return out;
}

export interface HandCurveOptions {
  /** 0 = ruler-precise, 1 = loose sketch. */
  looseness: number;
  rng: Rng;
}

/**
 * A polyline drawn free-hand: the pieces (one per pencil stroke) of a
 * wobbling copy of `points`. Pieces shorter than a pixel are dropped; a single
 * point stays a single point (a dot).
 */
export function handCurve(points: readonly Vec2[], { looseness: l, rng }: HandCurveOptions): Vec2[][] {
  if (points.length === 0) return [];
  if (points.length === 1) return [[[points[0]![0], points[0]![1]]]];
  const even = resample(points, STEP);
  const wobbled = wobble(even, { amplitude: 0.12 + 3.4 * l ** 1.3, wavelength: 70 + 50 * l, seed: rng.int() });
  // A tremor: faster, much smaller, only in loose drawings.
  const shaky = l > 0.3 ? wobble(wobbled, { amplitude: 0.5 * (l - 0.3), wavelength: 9, seed: rng.int() }) : wobbled;
  const s = arcLengths(shaky);
  const total = s[s.length - 1]!;
  if (total < 0.5) return [[shaky[0]!]];

  // Neat drawings use long strokes, loose ones shorter strokes.
  const typical = 260 - 160 * l;
  const pieces: Vec2[][] = [];
  let start = 0;
  while (start < total) {
    let end = start + typical * rng.range(0.7, 1.3);
    // Do not leave a stub at the end.
    if (total - end < typical * 0.35) end = total;
    // The next stroke starts over the tapered end of this one (the pencil
    // lightens over the last fifth of a stroke) or, when loose, a little after it.
    const overlap = (end - start) * rng.range(0.1, 0.16) * (1 - 0.6 * l) - l * rng.range(0, 6);
    const piece = land(slice(shaky, s, start, end), 2 * l * rng.signed());
    if (piece.length >= 2) pieces.push(piece);
    if (end >= total) break;
    start = Math.max(start + 1, end - overlap);
  }
  return pieces;
}

/** The pencil lands `offset` pixels to the side and joins the line over the first few pixels. */
function land(points: Vec2[], offset: number): Vec2[] {
  if (offset === 0 || points.length < 2) return points;
  const s = arcLengths(points);
  const n = normals(points);
  const reach = 18;
  return points.map(([x, y], i): Vec2 => {
    const t = Math.max(0, 1 - s[i]! / reach);
    const d = offset * t * t;
    return [x + n[i]![0] * d, y + n[i]![1] * d];
  });
}

export interface RulerLineOptions {
  looseness: number;
  rng: Rng;
  /** Longest single stroke (default 320 px). */
  maxStroke?: number;
}

/** A straight line along a ruler from `a` to `b`, as one or more overlapping strokes. */
export function rulerLine(a: Vec2, b: Vec2, { looseness: l, rng, maxStroke = 320 }: RulerLineOptions): Vec2[][] {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const len = Math.hypot(dx, dy);
  if (len === 0) return [[[a[0], a[1]]]];
  const ux = dx / len;
  const uy = dy / len;
  const count = Math.max(1, Math.ceil(len / maxStroke));
  const pieces: Vec2[][] = [];
  for (let k = 0; k < count; k++) {
    // Each stroke starts over the tapered end of the one before.
    const overlap = k === 0 ? 0 : (len / count) * rng.range(0.15, 0.2);
    const from = (len * k) / count - overlap;
    const to = (len * (k + 1)) / count;
    // The ruler slips a hair between strokes.
    const side = k === 0 ? 0 : 0.5 * l * rng.signed();
    pieces.push([
      [a[0] + ux * from - uy * side, a[1] + uy * from + ux * side],
      [a[0] + ux * to - uy * side, a[1] + uy * to + ux * side],
    ]);
  }
  return pieces;
}

export interface HandLineOptions {
  looseness: number;
  rng: Rng;
  /** Largest error of the angle in degrees at looseness 1 (default 8). */
  angle?: number;
  /** Largest relative error of the length at looseness 1 (default 0.3). */
  length?: number;
  /** Largest error of the position in pixels at looseness 1 (default 0.8). */
  shift?: number;
}

/** A short free-hand line from `a` to `b` with small errors in angle, length and position. */
export function handLine(a: Vec2, b: Vec2, options: HandLineOptions): Vec2[] {
  const { looseness: l, rng } = options;
  const cx = (a[0] + b[0]) / 2 + l * (options.shift ?? 0.8) * rng.signed();
  const cy = (a[1] + b[1]) / 2 + l * (options.shift ?? 0.8) * rng.signed();
  const half = (Math.hypot(b[0] - a[0], b[1] - a[1]) / 2) * (1 + l * (options.length ?? 0.3) * rng.signed());
  const angle = Math.atan2(b[1] - a[1], b[0] - a[0]) + ((l * (options.angle ?? 8) * Math.PI) / 180) * rng.signed();
  const ux = Math.cos(angle) * half;
  const uy = Math.sin(angle) * half;
  return [
    [cx - ux, cy - uy],
    [cx + ux, cy + uy],
  ];
}
