/**
 * A tiny single-stroke font for tick numbers and axis names: digits, minus,
 * decimal point, plus, "e", "x" and "y".
 *
 * Glyphs are polylines, so text looks the same on every machine (no system
 * fonts, which keeps reference images stable) and can later be drawn with the
 * pencil engine like any other stroke. Coordinates are in em: x to the right,
 * y down, 0 at the top of a digit and 1 at the baseline.
 */
import type { Vec2 } from "@bluegraph/core";

export interface Glyph {
  /** Horizontal advance in em, including spacing. */
  advance: number;
  strokes: Vec2[][];
}

/** Points on an ellipse; angles in degrees, 0 = right, 90 = down (screen orientation). */
function arc(cx: number, cy: number, rx: number, ry: number, from: number, to: number): Vec2[] {
  const n = Math.max(4, Math.ceil(Math.abs(to - from) / 15));
  const pts: Vec2[] = [];
  for (let i = 0; i <= n; i++) {
    const a = ((from + ((to - from) * i) / n) * Math.PI) / 180;
    pts.push([cx + rx * Math.cos(a), cy + ry * Math.sin(a)]);
  }
  return pts;
}

const W = 0.55;
const ADVANCE = 0.75;

const six: Vec2[][] = [arc(0.6, 0.7, 0.58, 0.68, 240, 180), arc(W / 2, 0.7, 0.26, 0.3, 0, 360)];
const rotate = (strokes: Vec2[][]): Vec2[][] => strokes.map((s) => s.map(([x, y]): Vec2 => [W - x, 1 - y]));

export const GLYPHS: Readonly<Record<string, Glyph>> = {
  "0": { advance: ADVANCE, strokes: [arc(W / 2, 0.5, W / 2, 0.5, 0, 360)] },
  "1": { advance: ADVANCE, strokes: [[[0.1, 0.22], [0.34, 0], [0.34, 1]]] },
  "2": { advance: ADVANCE, strokes: [[...arc(W / 2, 0.27, 0.26, 0.27, 200, 380), [0, 1], [W, 1]]] },
  "3": { advance: ADVANCE, strokes: [[...arc(0.26, 0.25, 0.25, 0.24, 200, 450), ...arc(0.26, 0.73, 0.28, 0.27, 270, 520)]] },
  "4": { advance: ADVANCE, strokes: [[[0.42, 1], [0.42, 0], [0, 0.7], [W, 0.7]]] },
  "5": { advance: ADVANCE, strokes: [[[0.5, 0], [0.08, 0], [0.05, 0.47], ...arc(0.27, 0.7, 0.28, 0.3, 235, 520)]] },
  "6": { advance: ADVANCE, strokes: six },
  "7": { advance: ADVANCE, strokes: [[[0, 0], [W, 0], [0.18, 1]]] },
  "8": { advance: ADVANCE, strokes: [arc(W / 2, 0.25, 0.22, 0.25, 0, 360), arc(W / 2, 0.74, 0.27, 0.26, 0, 360)] },
  "9": { advance: ADVANCE, strokes: rotate(six) },
  "-": { advance: 0.6, strokes: [[[0.05, 0.56], [0.42, 0.56]]] },
  "+": { advance: 0.7, strokes: [[[0.26, 0.34], [0.26, 0.86]], [[0, 0.6], [0.52, 0.6]]] },
  ".": { advance: 0.3, strokes: [[[0.08, 0.97], [0.08, 0.98]]] },
  e: { advance: 0.7, strokes: [[[0.03, 0.66], [0.5, 0.66], ...arc(0.27, 0.67, 0.24, 0.32, 0, -320)]] },
  x: { advance: 0.7, strokes: [[[0, 0.36], [0.5, 1]], [[0.5, 0.36], [0, 1]]] },
  y: { advance: 0.7, strokes: [[[0, 0.36], [0.27, 0.88]], [[0.53, 0.36], [0.12, 1.3]]] },
};

/** Width of `text` in em (the last glyph's spacing excluded). Unknown characters are skipped. */
export function textWidth(text: string): number {
  let w = 0;
  let lastSpacing = 0;
  for (const ch of text) {
    const g = GLYPHS[ch];
    if (!g) continue;
    w += g.advance;
    lastSpacing = g.advance - glyphInk(g);
  }
  return w - lastSpacing;
}

/** Right edge of a glyph's ink in em. */
function glyphInk(g: Glyph): number {
  let max = 0;
  for (const s of g.strokes) for (const [x] of s) max = Math.max(max, x);
  return max;
}

/**
 * The polylines of `text` with its top-left corner at (x, y) and digits
 * `size` pixels tall.
 */
export function textStrokes(text: string, x: number, y: number, size: number): Vec2[][] {
  const out: Vec2[][] = [];
  let pen = x;
  for (const ch of text) {
    const g = GLYPHS[ch];
    if (!g) continue;
    for (const s of g.strokes) out.push(s.map(([gx, gy]): Vec2 => [pen + gx * size, y + gy * size]));
    pen += g.advance * size;
  }
  return out;
}
