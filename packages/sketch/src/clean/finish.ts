/**
 * The styles of the clean look for surfaces and solids: the colours of the
 * "height" style, and the cutting of a face into bands of equal height so
 * that a tall face changes colour from bottom to top.
 */
import type { Projected } from "@bluegraph/core";

export type Rgb = [number, number, number];

/** From the lowest point to the highest: blue, teal, green, yellow, red. */
const RAMP: readonly Rgb[] = [
  [44, 79, 184],
  [31, 163, 181],
  [63, 174, 90],
  [230, 180, 34],
  [212, 67, 47],
];

/** Bands a solid's height is cut into. */
const BANDS = 16;

/** The colour at `t` (0 = lowest, 1 = highest). */
export function heightColor(t: number): Rgb {
  const at = Math.min(1, Math.max(0, t)) * (RAMP.length - 1);
  const i = Math.min(RAMP.length - 2, Math.floor(at));
  const [a, b] = [RAMP[i]!, RAMP[i + 1]!];
  const f = at - i;
  return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f];
}

/** A face on the screen with the height of each corner. */
export type HeightPoint = readonly [Projected, number];

/** The part of a polygon with heights from `lo` to `hi` (heights and screen points are linear along a side). */
function clipHeight(polygon: readonly HeightPoint[], lo: number, hi: number): HeightPoint[] {
  let out = [...polygon];
  for (const [limit, sign] of [[lo, 1], [hi, -1]] as const) {
    const input = out;
    out = [];
    for (let i = 0; i < input.length; i++) {
      const a = input[i]!;
      const b = input[(i + 1) % input.length]!;
      const da = (a[1] - limit) * sign;
      const db = (b[1] - limit) * sign;
      if (da >= 0) out.push(a);
      if ((da < 0 && db > 0) || (da > 0 && db < 0)) {
        const f = da / (da - db);
        const [p, q] = [a[0], b[0]];
        out.push([[p[0] + (q[0] - p[0]) * f, p[1] + (q[1] - p[1]) * f, p[2] + (q[2] - p[2]) * f], limit]);
      }
    }
  }
  return out;
}

/** A face cut into bands of the heights `min` … `max`, each with its place in that range (0 … 1). A level face is one piece. */
export function heightBands(polygon: readonly HeightPoint[], min: number, max: number): { points: Projected[]; t: number }[] {
  const size = max - min;
  const zs = polygon.map((p) => p[1]);
  const low = Math.min(...zs);
  const high = Math.max(...zs);
  if (size <= 0 || high - low < size * 1e-6) return [{ points: polygon.map((p) => p[0]), t: size > 0 ? (low - min) / size : 0.5 }];
  const out: { points: Projected[]; t: number }[] = [];
  for (let k = 0; k < BANDS; k++) {
    const lo = min + (size * k) / BANDS;
    const hi = min + (size * (k + 1)) / BANDS;
    if (hi <= low || lo >= high) continue;
    const piece = clipHeight(polygon, lo, hi);
    if (piece.length > 2) out.push({ points: piece.map((p) => p[0]), t: (k + 0.5) / BANDS });
  }
  return out;
}
