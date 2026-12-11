/**
 * Seeded randomness for the pencil look. Everything that makes a drawing look
 * hand-made (wobble, uneven ticks, stroke breaks) comes from here, seeded from
 * the scene's seed and the item's id, so the same scene always gives the same
 * picture.
 */

/** A 32-bit hash of a string (FNV-1a). */
export function hashString(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/** Mixes integers into one 32-bit seed. */
export function mixSeed(...parts: number[]): number {
  let h = 0x9e3779b9;
  for (const p of parts) {
    h ^= p | 0;
    h = Math.imul(h ^ (h >>> 16), 0x85ebca6b);
    h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
    h ^= h >>> 16;
  }
  return h >>> 0;
}

/** A seeded random source. */
export interface Rng {
  /** Uniform in [0, 1). */
  next(): number;
  /** Uniform in [min, max). */
  range(min: number, max: number): number;
  /** Uniform in [-1, 1). */
  signed(): number;
  /** A fresh 32-bit integer, for seeding something else. */
  int(): number;
}

/** mulberry32: small, fast and good enough for jitter. */
export function createRng(seed: number): Rng {
  let a = seed >>> 0;
  const next = (): number => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return {
    next,
    range: (min, max) => min + (max - min) * next(),
    signed: () => 2 * next() - 1,
    int: () => Math.floor(next() * 4294967296) >>> 0,
  };
}

/**
 * Smooth 1D noise in [-1, 1]: random values at whole numbers, joined by a
 * smoothstep curve. `seed` picks the pattern.
 */
export function noise1D(x: number, seed: number): number {
  const i = Math.floor(x);
  const f = x - i;
  const a = lattice(i, seed);
  const b = lattice(i + 1, seed);
  const s = f * f * (3 - 2 * f);
  return a + (b - a) * s;
}

function lattice(i: number, seed: number): number {
  return (mixSeed(seed, i) / 4294967296) * 2 - 1;
}
