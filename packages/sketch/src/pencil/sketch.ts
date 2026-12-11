/**
 * Scene → pencil strokes: what a student would draw on paper for the scene.
 *
 * - grid: faint graphite lines along a ruler at the labelled ticks
 * - axes: graphite along a ruler, ticks and open arrowheads by hand
 * - functions: coloured pencils, free-hand (see hand.ts)
 * - numbers and axis names: graphite, by hand, in the single-stroke font
 *
 * The positions of axes, ticks and numbers come from the clean renderer's
 * `axisLayout`, so both looks agree. Strokes are in device pixels, ready for
 * the brush engine of `@bluegraph/pencil`. All randomness is seeded from the
 * scene's seed and the item's id: the same scene gives the same strokes.
 */
import { clipVertically, createViewTransform, functionGeometry, type ExpressionError, type Scene, type Vec2 } from "@bluegraph/core";
import type { SanitizedStroke } from "@bluegraph/pencil";
import { axisLayout } from "../clean/render.js";
import { textStrokes } from "../clean/glyphs.js";
import { handCurve, handLine, rulerLine, simplify, wobble } from "./hand.js";
import { createRng, hashString, mixSeed, type Rng } from "./random.js";

export interface PencilTheme {
  /** Paper colour. */
  paper: string;
  /** Colour of the printed squares of squared paper (with alpha). */
  squares: string;
  /** Side of a printed square in CSS pixels (5 mm at 96 dpi). */
  squareSize: number;
  /** Graphite for grid, axes, ticks and numbers. */
  graphite: string;
  /** Widths in CSS pixels and opacities. */
  axisWidth: number;
  tickWidth: number;
  gridWidth: number;
  gridOpacity: number;
  labelWidth: number;
  curveWidth: number;
  curveOpacity: number;
}

export const DEFAULT_PENCIL_THEME: PencilTheme = {
  paper: "#fbf9f3",
  squares: "rgba(96, 140, 196, 0.24)",
  squareSize: (5 / 25.4) * 96,
  graphite: "#38383c",
  axisWidth: 1.6,
  tickWidth: 1.3,
  gridWidth: 1.1,
  gridOpacity: 0.3,
  labelWidth: 1.25,
  curveWidth: 2.4,
  curveOpacity: 0.95,
};

export interface PencilOptions {
  /** Size of the drawing in CSS pixels. */
  width: number;
  height: number;
  /** Device pixels per CSS pixel; default 1. */
  pixelRatio?: number;
  theme?: Partial<PencilTheme>;
}

/** Printed squares of squared paper, in device pixels: lines at offset + k × step. */
export interface PaperSquares {
  step: number;
  offsetX: number;
  offsetY: number;
  color: string;
}

/** Everything the pencil renderer needs, in device pixels. */
export interface PencilDrawing {
  /** Canvas size in device pixels. */
  width: number;
  height: number;
  paper: string;
  squares: PaperSquares | null;
  strokes: SanitizedStroke[];
  /** Visible function items whose expression could not be compiled. */
  errors: { id: string; error: ExpressionError }[];
}

/** Height of numbers in CSS pixels (as in the clean renderer). */
const FONT = 10;
const TICK = 3;
const ARROW_LENGTH = 9;
const ARROW_HALF = 3.5;

interface Pen {
  color: string;
  width: number;
  opacity: number;
}

/** Plans the pencil drawing of `scene`. */
export function sketchScene(scene: Scene, options: PencilOptions): PencilDrawing {
  const { width, height } = options;
  const pr = options.pixelRatio ?? 1;
  const theme = { ...DEFAULT_PENCIL_THEME, ...options.theme };
  const looseness = 1 - scene.neatness;
  const t = createViewTransform(scene.view, width, height);
  const layout = axisLayout(t);
  const strokes: SanitizedStroke[] = [];
  const rngFor = (key: string): Rng => createRng(mixSeed(scene.seed, hashString(key)));

  const add = (points: readonly Vec2[], pen: Pen, rng: Rng): void => {
    const stroke = toStroke(points, pen, pr, rng.int());
    if (stroke) strokes.push(stroke);
  };

  // Grid: faint lines along a ruler at the labelled ticks.
  if (scene.grid) {
    const rng = rngFor("grid");
    const pen = { color: theme.graphite, width: theme.gridWidth, opacity: theme.gridOpacity };
    for (const v of layout.xTicks) {
      const x = t.toScreen(v, 0)[0];
      for (const p of rulerLine([x, height], [x, 0], { looseness, rng })) add(p, pen, rng);
    }
    for (const v of layout.yTicks) {
      const y = t.toScreen(0, v)[1];
      for (const p of rulerLine([0, y], [width, y], { looseness, rng })) add(p, pen, rng);
    }
  }

  // Axes: ruler lines, ticks and open arrowheads.
  if (scene.axes) {
    const rng = rngFor("axes");
    const axisPen = { color: theme.graphite, width: theme.axisWidth, opacity: 0.92 };
    const tickPen = { color: theme.graphite, width: theme.tickWidth, opacity: 0.9 };
    const { axisX: ax, axisY: ay } = layout;
    if (!layout.xPinned) {
      for (const p of rulerLine([0, ay], [width - 1, ay], { looseness, rng })) add(p, axisPen, rng);
      arrowhead([width - 1, ay], [-1, 0], looseness, rng, (p) => add(p, axisPen, rng));
      for (const v of layout.xTicks) {
        if (v === 0 && layout.originVisible) continue;
        const x = t.toScreen(v, 0)[0];
        if (x > width - ARROW_LENGTH - 2) continue;
        add(handLine([x, ay - TICK], [x, ay + TICK], { looseness, rng }), tickPen, rng);
      }
    }
    if (!layout.yPinned) {
      for (const p of rulerLine([ax, height], [ax, 1], { looseness, rng })) add(p, axisPen, rng);
      arrowhead([ax, 1], [0, 1], looseness, rng, (p) => add(p, axisPen, rng));
      for (const v of layout.yTicks) {
        if (v === 0 && layout.originVisible) continue;
        const y = t.toScreen(0, v)[1];
        if (y < ARROW_LENGTH + 2) continue;
        add(handLine([ax - TICK, y], [ax + TICK, y], { looseness, rng }), tickPen, rng);
      }
    }
  }

  // Functions: coloured pencils, free-hand.
  const errors: PencilDrawing["errors"] = [];
  for (const item of scene.items) {
    if (item.kind !== "function" || !item.visible) continue;
    const geometry = functionGeometry(item, scene.view, width, height);
    if (!geometry.ok) {
      errors.push({ id: item.id, error: geometry.error });
      continue;
    }
    const rng = rngFor(`item:${item.id}`);
    const pen = { color: item.color, width: theme.curveWidth, opacity: theme.curveOpacity };
    const screen = geometry.curve.segments.map((segment) => segment.map(([x, y]) => t.toScreen(x, y)));
    // Only what can be seen (plus a little, so strokes run out of the picture).
    for (const segment of clipVertically(screen, -12, height + 12)) {
      for (const piece of handCurve(segment, { looseness, rng })) add(piece, pen, rng);
    }
  }

  // Numbers and axis names: by hand, each label a little rotated and shifted when loose.
  if (scene.axes) {
    const rng = rngFor("labels");
    const pen = { color: theme.graphite, width: theme.labelWidth, opacity: 0.9 };
    for (const label of layout.labels) {
      const angle = ((looseness * 4 * Math.PI) / 180) * rng.signed();
      const dx = looseness * 0.8 * rng.signed();
      const dy = looseness * 0.8 * rng.signed();
      const cx = label.x;
      const cy = label.y + FONT / 2;
      const cos = Math.cos(angle);
      const sin = Math.sin(angle);
      for (const glyph of textStrokes(label.text, label.x, label.y, FONT)) {
        const turned = glyph.map(([x, y]): Vec2 => [cx + dx + (x - cx) * cos - (y - cy) * sin, cy + dy + (x - cx) * sin + (y - cy) * cos]);
        add(wobble(turned, { amplitude: 0.15 + 0.35 * looseness, wavelength: 7, seed: rng.int() }), pen, rng);
      }
    }
  }

  let squares: PaperSquares | null = null;
  if (scene.paper === "squared") {
    // The axes lie on printed lines, as a student would draw them.
    const step = theme.squareSize * pr;
    const mod = (v: number) => ((v % step) + step) % step;
    squares = { step, offsetX: mod(layout.axisX * pr), offsetY: mod(layout.axisY * pr), color: theme.squares };
  }

  return {
    width: Math.round(width * pr),
    height: Math.round(height * pr),
    paper: theme.paper,
    squares,
    strokes,
    errors,
  };
}

/** An open arrowhead: two short lines back from the tip, `dir` pointing from the tip into the axis. */
function arrowhead(tip: Vec2, dir: Vec2, looseness: number, rng: Rng, add: (points: Vec2[]) => void): void {
  const [x, y] = tip;
  const [ux, uy] = dir;
  for (const side of [-1, 1]) {
    const back: Vec2 = [x + ux * ARROW_LENGTH - uy * ARROW_HALF * side, y + uy * ARROW_LENGTH + ux * ARROW_HALF * side];
    // Drawn from the barb to the tip; only the barb end may wander.
    const [a] = handLine(back, tip, { looseness, rng, angle: 6, length: 0.15, shift: 0 });
    add([a!, [x, y]]);
  }
}

/** A pencil stroke along `points` (CSS pixels), scaled to device pixels. */
function toStroke(points: readonly Vec2[], pen: Pen, pr: number, seed: number): SanitizedStroke | null {
  if (points.length === 0) return null;
  const simple = simplify(points, 0.15);
  const [first, ...rest] = simple.map(([x, y]): Vec2 => [x * pr, y * pr]);
  const width = Math.max(1, pen.width * pr);
  return {
    shape: "round",
    color: pen.color.toLowerCase(),
    opacity: pen.opacity,
    width,
    widthEnd: width,
    aspect: 1,
    angle: 0,
    hardness: 0.8,
    start: first!,
    segments: rest.map((end) => ({ end })),
    medium: "pencil",
    load: 1,
    texture: 0.5,
    seed: seed & 0x7fffffff,
  };
}
