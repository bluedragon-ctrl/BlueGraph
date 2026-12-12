/**
 * The clean renderer: a fast vector drawing of a 2D scene (3D scenes: see render3d.ts) (grid, axes, ticks,
 * tick numbers, shaded regions and function graphs). It is shown while the user drags or
 * zooms, so it must stay cheap enough for every pointer move; the pencil look
 * (step 6) replaces it once interaction stops.
 *
 * It only reads the scene and draws through the structural canvas types of
 * `@bluegraph/pencil`, so it runs in the browser, in a worker and in Node.
 */
import {
  createViewTransform,
  itemCurve,
  sceneParams,
  type AnnotationField,
  type CurveField,
  type CurveItem,
  type ExpressionError,
  type FunctionItem,
  type Item,
  type Params,
  type RegionField,
  type RegionItem,
  type Scene,
  type Vec2,
  type ViewTransform,
} from "@bluegraph/core";
import type { VectorContext2DLike } from "@bluegraph/pencil";
import { POINT_RADIUS, screenAnnotations, type TextPlacement } from "../annotations.js";
import { DASH, DASH_GAP, dashPolyline, hatchLayers, hatchSegments, screenRegion } from "../shading.js";
import { drawScene3D } from "./render3d.js";
import { textStrokes, textWidth } from "./glyphs.js";
import { formatTick, niceStep, tickValues, type TickStep } from "./ticks.js";

export interface CleanTheme {
  background: string;
  gridMinor: string;
  gridMajor: string;
  axis: string;
  text: string;
  /** Width of function graphs in CSS pixels. */
  curveWidth: number;
  /** Width of hatch lines in CSS pixels. */
  hatchWidth: number;
}

export const DEFAULT_CLEAN_THEME: CleanTheme = {
  background: "#fffefb",
  gridMinor: "#edf0f5",
  gridMajor: "#d3dbe7",
  axis: "#2b2b2b",
  text: "#2b2b2b",
  curveWidth: 2.5,
  hatchWidth: 1,
};

export interface CleanRenderOptions {
  /** Size of the drawing in CSS pixels. */
  width: number;
  height: number;
  /** Device pixels per CSS pixel (the canvas is `width × pixelRatio` wide); default 1. */
  pixelRatio?: number;
  theme?: Partial<CleanTheme>;
}

/** A visible item whose expression could not be read; `field` says which text of a region. */
export interface ItemError {
  id: string;
  error: ExpressionError;
  field?: RegionField | AnnotationField | CurveField;
}

export interface CleanRenderResult {
  /** Visible items whose expressions could not be compiled. */
  errors: ItemError[];
}

/** Height of tick numbers in CSS pixels. */
const FONT = 10;
/** Gap between an axis and its numbers. */
const LABEL_GAP = 6;
/** Half length of a tick mark. */
const TICK = 3;
/** Smallest distance between labelled ticks. */
const MIN_X_SPACING = 40;
const MIN_Y_SPACING = 32;
/** Free space kept between neighbouring x labels. */
const X_LABEL_PADDING = 14;
/** Smallest distance between minor grid lines. */
const MIN_MINOR_SPACING = 6;
/** Arrowhead length and half width. */
const ARROW_LENGTH = 9;
const ARROW_HALF = 3.5;
/** Labels closer than this to the arrow end of an axis are dropped. */
const ARROW_CLEARANCE = 18;

/** Draws `scene` onto `ctx`, filling a `width × height` area at the origin. */
export function renderClean(ctx: VectorContext2DLike, scene: Scene, options: CleanRenderOptions): CleanRenderResult {
  const { width, height } = options;
  const pr = options.pixelRatio ?? 1;
  const theme = { ...DEFAULT_CLEAN_THEME, ...options.theme };
  if (scene.dimension === "3d") return drawScene3D(ctx, scene, { width, height, pixelRatio: pr }, theme);
  const t = createViewTransform(scene.view, width, height);
  const px = new PixelGrid(pr);
  const params = sceneParams(scene);

  ctx.save();
  ctx.setTransform(pr, 0, 0, pr, 0, 0);
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = "source-over";
  ctx.fillStyle = theme.background;
  ctx.fillRect(0, 0, width, height);
  ctx.lineCap = "round";
  ctx.lineJoin = "round";

  const layout = axisLayout(t);
  if (scene.grid) drawGrid(ctx, t, layout, theme, px);

  const errors: CleanRenderResult["errors"] = [];
  // Shading lies under the axes and the graphs.
  for (const item of scene.items) {
    if (item.kind !== "region" || !item.visible) continue;
    const error = drawRegion(ctx, item, t, theme, params, scene.items);
    if (error) errors.push(error);
  }

  if (scene.axes) drawAxes(ctx, t, layout, theme, px);

  for (const item of scene.items) {
    if (!isCurve(item) || !item.visible) continue;
    const geometry = itemCurve(item, scene.view, width, height, params);
    if (!geometry.ok) {
      errors.push({ id: item.id, error: geometry.error, ...(geometry.field ? { field: geometry.field } : {}) });
      continue;
    }
    ctx.strokeStyle = item.color;
    ctx.lineWidth = theme.curveWidth;
    ctx.beginPath();
    // The sampler only returns polylines of two or more points.
    for (const segment of geometry.segments) {
      segment.forEach(([x, y], i) => {
        const [sx, sy] = t.toScreen(x, y);
        if (i === 0) ctx.moveTo(sx, sy);
        else ctx.lineTo(sx, sy);
      });
    }
    ctx.stroke();
  }

  // Tangents, points and handwriting lie over the graphs.
  const notes = screenAnnotations(scene, t, params);
  errors.push(...notes.errors);
  drawAnnotations(ctx, notes, theme);

  if (scene.axes) drawLabels(ctx, layout, theme);
  ctx.restore();
  // Report errors in scene order.
  const order = new Map(scene.items.map((item, i) => [item.id, i]));
  errors.sort((a, b) => order.get(a.id)! - order.get(b.id)!);
  return { errors };
}

/** Items drawn as one coloured line: y = f(x) and the other curve kinds. */
export function isCurve(item: Item): item is FunctionItem | CurveItem {
  return item.kind === "function" || item.kind === "implicit" || item.kind === "parametric" || item.kind === "polar";
}

/** Opacity of a region's tint and of its hatch lines. */
function regionAlpha(item: RegionItem): { fill: number; lines: number } {
  if (item.style === "smudge") return { fill: 0.16 + 0.34 * item.tone, lines: 0 };
  return { fill: 0.06 + 0.1 * item.tone, lines: 0.75 };
}

/** A tinted region with its hatch lines and boundaries; returns the error if it cannot be read. */
function drawRegion(ctx: VectorContext2DLike, item: RegionItem, t: ViewTransform, theme: CleanTheme, params: Params, items: readonly Item[]): ItemError | null {
  const result = screenRegion(item, t, params, items);
  if (!result.ok) return { id: item.id, error: result.error, field: result.field };
  const { polygons, boundaries } = result.region;
  const alpha = regionAlpha(item);
  const path = (points: readonly Vec2[]) => points.forEach(([x, y], i) => (i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)));

  ctx.save();
  ctx.fillStyle = item.color;
  ctx.strokeStyle = item.color;
  if (polygons.length > 0) {
    ctx.globalAlpha = alpha.fill;
    ctx.beginPath();
    for (const polygon of polygons) {
      path(polygon);
      ctx.closePath();
    }
    ctx.fill();

    ctx.globalAlpha = alpha.lines;
    ctx.lineWidth = theme.hatchWidth;
    ctx.lineCap = "butt";
    ctx.beginPath();
    const anchor = t.toScreen(0, 0);
    for (const layer of hatchLayers(item.style, item.tone, item.angle)) {
      for (const [a, b] of hatchSegments(polygons, layer, { anchor })) path([a, b]);
    }
    ctx.stroke();
  }

  ctx.globalAlpha = 1;
  ctx.lineWidth = theme.curveWidth * 0.8;
  ctx.lineCap = "round";
  ctx.beginPath();
  for (const boundary of boundaries) {
    for (const segment of boundary.segments) {
      for (const piece of boundary.dashed ? dashPolyline(segment, DASH, DASH_GAP) : [segment]) path(piece);
    }
  }
  ctx.stroke();
  ctx.restore();
  return null;
}

/** Tangents, points and labels. */
function drawAnnotations(ctx: VectorContext2DLike, notes: ReturnType<typeof screenAnnotations>, theme: CleanTheme): void {
  for (const { item, line } of notes.tangents) {
    ctx.strokeStyle = item.color;
    ctx.lineWidth = theme.curveWidth * 0.8;
    ctx.beginPath();
    ctx.moveTo(...line[0]);
    ctx.lineTo(...line[1]);
    ctx.stroke();
  }
  for (const { item, at } of [...notes.tangents, ...notes.points]) {
    // A dot with a halo in the paper colour, so it stays readable on top of lines.
    ctx.beginPath();
    ctx.arc(at[0], at[1], POINT_RADIUS + 1.5, 0, Math.PI * 2);
    ctx.fillStyle = theme.background;
    ctx.fill();
    ctx.beginPath();
    ctx.arc(at[0], at[1], POINT_RADIUS, 0, Math.PI * 2);
    ctx.fillStyle = item.color;
    ctx.fill();
  }
  for (const { item, label } of notes.points) if (label) drawText(ctx, label, item.color, theme);
  for (const { item, text } of notes.labels) drawText(ctx, text, item.color, theme);
}

/** Handwriting in the single-stroke font, with a halo in the background colour. */
function drawText(ctx: VectorContext2DLike, p: TextPlacement, color: string, theme: CleanTheme): void {
  ctx.beginPath();
  for (const stroke of textStrokes(p.text, p.x, p.y, p.size)) {
    stroke.forEach(([x, y], i) => (i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)));
  }
  ctx.strokeStyle = theme.background;
  ctx.lineWidth = 4;
  ctx.stroke();
  ctx.strokeStyle = color;
  ctx.lineWidth = 1.3 + (p.size - 10) * 0.02;
  ctx.stroke();
}

interface Label {
  text: string;
  /** Top-left corner. */
  x: number;
  y: number;
}

interface AxisLayout {
  xTick: TickStep;
  yTick: TickStep;
  /** Screen y of the x-axis and screen x of the y-axis (pinned to an edge when 0 is out of view). */
  axisY: number;
  axisX: number;
  /** Whether the axes cross at the true origin. */
  originVisible: boolean;
  /** An axis whose zero is out of view is not drawn; its numbers run along the edge. */
  xPinned: boolean;
  yPinned: boolean;
  xTicks: number[];
  yTicks: number[];
  labels: Label[];
}

/** Chooses tick steps, axis positions and where the numbers go. */
export function axisLayout(t: ViewTransform): AxisLayout {
  const { view, width, height } = t;
  let xTick = xTickStep(t);
  let yTick = niceStep(MIN_Y_SPACING / t.scaleY);
  // With one unit equally long on both axes, use one step for both.
  if (Math.abs(t.scaleX - t.scaleY) <= 1e-6 * t.scaleX) {
    if (xTick.step > yTick.step) yTick = xTick;
    else xTick = yTick;
  }

  const [ox, oy] = t.toScreen(0, 0);
  const xPinned = !(view.yMin <= 0 && 0 <= view.yMax);
  const yPinned = !(view.xMin <= 0 && 0 <= view.xMax);
  // A pinned axis sits on the edge, so its numbers go inside the drawing.
  const axisY = Math.min(Math.max(oy, 0), height);
  const axisX = Math.min(Math.max(ox, 0), width);
  const originVisible = !xPinned && !yPinned;

  const xTicks = tickValues(view.xMin, view.xMax, xTick.step);
  const yTicks = tickValues(view.yMin, view.yMax, yTick.step);
  const labels: Label[] = [];

  // x numbers go below the axis unless that leaves the drawing.
  const xBelow = axisY + LABEL_GAP + FONT <= height - 2;
  const xTop = xBelow ? axisY + LABEL_GAP : axisY - LABEL_GAP - FONT;
  for (const v of xTicks) {
    if (v === 0 && originVisible) continue;
    const text = formatTick(v, xTick);
    const w = textWidth(text) * FONT;
    // Centre the digits; a minus sign hangs out to the left.
    const minus = text.startsWith("-") ? textWidth("-") * FONT + 0.1 * FONT : 0;
    const sx = t.toScreen(v, 0)[0];
    const x = sx - (w + minus) / 2;
    if (x < 2 || x + w > width - 2 || sx > width - ARROW_CLEARANCE) continue;
    labels.push({ text, x, y: xTop });
  }

  // y numbers go left of the axis unless they do not fit there.
  const yTexts = yTicks.map((v) => formatTick(v, yTick));
  const widest = Math.max(0, ...yTexts.map((s) => textWidth(s) * FONT));
  const yLeft = axisX - LABEL_GAP - widest >= 2;
  yTicks.forEach((v, i) => {
    if (v === 0 && originVisible) return;
    const text = yTexts[i]!;
    const w = textWidth(text) * FONT;
    const sy = t.toScreen(0, v)[1];
    const y = sy - FONT / 2;
    if (y < 2 || y + FONT > height - 2 || sy < ARROW_CLEARANCE) return;
    labels.push({ text, x: yLeft ? axisX - LABEL_GAP - w : axisX + LABEL_GAP, y });
  });

  if (originVisible) {
    const w = textWidth("0") * FONT;
    labels.push({ text: "0", x: axisX - LABEL_GAP - w, y: xTop });
  }

  // Axis names next to the arrowheads, on the side away from the numbers.
  if (!xPinned) {
    const xName = textWidth("x") * FONT;
    labels.push({ text: "x", x: width - 3 - xName, y: xBelow ? axisY - LABEL_GAP - FONT * 1.05 : axisY + LABEL_GAP - FONT * 0.3 });
  }
  if (!yPinned) {
    labels.push({
      text: "y",
      x: yLeft ? axisX + LABEL_GAP + 1 : axisX - LABEL_GAP - 1 - textWidth("y") * FONT,
      y: 1 - FONT * 0.3,
    });
  }

  return { xTick, yTick, axisY, axisX, originVisible, xPinned, yPinned, xTicks, yTicks, labels };
}

/** The smallest nice x step whose numbers do not run into each other. */
function xTickStep(t: ViewTransform): TickStep {
  let minWorld = MIN_X_SPACING / t.scaleX;
  for (let i = 0; i < 30; i++) {
    const tick = niceStep(minWorld);
    const values = tickValues(t.view.xMin, t.view.xMax, tick.step);
    const widest = Math.max(0, ...values.map((v) => textWidth(formatTick(v, tick)) * FONT));
    if (tick.step * t.scaleX >= widest + X_LABEL_PADDING) return tick;
    minWorld = tick.step * 1.5;
  }
  return niceStep(minWorld);
}

function drawGrid(ctx: VectorContext2DLike, t: ViewTransform, layout: AxisLayout, theme: CleanTheme, px: PixelGrid): void {
  const { view, width, height } = t;
  const lineWidth = px.hairline();
  ctx.lineWidth = lineWidth;
  ctx.lineCap = "butt";

  const minorX = layout.xTick.step / layout.xTick.minorDivisions;
  const minorY = layout.yTick.step / layout.yTick.minorDivisions;
  ctx.strokeStyle = theme.gridMinor;
  ctx.beginPath();
  if (minorX * t.scaleX >= MIN_MINOR_SPACING) {
    for (const v of tickValues(view.xMin, view.xMax, minorX)) {
      const x = px.snap(t.toScreen(v, 0)[0], lineWidth);
      ctx.moveTo(x, 0);
      ctx.lineTo(x, height);
    }
  }
  if (minorY * t.scaleY >= MIN_MINOR_SPACING) {
    for (const v of tickValues(view.yMin, view.yMax, minorY)) {
      const y = px.snap(t.toScreen(0, v)[1], lineWidth);
      ctx.moveTo(0, y);
      ctx.lineTo(width, y);
    }
  }
  ctx.stroke();

  ctx.strokeStyle = theme.gridMajor;
  ctx.beginPath();
  for (const v of layout.xTicks) {
    const x = px.snap(t.toScreen(v, 0)[0], lineWidth);
    ctx.moveTo(x, 0);
    ctx.lineTo(x, height);
  }
  for (const v of layout.yTicks) {
    const y = px.snap(t.toScreen(0, v)[1], lineWidth);
    ctx.moveTo(0, y);
    ctx.lineTo(width, y);
  }
  ctx.stroke();
  ctx.lineCap = "round";
}

function drawAxes(ctx: VectorContext2DLike, t: ViewTransform, layout: AxisLayout, theme: CleanTheme, px: PixelGrid): void {
  const { width, height } = t;
  const lineWidth = px.width(1.25);
  const ay = px.snap(layout.axisY, lineWidth);
  const ax = px.snap(layout.axisX, lineWidth);
  ctx.strokeStyle = theme.axis;
  ctx.fillStyle = theme.axis;
  ctx.lineWidth = lineWidth;
  ctx.lineCap = "butt";

  ctx.beginPath();
  if (!layout.xPinned) {
    ctx.moveTo(0, ay);
    ctx.lineTo(width - ARROW_LENGTH, ay);
  }
  if (!layout.yPinned) {
    ctx.moveTo(ax, height);
    ctx.lineTo(ax, ARROW_LENGTH);
  }
  for (const v of layout.xPinned ? [] : layout.xTicks) {
    if (v === 0 && layout.originVisible) continue;
    const x = px.snap(t.toScreen(v, 0)[0], lineWidth);
    if (x > width - ARROW_LENGTH - 2) continue;
    ctx.moveTo(x, ay - TICK);
    ctx.lineTo(x, ay + TICK);
  }
  for (const v of layout.yPinned ? [] : layout.yTicks) {
    if (v === 0 && layout.originVisible) continue;
    const y = px.snap(t.toScreen(0, v)[1], lineWidth);
    if (y < ARROW_LENGTH + 2) continue;
    ctx.moveTo(ax - TICK, y);
    ctx.lineTo(ax + TICK, y);
  }
  ctx.stroke();

  // Arrowheads at the positive ends.
  ctx.beginPath();
  if (!layout.xPinned) {
    ctx.moveTo(width, ay);
    ctx.lineTo(width - ARROW_LENGTH, ay - ARROW_HALF);
    ctx.lineTo(width - ARROW_LENGTH, ay + ARROW_HALF);
    ctx.closePath();
  }
  if (!layout.yPinned) {
    ctx.moveTo(ax, 0);
    ctx.lineTo(ax - ARROW_HALF, ARROW_LENGTH);
    ctx.lineTo(ax + ARROW_HALF, ARROW_LENGTH);
    ctx.closePath();
  }
  ctx.fill();
  ctx.lineCap = "round";
}

/** Numbers and axis names, with a halo in the background colour so curves never hide them. */
function drawLabels(ctx: VectorContext2DLike, layout: AxisLayout, theme: CleanTheme): void {
  ctx.beginPath();
  for (const label of layout.labels) {
    for (const stroke of textStrokes(label.text, label.x, label.y, FONT)) {
      stroke.forEach(([x, y], i) => (i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)));
    }
  }
  ctx.strokeStyle = theme.background;
  ctx.lineWidth = 4;
  ctx.stroke();
  ctx.strokeStyle = theme.text;
  ctx.lineWidth = 1.15;
  ctx.stroke();
}

/** Places thin lines on whole device pixels, so they stay sharp. */
class PixelGrid {
  constructor(private readonly ratio: number) {}

  /** A line width of `css` pixels rounded to whole device pixels (at least one). */
  width(css: number): number {
    return Math.max(1, Math.round(css * this.ratio)) / this.ratio;
  }

  /** The thinnest sharp line: one device pixel, or more on very dense screens. */
  hairline(): number {
    return this.width(0.75);
  }

  /** The nearest position at which a line of `lineWidth` covers whole device pixels. */
  snap(pos: number, lineWidth: number): number {
    const offset = Math.round(lineWidth * this.ratio) % 2 === 1 ? 0.5 : 0;
    return (Math.round(pos * this.ratio - offset) + offset) / this.ratio;
  }
}
