/**
 * Tick layout for 2D axes: "nice" steps (1, 2, 5 × 10^k), tick values and
 * their labels. Shared by the clean renderer and (later) the pencil look.
 */

export interface TickStep {
  /** Distance between labelled ticks, in world units. */
  step: number;
  /** Number of minor grid cells per step (5 for 1 and 5 × 10^k, 4 for 2 × 10^k). */
  minorDivisions: number;
  /** Power of ten of the step: step = mantissa × 10^exponent. */
  exponent: number;
}

const MANTISSAS = [1, 2, 5] as const;

/**
 * The smallest nice step at least `minWorld` world units long. `minWorld` must
 * be positive and finite.
 */
export function niceStep(minWorld: number): TickStep {
  if (!(minWorld > 0) || !Number.isFinite(minWorld)) throw new RangeError("minWorld must be positive and finite.");
  let exponent = Math.floor(Math.log10(minWorld));
  for (;;) {
    for (const m of MANTISSAS) {
      const step = m * 10 ** exponent;
      // A tiny tolerance so that 0.2 counts as at least 0.2 despite rounding.
      if (step >= minWorld * (1 - 1e-9)) return { step: roundStep(m, exponent), minorDivisions: m === 2 ? 4 : 5, exponent };
    }
    exponent++;
  }
}

/** m × 10^e without the rounding noise of floating point (0.30000000000000004). */
function roundStep(m: number, e: number): number {
  return e < 0 ? m / 10 ** -e : m * 10 ** e;
}

/** Multiples of `step` in [min, max], increasing. */
export function tickValues(min: number, max: number, step: number): number[] {
  const first = Math.ceil(min / step - 1e-9);
  const last = Math.floor(max / step + 1e-9);
  const out: number[] = [];
  // Guard against a degenerate step producing millions of ticks.
  if (last - first > 10_000) return out;
  for (let i = first; i <= last; i++) out.push(i === 0 ? 0 : i * step);
  return out;
}

/**
 * The label of a tick value for a given step: as many decimals as the step
 * needs ("0.25" for step 0.05 shows as "0.25", step 2 as "4"); exponential
 * notation for very large or very small numbers. Uses "-" for minus.
 */
export function formatTick(value: number, tick: TickStep): string {
  if (value === 0) return "0";
  const abs = Math.abs(value);
  if (tick.exponent >= 6 || tick.exponent <= -5 || abs >= 1e15) {
    // Mantissa with the step's significant digits: 2.5e-7, 1e+6.
    const digits = Math.max(0, Math.floor(Math.log10(abs)) - tick.exponent);
    return value.toExponential(Math.min(digits, 15)).replace(/\.?0+e/, "e");
  }
  return value.toFixed(Math.max(0, -tick.exponent));
}
