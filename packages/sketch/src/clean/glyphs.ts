/**
 * A small single-stroke font for tick numbers, axis names and labels: digits,
 * letters and a few signs.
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
  ...letters(),
};

/** A glyph whose ink is `width` em wide, with a little space after it. */
function glyph(width: number, strokes: Vec2[][]): Glyph {
  return { advance: width + 0.22, strokes };
}

/** Letters, punctuation and the space: a plain, slightly slanted-free print hand. */
function letters(): Record<string, Glyph> {
  const bowl = arc(0.27, 0.68, 0.24, 0.32, 0, 360);
  const arch = (x: number, w: number): Vec2[] => [[x, 0.55], ...arc(x + w / 2, 0.55, w / 2, 0.19, 180, 360), [x + w, 1]];
  const upperS = (cx: number, top: number, h: number): Vec2[] => [
    ...arc(cx, top + h * 0.26, 0.23 * (h > 0.8 ? 1.2 : 1), h * 0.24, -30, -270),
    ...arc(cx, top + h * 0.76, 0.26 * (h > 0.8 ? 1.2 : 1), h * 0.24, -90, 150),
  ];
  const lower: Record<string, Glyph> = {
    a: glyph(0.5, [bowl, [[0.5, 0.36], [0.5, 1]]]),
    b: glyph(0.5, [[[0.05, 0], [0.05, 1]], arc(0.28, 0.68, 0.23, 0.32, 0, 360)]),
    c: glyph(0.5, [arc(0.3, 0.68, 0.24, 0.32, -45, -315)]),
    d: glyph(0.5, [bowl, [[0.5, 0], [0.5, 1]]]),
    f: glyph(0.42, [[[0.42, 0.04], [0.32, 0], [0.2, 0.1], [0.2, 1]], [[0.02, 0.36], [0.4, 0.36]]]),
    g: glyph(0.5, [bowl, [[0.5, 0.36], [0.5, 1.1], [0.42, 1.27], [0.25, 1.32], [0.08, 1.22]]]),
    h: glyph(0.5, [[[0.05, 0], [0.05, 1]], arch(0.05, 0.42)]),
    i: glyph(0.2, [[[0.1, 0.36], [0.1, 1]], [[0.1, 0.08], [0.1, 0.1]]]),
    j: glyph(0.2, [[[0.15, 0.36], [0.15, 1.1], [0.08, 1.27], [-0.05, 1.28]], [[0.15, 0.08], [0.15, 0.1]]]),
    k: glyph(0.5, [[[0.05, 0], [0.05, 1]], [[0.45, 0.36], [0.05, 0.72]], [[0.2, 0.62], [0.5, 1]]]),
    l: glyph(0.2, [[[0.1, 0], [0.1, 1]]]),
    m: glyph(0.68, [[[0.05, 0.36], [0.05, 1]], arch(0.05, 0.3), arch(0.35, 0.3)]),
    n: glyph(0.5, [[[0.05, 0.36], [0.05, 1]], arch(0.05, 0.4)]),
    o: glyph(0.52, [arc(0.27, 0.68, 0.25, 0.32, 0, 360)]),
    p: glyph(0.5, [[[0.05, 0.36], [0.05, 1.3]], arc(0.28, 0.68, 0.23, 0.32, 0, 360)]),
    q: glyph(0.5, [bowl, [[0.5, 0.36], [0.5, 1.3]]]),
    r: glyph(0.4, [[[0.05, 0.36], [0.05, 1]], [[0.05, 0.62], ...arc(0.27, 0.62, 0.22, 0.26, 180, 290)]]),
    s: glyph(0.42, [[...arc(0.22, 0.52, 0.2, 0.16, -30, -270), ...arc(0.22, 0.84, 0.22, 0.16, -90, 150)]]),
    t: glyph(0.42, [[[0.2, 0.08], [0.2, 0.9], [0.3, 1]], [[0.02, 0.36], [0.4, 0.36]]]),
    u: glyph(0.5, [[[0.05, 0.36], [0.05, 0.72], ...arc(0.25, 0.72, 0.2, 0.28, 180, 0)], [[0.45, 0.36], [0.45, 1]]]),
    v: glyph(0.5, [[[0, 0.36], [0.25, 1], [0.5, 0.36]]]),
    w: glyph(0.7, [[[0, 0.36], [0.15, 1], [0.35, 0.5], [0.55, 1], [0.7, 0.36]]]),
    z: glyph(0.5, [[[0.02, 0.36], [0.48, 0.36], [0.02, 1], [0.5, 1]]]),
  };
  const upper: Record<string, Glyph> = {
    A: glyph(0.7, [[[0, 1], [0.35, 0], [0.7, 1]], [[0.12, 0.65], [0.58, 0.65]]]),
    B: glyph(0.6, [[[0.05, 1], [0.05, 0], [0.35, 0], ...arc(0.35, 0.25, 0.2, 0.25, -90, 90), [0.05, 0.5]], [[0.35, 0.5], ...arc(0.37, 0.75, 0.23, 0.25, -90, 90), [0.05, 1]]]),
    C: glyph(0.65, [arc(0.36, 0.5, 0.3, 0.5, -40, -320)]),
    D: glyph(0.65, [[[0.05, 1], [0.05, 0], [0.25, 0], ...arc(0.25, 0.5, 0.35, 0.5, -90, 90), [0.05, 1]]]),
    E: glyph(0.55, [[[0.55, 0], [0.05, 0], [0.05, 1], [0.55, 1]], [[0.05, 0.5], [0.45, 0.5]]]),
    F: glyph(0.55, [[[0.55, 0], [0.05, 0], [0.05, 1]], [[0.05, 0.5], [0.45, 0.5]]]),
    G: glyph(0.7, [[...arc(0.36, 0.5, 0.32, 0.5, -40, -340), [0.7, 0.55], [0.4, 0.55]]]),
    H: glyph(0.6, [[[0.05, 0], [0.05, 1]], [[0.6, 0], [0.6, 1]], [[0.05, 0.5], [0.6, 0.5]]]),
    I: glyph(0.3, [[[0.15, 0], [0.15, 1]], [[0.02, 0], [0.28, 0]], [[0.02, 1], [0.28, 1]]]),
    J: glyph(0.45, [[[0.42, 0], [0.42, 0.7], ...arc(0.22, 0.7, 0.2, 0.3, 0, 150)]]),
    K: glyph(0.6, [[[0.05, 0], [0.05, 1]], [[0.6, 0], [0.05, 0.62]], [[0.22, 0.45], [0.6, 1]]]),
    L: glyph(0.5, [[[0.05, 0], [0.05, 1], [0.5, 1]]]),
    M: glyph(0.75, [[[0.05, 1], [0.05, 0], [0.38, 0.7], [0.7, 0], [0.7, 1]]]),
    N: glyph(0.65, [[[0.05, 1], [0.05, 0], [0.6, 1], [0.6, 0]]]),
    O: glyph(0.72, [arc(0.36, 0.5, 0.36, 0.5, 0, 360)]),
    P: glyph(0.58, [[[0.05, 1], [0.05, 0], [0.3, 0], ...arc(0.3, 0.27, 0.25, 0.27, -90, 90), [0.05, 0.54]]]),
    Q: glyph(0.72, [arc(0.36, 0.5, 0.36, 0.5, 0, 360), [[0.42, 0.72], [0.72, 1.05]]]),
    R: glyph(0.6, [[[0.05, 1], [0.05, 0], [0.3, 0], ...arc(0.3, 0.27, 0.25, 0.27, -90, 90), [0.05, 0.54]], [[0.28, 0.54], [0.6, 1]]]),
    S: glyph(0.55, [upperS(0.28, 0, 1)]),
    T: glyph(0.65, [[[0, 0], [0.65, 0]], [[0.33, 0], [0.33, 1]]]),
    U: glyph(0.62, [[[0.05, 0], [0.05, 0.7], ...arc(0.31, 0.7, 0.26, 0.3, 180, 0), [0.57, 0]]]),
    V: glyph(0.65, [[[0, 0], [0.33, 1], [0.65, 0]]]),
    W: glyph(0.9, [[[0, 0], [0.2, 1], [0.45, 0.3], [0.7, 1], [0.9, 0]]]),
    X: glyph(0.65, [[[0, 0], [0.65, 1]], [[0.65, 0], [0, 1]]]),
    Y: glyph(0.65, [[[0, 0], [0.33, 0.5], [0.65, 0]], [[0.33, 0.5], [0.33, 1]]]),
    Z: glyph(0.6, [[[0, 0], [0.6, 0], [0, 1], [0.6, 1]]]),
  };
  const signs: Record<string, Glyph> = {
    " ": { advance: 0.4, strokes: [] },
    "(": glyph(0.25, [arc(0.45, 0.5, 0.3, 0.7, 125, 235)]),
    ")": glyph(0.25, [arc(-0.05, 0.5, 0.3, 0.7, -55, 55)]),
    "=": glyph(0.5, [[[0.02, 0.45], [0.5, 0.45]], [[0.02, 0.75], [0.5, 0.75]]]),
    ",": glyph(0.1, [[[0.1, 0.95], [0.04, 1.18]]]),
    ":": glyph(0.1, [[[0.05, 0.45], [0.05, 0.47]], [[0.05, 0.96], [0.05, 0.98]]]),
    "'": glyph(0.1, [[[0.06, 0], [0.03, 0.22]]]),
    "/": glyph(0.4, [[[0, 1.02], [0.38, -0.02]]]),
    "^": glyph(0.4, [[[0, 0.2], [0.2, 0], [0.4, 0.2]]]),
    "<": glyph(0.45, [[[0.45, 0.3], [0.02, 0.62], [0.45, 0.94]]]),
    ">": glyph(0.45, [[[0, 0.3], [0.43, 0.62], [0, 0.94]]]),
    "*": glyph(0.4, [[[0.2, 0.3], [0.2, 0.75]], [[0.02, 0.4], [0.38, 0.65]], [[0.38, 0.4], [0.02, 0.65]]]),
    "π": glyph(0.6, [[[0, 0.4], [0.6, 0.4]], [[0.17, 0.4], [0.12, 1]], [[0.45, 0.4], [0.45, 0.9], [0.55, 1]]]),
  };
  return { ...lower, ...upper, ...signs };
}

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
