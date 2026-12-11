/**
 * Scene → pencil strokes: what a student would draw on paper for the scene.
 *
 * - grid: faint graphite lines along a ruler at the labelled ticks
 * - axes: graphite along a ruler, ticks and open arrowheads by hand
 * - shaded regions: coloured pencil hatching or cross-hatching clipped to
 *   the region, or a smudged tone (wide soft strokes masked to the region);
 *   boundaries of inequalities free-hand, dashed when strict
 * - functions: coloured pencils, free-hand (see hand.ts)
 * - numbers and axis names: graphite, by hand, in the single-stroke font
 *
 * The positions of axes, ticks and numbers come from the clean renderer's
 * `axisLayout`, so both looks agree. Strokes are in device pixels, ready for
 * the brush engine of `@bluegraph/pencil`. All randomness is seeded from the
 * scene's seed and the item's id: the same scene gives the same strokes.
 */
import { clipVertically, createViewTransform, itemCurve, sceneParams, type RegionItem, type Scene, type Vec2, type ViewTransform } from "@bluegraph/core";
import type { SanitizedStroke } from "@bluegraph/pencil";
import { POINT_RADIUS, clipSegment, screenAnnotations } from "../annotations.js";
import { axisLayout, isCurve, type ItemError } from "../clean/render.js";
import { DASH, DASH_GAP, dashPolyline, hatchLayers, hatchSegments, screenRegion, type HatchLayer } from "../shading.js";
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
  /** Hatch lines: width in CSS pixels, opacity at tone 0 and tone 1. */
  hatchWidth: number;
  hatchOpacity: [number, number];
  /** Smudged tone: width of the soft strokes in CSS pixels, opacity of each at tone 0 and tone 1. */
  smudgeWidth: number;
  smudgeOpacity: [number, number];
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
  hatchWidth: 1.25,
  hatchOpacity: [0.5, 0.8],
  smudgeWidth: 12,
  smudgeOpacity: [0.045, 0.11],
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

/** Strokes `start` (inclusive) to `end` (exclusive) are painted on their own layer and cut to `polygons` (device pixels, even-odd). */
export interface StrokeClip {
  start: number;
  end: number;
  polygons: Vec2[][];
}

/** Everything the pencil renderer needs, in device pixels. */
export interface PencilDrawing {
  /** Canvas size in device pixels. */
  width: number;
  height: number;
  paper: string;
  squares: PaperSquares | null;
  strokes: SanitizedStroke[];
  /** Ranges of `strokes` cut to a region (smudged tone), in increasing order. */
  clips: StrokeClip[];
  /** Visible items whose expressions could not be compiled. */
  errors: ItemError[];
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
  /** Edge of the pencil mark: 1 = crisp, 0 = very soft (default 0.8). */
  hardness?: number;
  /** Paper grain in the mark (default 0.5). */
  texture?: number;
}

/**
 * Plans the pencil drawing of `scene`. 3D scenes have no pencil look yet
 * (step 13): they get blank paper, and the app and the MCP server show them
 * clean.
 */
export function sketchScene(scene: Scene, options: PencilOptions): PencilDrawing {
  const { width, height } = options;
  const pr = options.pixelRatio ?? 1;
  const theme = { ...DEFAULT_PENCIL_THEME, ...options.theme };
  if (scene.dimension === "3d") {
    return { width: Math.round(width * pr), height: Math.round(height * pr), paper: theme.paper, squares: null, strokes: [], clips: [], errors: [] };
  }
  const looseness = 1 - scene.neatness;
  const t = createViewTransform(scene.view, width, height);
  const layout = axisLayout(t);
  const params = sceneParams(scene);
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

  // Shaded regions, under the axes and the graphs as in the clean look.
  const errors: PencilDrawing["errors"] = [];
  const clips: StrokeClip[] = [];
  for (const item of scene.items) {
    if (item.kind !== "region" || !item.visible) continue;
    const result = screenRegion(item, t, params);
    if (!result.ok) {
      errors.push({ id: item.id, error: result.error, field: result.field });
      continue;
    }
    const rng = rngFor(`item:${item.id}`);
    const { polygons, boundaries } = result.region;
    if (item.style === "smudge") {
      const start = strokes.length;
      smudge(polygons, item, t, theme, looseness, rng, (p, pen) => add(p, pen, rng));
      if (strokes.length > start) {
        clips.push({ start, end: strokes.length, polygons: polygons.map((p) => p.map(([x, y]): Vec2 => [x * pr, y * pr])) });
      }
    } else {
      for (const layer of hatchLayers(item.style, item.tone, item.angle)) {
        hatch(polygons, layer, item, t, theme, looseness, rng, (p, pen) => add(p, pen, rng));
      }
    }
    // Boundaries of inequalities: free-hand, dashed where the boundary is not part of the region.
    const pen = { color: item.color, width: theme.curveWidth * 0.85, opacity: theme.curveOpacity };
    for (const boundary of boundaries) {
      for (const segment of clipVertically(boundary.segments, -12, height + 12)) {
        for (const piece of handCurve(segment, { looseness, rng })) {
          for (const p of boundary.dashed ? dashPolyline(piece, DASH, DASH_GAP) : [piece]) add(p, pen, rng);
        }
      }
    }
  }

  // Functions: coloured pencils, free-hand.
  for (const item of scene.items) {
    if (!isCurve(item) || !item.visible) continue;
    const geometry = itemCurve(item, scene.view, width, height, params);
    if (!geometry.ok) {
      errors.push({ id: item.id, error: geometry.error, ...(geometry.field ? { field: geometry.field } : {}) });
      continue;
    }
    const rng = rngFor(`item:${item.id}`);
    const pen = { color: item.color, width: theme.curveWidth, opacity: theme.curveOpacity };
    const screen = geometry.segments.map((segment) => segment.map(([x, y]) => t.toScreen(x, y)));
    // Only what can be seen (plus a little, so strokes run out of the picture).
    for (const segment of clipVertically(screen, -12, height + 12)) {
      for (const piece of handCurve(segment, { looseness, rng })) add(piece, pen, rng);
    }
  }

  // Tangents (along a ruler), points (a small scribbled dot) and handwriting, over the graphs.
  const notes = screenAnnotations(scene, t, params);
  errors.push(...notes.errors);
  for (const { item, line } of notes.tangents) {
    const rng = rngFor(`item:${item.id}`);
    const visible = clipSegment(line[0], line[1], width, height, 12);
    if (!visible) continue;
    const pen = { color: item.color, width: theme.curveWidth * 0.85, opacity: theme.curveOpacity };
    for (const p of rulerLine(visible[0], visible[1], { looseness, rng })) add(p, pen, rng);
  }
  for (const { item, at } of [...notes.tangents, ...notes.points]) {
    const rng = rngFor(`dot:${item.id}`);
    add(scribbledDot(at, POINT_RADIUS + 0.6, looseness, rng), { color: item.color, width: theme.curveWidth * 0.9, opacity: 1 }, rng);
  }
  for (const { item, label } of notes.points) {
    if (label) handwrite(label, { color: item.color, width: theme.labelWidth + 0.15, opacity: 0.95 }, looseness, rngFor(`text:${item.id}`), add);
  }
  for (const { item, text } of notes.labels) {
    handwrite(text, { color: item.color, width: theme.labelWidth + 0.15, opacity: 0.95 }, looseness, rngFor(`text:${item.id}`), add);
  }

  // Numbers and axis names: by hand, each label a little rotated and shifted when loose.
  if (scene.axes) {
    const rng = rngFor("labels");
    const pen = { color: theme.graphite, width: theme.labelWidth, opacity: 0.9 };
    for (const label of layout.labels) handwrite({ ...label, size: FONT }, pen, looseness, rng, (p) => add(p, pen, rng));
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
    clips,
    errors: errors.sort((a, b) => scene.items.findIndex((i) => i.id === a.id) - scene.items.findIndex((i) => i.id === b.id)),
  };
}

/**
 * Text by hand: the whole text a little rotated and shifted, each glyph
 * stroke with its own wobble; more of both when loose. `add` takes the
 * strokes (with the pen when it gets a third argument).
 */
function handwrite(
  p: { text: string; x: number; y: number; size: number },
  pen: Pen,
  looseness: number,
  rng: Rng,
  add: (points: Vec2[], pen: Pen, rng: Rng) => void,
): void {
  const angle = ((looseness * 4 * Math.PI) / 180) * rng.signed();
  const dx = looseness * 0.8 * rng.signed();
  const dy = looseness * 0.8 * rng.signed();
  const cx = p.x;
  const cy = p.y + p.size / 2;
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  for (const glyph of textStrokes(p.text, p.x, p.y, p.size)) {
    const turned = glyph.map(([x, y]): Vec2 => [cx + dx + (x - cx) * cos - (y - cy) * sin, cy + dy + (x - cx) * sin + (y - cy) * cos]);
    add(wobble(turned, { amplitude: 0.15 + 0.35 * looseness, wavelength: 7, seed: rng.int() }), pen, rng);
  }
}

/** A filled dot as a pencil would make it: a small spiral from the edge to the middle. */
function scribbledDot(at: Vec2, radius: number, looseness: number, rng: Rng): Vec2[] {
  const turns = 2.25;
  const steps = 18;
  const start = rng.range(0, Math.PI * 2);
  const out: Vec2[] = [];
  for (let i = 0; i <= steps; i++) {
    const f = i / steps;
    const a = start + f * turns * Math.PI * 2;
    const r = radius * (1 - 0.85 * f) * (1 + 0.12 * looseness * rng.signed());
    out.push([at[0] + r * Math.cos(a), at[1] + r * Math.sin(a)]);
  }
  return out;
}

/**
 * One layer of hatching by hand: lines a little uneven in spacing and angle,
 * clipped to the region, each ending a little short of the edge (never
 * beyond it). Long lines are drawn in several strokes.
 */
function hatch(
  polygons: Vec2[][],
  layer: HatchLayer,
  item: RegionItem,
  t: ViewTransform,
  theme: PencilTheme,
  looseness: number,
  rng: Rng,
  add: (points: Vec2[], pen: Pen) => void,
): void {
  const l = looseness;
  const jitter = () => ({ offset: layer.spacing * (0.05 + 0.15 * l) * rng.signed(), angle: (0.4 + 2.6 * l) * rng.signed() });
  const [o0, o1] = theme.hatchOpacity;
  const opacity = o0 + (o1 - o0) * item.tone;
  const longest = 160 - 70 * l;
  for (const [a, b] of hatchSegments(polygons, layer, { anchor: t.toScreen(0, 0), jitter })) {
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const inA = rng.range(0.3, 0.8 + 2.2 * l);
    const inB = rng.range(0.3, 0.8 + 2.2 * l);
    if (len - inA - inB < 1.5) continue;
    const ux = (b[0] - a[0]) / len;
    const uy = (b[1] - a[1]) / len;
    const from = inA;
    const to = len - inB;
    const count = Math.ceil((to - from) / longest);
    for (let k = 0; k < count; k++) {
      // Neighbouring strokes of one long line meet over their tapered ends.
      const s0 = from + ((to - from) * k) / count - (k > 0 ? 3 : 0);
      const s1 = from + ((to - from) * (k + 1)) / count;
      const pen = { color: item.color, width: theme.hatchWidth, opacity: opacity * rng.range(0.85, 1.1) };
      add(
        [
          [a[0] + ux * s0, a[1] + uy * s0],
          [a[0] + ux * s1, a[1] + uy * s1],
        ],
        pen,
      );
    }
  }
}

/**
 * Smudged tone: wide, soft strokes in two directions over the region. They
 * run past its edge; the renderer cuts them to the region (see StrokeClip).
 */
function smudge(
  polygons: Vec2[][],
  item: RegionItem,
  t: ViewTransform,
  theme: PencilTheme,
  looseness: number,
  rng: Rng,
  add: (points: Vec2[], pen: Pen) => void,
): void {
  const w = theme.smudgeWidth;
  const [o0, o1] = theme.smudgeOpacity;
  const opacity = o0 + (o1 - o0) * item.tone;
  for (const angle of [item.angle, item.angle - 65]) {
    const layer = { angle, spacing: w * 0.25 };
    const jitter = () => ({ offset: layer.spacing * 0.2 * rng.signed(), angle: (0.8 + 2 * looseness) * rng.signed() });
    for (const [a, b] of hatchSegments(polygons, layer, { anchor: t.toScreen(0, 0), jitter })) {
      const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (len === 0) continue;
      const ux = (b[0] - a[0]) / len;
      const uy = (b[1] - a[1]) / len;
      const reach = w / 2;
      add(
        [
          [a[0] - ux * reach, a[1] - uy * reach],
          [b[0] + ux * reach, b[1] + uy * reach],
        ],
        { color: item.color, width: w, opacity: opacity * rng.range(0.8, 1.15), hardness: 0.05, texture: 0.15 },
      );
    }
  }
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
    hardness: pen.hardness ?? 0.8,
    start: first!,
    segments: rest.map((end) => ({ end })),
    medium: "pencil",
    load: 1,
    texture: pen.texture ?? 0.5,
    seed: seed & 0x7fffffff,
  };
}
