/**
 * The pencil look of 3D scenes: what a student would draw for a surface in a box.
 *
 * - box: graphite edges along a ruler, a faint grid on the back walls,
 *   ticks and numbers by hand; all of it hidden where a surface is in front
 * - surfaces: contour lines (every few grid lines of z = f(x, y), free-hand,
 *   cut where the surface hides itself) and tone: the surface is lit, and
 *   the darker a part is, the more layers of hatching it gets (or, in the
 *   smudge style, the stronger the soft tone)
 *
 * Visibility comes from a small software depth buffer: the lit patches are
 * rasterised at one pixel per CSS pixel, nearest wins. A line is hidden where
 * the buffer holds something clearly nearer than the line. The tone of each
 * pixel is kept too, so hatching is laid out on the page (like 2D hatching)
 * and follows the light. Everything is seeded from the scene and the item id.
 */
import { dot, normalizeVector, sceneParams, type Box, type Projected, type Projection, type Scene, type ShadingStyle, type SurfaceGrid, type Vec2, type Vec3 } from "@bluegraph/core";
import type { SanitizedStroke } from "@bluegraph/pencil";
import { boxLayout, cachedSurface, dashDotPolyline, lightDirection, newellNormal, type ScreenLine } from "../clean/render3d.js";
import type { ItemError } from "../clean/render.js";
import { bodyErrors, darkness as toneOf1, dashPolyline, viewSolids, type SolidView } from "../clean/solids3d.js";
import { planeDepth, sectionErrors, viewSections, type Inset, type SectionView } from "../clean/sections3d.js";
import { hatchLayers, hatchSegments, pageDirection } from "../shading.js";
import { handCurve, handLine, rulerLine } from "./hand.js";
import { createRng, hashString, mixSeed, type Rng } from "./random.js";
import { handwrite, scribbledDot, toStroke, type PaperSquares, type Pen, type PencilDrawing, type PencilOptions, type PencilTheme } from "./sketch.js";

/** How much nearer (in box half-sides) something must be in the buffer to hide a line. */
const HIDE_BIAS = 0.035;
/** Distance between visibility tests along a line, in pixels. */
const SAMPLE = 1.5;
/** Contour lines per direction of a surface (the sampled grid has more). */
const CONTOURS = 10;
/** "Ignore no item" for visibility tests (-1 is the buffer's mark for pixels that hold nothing). */
const NO_ITEM = -2;
/** Visible pieces of lines shorter than this are dropped. */
const MIN_PIECE = 2;

/** The depth buffer of a picture: per pixel the nearest surface point, its tone and item. */
interface Raster {
  width: number;
  height: number;
  /** Nearest depth (as in `Projected`, larger = nearer); -Infinity where nothing was drawn. */
  depth: Float32Array;
  /** Darkness 0 (lit) … 1 (dark). */
  tone: Float32Array;
  /** Index into the list of surfaces, -1 where nothing was drawn. */
  item: Int16Array;
}

/** What the tone of a surface or solid needs to know. */
interface Shaded {
  id: string;
  color: string;
  style: ShadingStyle;
}

interface Surface {
  item: Shaded;
  /** Bounding box of its pixels. */
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
}

export function sketchScene3D(scene: Scene, options: PencilOptions, theme: PencilTheme): PencilDrawing {
  const { width, height } = options;
  const pr = options.pixelRatio ?? 1;
  const looseness = 1 - scene.neatness;
  const strokes: SanitizedStroke[] = [];
  const errors: ItemError[] = [];
  const rngFor = (key: string): Rng => createRng(mixSeed(scene.seed, hashString(key)));
  const add = (points: readonly Vec2[], pen: Pen, rng: Rng): void => {
    const stroke = toStroke(points, pen, pr, rng.int());
    if (stroke) strokes.push(stroke);
  };

  const box = boxLayout(scene, width, height);
  const p = box.projection;
  const params = sceneParams(scene);
  const raster: Raster = {
    width: Math.max(1, Math.ceil(width)),
    height: Math.max(1, Math.ceil(height)),
    depth: new Float32Array(Math.max(1, Math.ceil(width)) * Math.max(1, Math.ceil(height))).fill(-Infinity),
    tone: new Float32Array(Math.max(1, Math.ceil(width)) * Math.max(1, Math.ceil(height))),
    item: new Int16Array(Math.max(1, Math.ceil(width)) * Math.max(1, Math.ceil(height))).fill(-1),
  };

  // Surfaces into the depth buffer.
  const light = lightDirection(p);
  const surfaces: Surface[] = [];
  const wires: { surface: Surface; lines: Vec3[][] }[] = [];
  const bodies: { surface: Surface; index: number; view: SolidView }[] = [];
  errors.push(...bodyErrors(scene), ...sectionErrors(scene));
  const views = new Map(viewSolids(scene, p, light, box.labels).map((view) => [view.item.id, view]));
  const sections = viewSections(scene, box, [...views.values()], { width, height });
  for (const item of scene.items) {
    const view = views.get(item.id);
    if (view) {
      const index = surfaces.length;
      const surface: Surface = { item: { id: view.item.id, color: view.color, style: view.item.style }, minX: Infinity, maxX: -Infinity, minY: Infinity, maxY: -Infinity };
      surfaces.push(surface);
      fillSolid(raster, index, surface, view);
      bodies.push({ surface, index, view });
      continue;
    }
    if (item.kind !== "surface" || !item.visible) continue;
    const geometry = cachedSurface(item, scene.box, params);
    if (!geometry.ok) {
      errors.push({ id: item.id, error: geometry.error });
      continue;
    }
    const index = surfaces.length;
    const surface: Surface = { item, minX: Infinity, maxX: -Infinity, minY: Infinity, maxY: -Infinity };
    surfaces.push(surface);
    fillPatches(raster, index, surface, geometry.patches, p, light);
    wires.push({ surface, lines: contourLines(geometry.grid, scene.box) });
  }

  const hidden = (a: Projected, b: Projected) => visibleParts(raster, a, b);

  // Wall grid, then the edges behind the surfaces.
  {
    const rng = rngFor("grid");
    const pen = { color: theme.graphite, width: theme.gridWidth, opacity: theme.gridOpacity };
    for (const line of box.grid) ruled(line, hidden, looseness, rng, (pts) => add(pts, pen, rng));
  }
  {
    const rng = rngFor("edges");
    const back = { color: theme.graphite, width: theme.axisWidth * 0.8, opacity: 0.8 };
    // The three edges at the corner nearest the viewer run across whatever is in the box: drawn faintly (as in the clean look), so they do not cut through it.
    const front = { color: theme.graphite, width: theme.axisWidth * 0.6, opacity: 0.4 };
    for (const line of box.back) ruled(line, hidden, looseness, rng, (pts) => add(pts, back, rng));
    for (const line of box.front) ruled(line, hidden, looseness, rng, (pts) => add(pts, front, rng));
  }

  // Tone, then the contour lines over it.
  for (const [index, surface] of surfaces.entries()) {
    const rng = rngFor(`item:${surface.item.id}`);
    hatchSurface(raster, index, surface, theme, looseness, rng, (pts, pen) => add(pts, pen, rng));
  }
  for (const { surface, lines } of wires) {
    const rng = rngFor(`wire:${surface.item.id}`);
    const pen = { color: surface.item.color, width: theme.curveWidth * 0.6, opacity: 0.85 };
    for (const line of lines) {
      for (const run of visibleCurve(raster, line.map(([x, y, z]) => p.project(x, y, z)))) {
        for (const piece of handCurve(run, { looseness, rng })) add(piece, pen, rng);
      }
    }
  }

  // Solids: outlines, hidden edges dashed, then the letters at the corners.
  for (const { surface, index, view } of bodies) {
    const rng = rngFor(`solid:${surface.item.id}`);
    drawSolidLines(raster, index, view, surface.item.color, theme, looseness, rng, (pts, pen) => add(pts, pen, rng));
    drawMarks(raster, view, theme, looseness, rng, (pts, pen) => add(pts, pen, rng));
    const pen = { color: theme.graphite, width: theme.labelWidth, opacity: 0.9 };
    for (const label of view.labels) handwrite(label, pen, looseness, rng, (pts) => add(pts, pen, rng));
  }

  // Sections: cutting planes, the shaded sections, their lines and the figures beside the picture.
  for (const section of sections) {
    const rng = rngFor(`section:${section.item.id}`);
    const host = bodies.find((b) => b.view === section.host)?.index ?? NO_ITEM;
    drawSection(raster, section, host, theme, looseness, rng, (pts, pen) => add(pts, pen, rng));
  }

  // Ticks, numbers and axis names.
  if (scene.axes) {
    const rng = rngFor("labels");
    const tickPen = { color: theme.graphite, width: theme.tickWidth, opacity: 0.9 };
    for (const [a, b] of box.tickMarks) add(handLine([a[0], a[1]], [b[0], b[1]], { looseness, rng }), tickPen, rng);
    const pen = { color: theme.graphite, width: theme.labelWidth, opacity: 0.9 };
    for (const label of box.labels) handwrite(label, pen, looseness, rng, (pts) => add(pts, pen, rng));
  }

  let squares: PaperSquares | null = null;
  if (scene.paper === "squared") {
    const step = theme.squareSize * pr;
    const mod = (v: number) => ((v % step) + step) % step;
    squares = { step, offsetX: mod((width / 2) * pr), offsetY: mod((height / 2) * pr), color: theme.squares };
  }
  return { width: Math.round(width * pr), height: Math.round(height * pr), paper: theme.paper, squares, strokes, clips: [], errors };
}

// --- depth buffer ---------------------------------------------------------

const darkness = toneOf1;

/** Puts the lit patches of one surface into the buffer; normals are averaged at shared corners, so the tone is smooth. */
function fillPatches(r: Raster, index: number, bounds: Surface, patches: readonly Vec3[][], p: Projection, light: Vec3): void {
  const key = ([x, y, z]: Vec3) => `${x}|${y}|${z}`;
  const normals = new Map<string, [number, number, number]>();
  const prepared = patches.map((corners) => {
    const normalized = corners.map(([x, y, z]) => p.normalize(x, y, z));
    const n = newellNormal(normalized);
    const keys = corners.map(key);
    for (const k of keys) {
      const sum = normals.get(k);
      if (sum) {
        sum[0] += n[0];
        sum[1] += n[1];
        sum[2] += n[2];
      } else {
        normals.set(k, [n[0], n[1], n[2]]);
      }
    }
    return { points: normalized.map((c) => p.projectNormalized(c)), keys, own: darkness(normalizeVector(n), light) };
  });
  const toneOf = new Map<string, number>();
  for (const [k, n] of normals) toneOf.set(k, darkness(normalizeVector(n), light));
  for (const { points, keys, own } of prepared) {
    const tones = keys.map((k) => toneOf.get(k) ?? own);
    for (let i = 1; i + 1 < points.length; i++) {
      fillTriangle(r, index, bounds, points[0]!, points[i]!, points[i + 1]!, tones[0]!, tones[i]!, tones[i + 1]!);
    }
  }
}

/** Rasterises a triangle with interpolated depth and tone; nearer wins. Pixels are tested at their centres, a hair generously so patches leave no cracks. */
function fillTriangle(r: Raster, index: number, bounds: Surface, a: Projected, b: Projected, c: Projected, ta: number, tb: number, tc: number): void {
  const area = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
  if (Math.abs(area) < 1e-9) return;
  const x0 = Math.max(0, Math.floor(Math.min(a[0], b[0], c[0])));
  const x1 = Math.min(r.width - 1, Math.ceil(Math.max(a[0], b[0], c[0])));
  const y0 = Math.max(0, Math.floor(Math.min(a[1], b[1], c[1])));
  const y1 = Math.min(r.height - 1, Math.ceil(Math.max(a[1], b[1], c[1])));
  const slack = -0.002;
  for (let y = y0; y <= y1; y++) {
    const py = y + 0.5;
    for (let x = x0; x <= x1; x++) {
      const px = x + 0.5;
      const wa = ((b[0] - px) * (c[1] - py) - (b[1] - py) * (c[0] - px)) / area;
      const wb = ((px - a[0]) * (c[1] - a[1]) - (py - a[1]) * (c[0] - a[0])) / area;
      const wc = 1 - wa - wb;
      if (wa < slack || wb < slack || wc < slack) continue;
      const depth = wa * a[2] + wb * b[2] + wc * c[2];
      const i = y * r.width + x;
      if (depth <= r.depth[i]!) continue;
      r.depth[i] = depth;
      r.tone[i] = wa * ta + wb * tb + wc * tc;
      r.item[i] = index;
      if (x < bounds.minX) bounds.minX = x;
      if (x > bounds.maxX) bounds.maxX = x;
      if (y < bounds.minY) bounds.minY = y;
      if (y > bounds.maxY) bounds.maxY = y;
    }
  }
}

/**
 * Whether a point at `depth` is not behind something in the buffer. The
 * farthest of the 3 × 3 pixels around it decides, so a line along the
 * border of a surface (or next to empty paper) stays visible.
 */
function seen(r: Raster, x: number, y: number, depth: number, ignore = NO_ITEM): boolean {
  const cx = Math.floor(x);
  const cy = Math.floor(y);
  let blocker = Infinity;
  for (let dy = -1; dy <= 1; dy++) {
    for (let dx = -1; dx <= 1; dx++) {
      const ix = cx + dx;
      const iy = cy + dy;
      if (ix < 0 || iy < 0 || ix >= r.width || iy >= r.height) continue;
      const at = iy * r.width + ix;
      // A body's own silhouette lies on its outermost pixels, which are nearer than it: they do not hide it.
      if (r.item[at] === ignore) continue;
      const d = r.depth[at]!;
      if (d < blocker) blocker = d;
    }
  }
  // Only the ignored item around: nothing hides the point.
  if (blocker === Infinity) return ignore !== NO_ITEM;
  return depth >= blocker - HIDE_BIAS;
}

/** The parts of the straight line a → b (parameters t0 … t1) that are not hidden. */
function visibleParts(r: Raster, a: Projected, b: Projected, ignore = NO_ITEM): [number, number][] {
  const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
  const n = Math.max(1, Math.ceil(length / SAMPLE));
  const out: [number, number][] = [];
  let start = -1;
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    const ok = seen(r, a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t, ignore);
    if (ok && start < 0) start = t;
    if ((!ok || i === n) && start >= 0) {
      const end = ok ? t : (i - 1) / n;
      if ((end - start) * length >= MIN_PIECE || (start === 0 && end === 1)) out.push([start, end]);
      start = -1;
    }
  }
  return out;
}

/** The visible runs of a polyline on the screen (as screen points). */
function visibleCurve(r: Raster, points: readonly Projected[]): Vec2[][] {
  const out: Vec2[][] = [];
  let current: Vec2[] = [];
  const flush = () => {
    if (current.length >= 2) out.push(current);
    current = [];
  };
  for (let i = 0; i + 1 < points.length; i++) {
    const a = points[i]!;
    const b = points[i + 1]!;
    const at = (t: number): Vec2 => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
    const parts = visibleParts(r, a, b);
    for (const [t0, t1] of parts) {
      if (t0 > 0) flush();
      if (current.length === 0) current.push(at(t0));
      current.push(at(t1));
      if (t1 < 1) flush();
    }
    if (parts.length === 0) flush();
  }
  flush();
  return out;
}

/** A line of the box along a ruler, in the parts that are not hidden. */
function ruled(line: ScreenLine, hidden: (a: Projected, b: Projected) => [number, number][], looseness: number, rng: Rng, add: (points: Vec2[]) => void): void {
  const [a, b] = line;
  for (const [t0, t1] of hidden(a, b)) {
    const from: Vec2 = [a[0] + (b[0] - a[0]) * t0, a[1] + (b[1] - a[1]) * t0];
    const to: Vec2 = [a[0] + (b[0] - a[0]) * t1, a[1] + (b[1] - a[1]) * t1];
    for (const stroke of rulerLine(from, to, { looseness, rng })) add(stroke);
  }
}

// --- contour lines -----------------------------------------------------------

/** Every few grid lines of a sampled surface, in both directions (always including the edges), cut where the surface is undefined or leaves the box. */
function contourLines(grid: SurfaceGrid, box: Box): Vec3[][] {
  const { n, xs, ys, zs } = grid;
  const count = Math.min(n, CONTOURS);
  const picks = new Set<number>();
  for (let k = 0; k <= count; k++) picks.add(Math.round((k * n) / count));
  const at = (i: number, j: number): Vec3 => [xs[i]!, ys[j]!, zs[j * (n + 1) + i]!];
  const lines: Vec3[][] = [];
  for (const k of picks) {
    for (const along of ["x", "y"] as const) {
      let current: Vec3[] = [];
      const flush = () => {
        if (current.length >= 2) lines.push(current);
        current = [];
      };
      for (let m = 0; m < n; m++) {
        const a = along === "x" ? at(m, k) : at(k, m);
        const b = along === "x" ? at(m + 1, k) : at(k, m + 1);
        const range = Number.isNaN(a[2]) || Number.isNaN(b[2]) ? null : clipToBox(a, b, box.zMin, box.zMax);
        if (!range) {
          flush();
          continue;
        }
        const [t0, t1] = range;
        const point = (t: number): Vec3 => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
        if (t0 > 0) flush();
        if (current.length === 0) current.push(point(t0));
        current.push(point(t1));
        if (t1 < 1) flush();
      }
      flush();
    }
  }
  return lines;
}

/** The part t0 … t1 of the segment a → b with z between `zMin` and `zMax`, or null. */
function clipToBox(a: Vec3, b: Vec3, zMin: number, zMax: number): [number, number] | null {
  let t0 = 0;
  let t1 = 1;
  const dz = b[2] - a[2];
  for (const [limit, side] of [[zMin, 1], [zMax, -1]] as const) {
    // side · (z - limit) >= 0 along the segment.
    const start = side * (a[2] - limit);
    const slope = side * dz;
    if (slope === 0) {
      if (start < 0) return null;
    } else {
      const t = -start / slope;
      if (slope > 0) t0 = Math.max(t0, t);
      else t1 = Math.min(t1, t);
    }
  }
  return t1 > t0 ? [t0, t1] : null;
}

// --- tone ---------------------------------------------------------------------

interface HatchLayer {
  angle: number;
  spacing: number;
  /** Darkness from which the layer starts, and how much more each further class of lines needs. */
  from: number;
  step: number;
  classes: number;
}

/** The layers of a style: darker places get more of them. */
function layersFor(style: ShadingStyle): HatchLayer[] {
  if (style === "hatch") return [{ angle: 50, spacing: 5.5, from: 0.12, step: 0.14, classes: 4 }];
  return [
    { angle: 50, spacing: 6.5, from: 0.12, step: 0.1, classes: 3 },
    { angle: 140, spacing: 7.5, from: 0.5, step: 0.1, classes: 2 },
    { angle: 5, spacing: 8.5, from: 0.78, step: 0.08, classes: 1 },
  ];
}

/** Longest single stroke of tone, in pixels. */
const LONGEST = 150;

/**
 * The tone of one surface: hatching laid out on the page, in the parts of
 * the surface that are dark enough, or (smudge) wide soft strokes.
 */
function hatchSurface(r: Raster, index: number, surface: Surface, theme: PencilTheme, looseness: number, rng: Rng, add: (points: Vec2[], pen: Pen) => void): void {
  if (surface.maxX < surface.minX) return;
  const { item } = surface;
  const smudge = item.style === "smudge";
  const layers: HatchLayer[] = smudge
    ? [
        { angle: 50, spacing: theme.smudgeWidth * 0.3, from: 0.06, step: 0, classes: 1 },
        { angle: 140, spacing: theme.smudgeWidth * 0.3, from: 0.3, step: 0, classes: 1 },
      ]
    : layersFor(item.style);
  const [o0, o1] = smudge ? theme.smudgeOpacity : theme.hatchOpacity;
  const bounds: Vec2[] = [
    [surface.minX, surface.minY],
    [surface.maxX + 1, surface.minY],
    [surface.maxX + 1, surface.maxY + 1],
    [surface.minX, surface.maxY + 1],
  ];
  const toneAt = (x: number, y: number): number => {
    const ix = Math.floor(x);
    const iy = Math.floor(y);
    if (ix < 0 || iy < 0 || ix >= r.width || iy >= r.height) return -1;
    const i = iy * r.width + ix;
    return r.item[i] === index ? r.tone[i]! : -1;
  };
  const longest = smudge ? 60 : LONGEST - 70 * looseness;
  const inset = smudge ? theme.smudgeWidth * 0.35 : 0;

  for (const layer of layers) {
    const dir = pageDirection(layer.angle);
    const normal: Vec2 = [-dir[1], dir[0]];
    const across = bounds.map((q) => q[0] * normal[0] + q[1] * normal[1]);
    const first = Math.ceil(Math.min(...across) / layer.spacing);
    const last = Math.floor(Math.max(...across) / layer.spacing);
    for (let k = first; k <= last; k++) {
      const wobbleAngle = (0.4 + 2.6 * looseness) * rng.signed();
      const d = wobbleAngle === 0 ? dir : pageDirection(layer.angle + wobbleAngle);
      const c = k * layer.spacing + layer.spacing * (0.05 + 0.15 * looseness) * rng.signed();
      const origin: Vec2 = [normal[0] * c, normal[1] * c];
      // Where the line crosses the bounds.
      const along = bounds.map((q) => q[0] * d[0] + q[1] * d[1] - (origin[0] * d[0] + origin[1] * d[1]));
      const t0 = Math.min(...along);
      const t1 = Math.max(...along);
      // Lines of lighter classes need a darker place to appear, so tone thickens gradually.
      const threshold = layer.from + layer.step * (((k % layer.classes) + layer.classes) % layer.classes) + 0.04 * rng.signed();
      // Positions along the line are negative before its foot point, so "no run" is null, not -1.
      let runStart: number | null = null;
      let gap = 0;
      let lastIn = 0;
      for (let t = Math.floor(t0); t <= Math.ceil(t1) + 1; t++) {
        const tone = t <= t1 ? toneAt(origin[0] + d[0] * t, origin[1] + d[1] * t) : -1;
        if (tone >= threshold) {
          if (runStart === null) runStart = t;
          lastIn = t;
          gap = 0;
        } else if (runStart !== null && ++gap > 2) {
          emitRun(runStart, lastIn);
          runStart = null;
        }
      }
      if (runStart !== null) emitRun(runStart, lastIn);

      function emitRun(from: number, to: number): void {
        const inA = inset + rng.range(0.3, 0.8 + 2.2 * looseness);
        const inB = inset + rng.range(0.3, 0.8 + 2.2 * looseness);
        const s0 = from + inA;
        const s1 = to - inB;
        if (s1 - s0 < (smudge ? theme.smudgeWidth : 4)) return;
        const count = Math.ceil((s1 - s0) / longest);
        for (let m = 0; m < count; m++) {
          const a = s0 + ((s1 - s0) * m) / count - (m > 0 ? 3 : 0);
          const b = s0 + ((s1 - s0) * (m + 1)) / count;
          const mid = (a + b) / 2;
          const tone = Math.max(0, toneAt(origin[0] + d[0] * mid, origin[1] + d[1] * mid));
          const opacity = (o0 + (o1 - o0) * tone) * rng.range(0.85, 1.1);
          const pen: Pen = smudge ? { color: item.color, width: theme.smudgeWidth, opacity, hardness: 0.05, texture: 0.15 } : { color: item.color, width: theme.hatchWidth, opacity };
          add(
            [
              [origin[0] + d[0] * a, origin[1] + d[1] * a],
              [origin[0] + d[0] * b, origin[1] + d[1] * b],
            ],
            pen,
          );
        }
      }
    }
  }
}

// --- solids ---------------------------------------------------------------------

/** Puts the faces of a solid into the buffer. */
function fillSolid(r: Raster, index: number, bounds: Surface, view: SolidView): void {
  for (const face of view.faces) {
    const { points, darkness: tones } = face;
    for (let i = 1; i + 1 < points.length; i++) fillTriangle(r, index, bounds, points[0]!, points[i]!, points[i + 1]!, tones[0]!, tones[i]!, tones[i + 1]!);
  }
}

/** A polyline cut into the parts that are seen and the parts that are hidden (by anything but `ignore`), as screen points. */
function splitVisibility(r: Raster, points: readonly Projected[], ignore: number): { seen: Vec2[][]; hidden: Vec2[][] } {
  interface Piece {
    visible: boolean;
    from: Vec2;
    to: Vec2;
  }
  const pieces: Piece[] = [];
  for (let i = 0; i + 1 < points.length; i++) {
    const a = points[i]!;
    const b = points[i + 1]!;
    const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const at = (t: number): Vec2 => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
    let t = 0;
    const push = (visible: boolean, from: number, to: number) => {
      if (to > from && ((to - from) * length >= MIN_PIECE || (from === 0 && to === 1))) pieces.push({ visible, from: at(from), to: at(to) });
    };
    for (const [t0, t1] of visibleParts(r, a, b, ignore)) {
      push(false, t, t0);
      push(true, t0, t1);
      t = t1;
    }
    push(false, t, 1);
  }
  const out = { seen: [] as Vec2[][], hidden: [] as Vec2[][] };
  let current: Vec2[] | null = null;
  let state: boolean | null = null;
  for (const piece of pieces) {
    const last: Vec2 | undefined = current?.[current.length - 1];
    if (current && state === piece.visible && last && Math.hypot(last[0] - piece.from[0], last[1] - piece.from[1]) < 0.75) {
      current.push(piece.to);
    } else {
      current = [piece.from, piece.to];
      state = piece.visible;
      (piece.visible ? out.seen : out.hidden).push(current);
    }
  }
  return out;
}

/**
 * The lines of a solid: edges and rims (what is hidden is dashed), and the
 * outline of round solids. Straight lines go along a ruler, curves are free-hand.
 */
function drawSolidLines(r: Raster, index: number, view: SolidView, color: string, theme: PencilTheme, looseness: number, rng: Rng, add: (points: Vec2[], pen: Pen) => void): void {
  const seenPen: Pen = { color, width: theme.curveWidth, opacity: 0.95 };
  const hiddenPen: Pen = { color, width: theme.curveWidth * 0.8, opacity: 0.6 };
  const stroke = (points: Vec2[], pen: Pen) => {
    if (points.length === 2) for (const piece of rulerLine(points[0]!, points[1]!, { looseness, rng })) add(piece, pen);
    else for (const piece of handCurve(points, { looseness, rng })) add(piece, pen);
  };
  // An edge or rim is dashed wherever anything in the buffer is in front of it: its own solid's front faces, other solids or surfaces.
  for (const run of view.runs) {
    const { seen: shown, hidden } = splitVisibility(r, run.points, NO_ITEM);
    for (const points of shown) stroke(points, seenPen);
    for (const points of hidden) {
      for (const dash of dashPolyline(points)) {
        if (dash.length === 2) add(handLine(dash[0]!, dash[1]!, { looseness, rng }), hiddenPen);
        else for (const piece of handCurve(dash, { looseness, rng })) add(piece, hiddenPen);
      }
    }
  }
  // A convex solid's outline lies on its outermost pixels, which must not hide it; a solid of revolution can hide parts of its own outline.
  for (const line of view.silhouettes) {
    for (const points of splitVisibility(r, line, view.convex ? index : NO_ITEM).seen) stroke(points, seenPen);
  }
}

/** The generating curve of a solid of revolution (graphite, free-hand, dashed where hidden) and its axis (dash-dot along a ruler, dashed inside the solid). */
function drawMarks(r: Raster, view: SolidView, theme: PencilTheme, looseness: number, rng: Rng, add: (points: Vec2[], pen: Pen) => void): void {
  const curvePen: Pen = { color: theme.graphite, width: theme.curveWidth * 1.1, opacity: 0.95 };
  const axisPen: Pen = { color: theme.graphite, width: theme.axisWidth * 0.7, opacity: 0.85 };
  const hiddenPen: Pen = { color: theme.graphite, width: theme.axisWidth * 0.6, opacity: 0.5 };
  const piece = (points: Vec2[], pen: Pen) => {
    if (points.length === 2) add(handLine(points[0]!, points[1]!, { looseness, rng }), pen);
    else for (const part of handCurve(points, { looseness, rng })) add(part, pen);
  };
  for (const mark of view.marks) {
    const { seen: shown, hidden } = splitVisibility(r, mark.points, NO_ITEM);
    for (const points of shown) {
      if (mark.kind === "curve") for (const part of handCurve(points, { looseness, rng })) add(part, curvePen);
      else for (const dash of dashDotPolyline(points)) piece(dash, axisPen);
    }
    for (const points of hidden) for (const dash of dashPolyline(points)) piece(dash, hiddenPen);
  }
}

// --- sections ---------------------------------------------------------------------

/** Tone and direction of the hatching of a section (across that of the solids, at 50°). */
const SECTION_TONE = 0.55;
const SECTION_ANGLE = 125;

/**
 * A section in pencil: the cutting planes as outlines along a ruler (where
 * seen), the section hatched where nothing but its own solid (`host`) is in
 * front, so the solid looks like glass, its lines free-hand (dashed where
 * hidden), the given points as dots, and a conic's 2D figure.
 */
function drawSection(r: Raster, section: SectionView, host: number, theme: PencilTheme, looseness: number, rng: Rng, add: (points: Vec2[], pen: Pen) => void): void {
  const { color, style } = section.item;
  const planePen: Pen = { color, width: theme.axisWidth * 0.8, opacity: 0.75 };
  for (const plane of section.planes) {
    for (let k = 0; k < plane.length; k++) {
      ruled([plane[k]!, plane[(k + 1) % plane.length]!], (a, b) => visibleParts(r, a, b), looseness, rng, (pts) => add(pts, planePen));
    }
  }
  for (const region of section.regions) hatchRegion(r, [region], host, style, color, theme, looseness, rng, add);
  const seenPen: Pen = { color, width: theme.curveWidth * 1.1, opacity: 0.95 };
  const hiddenPen: Pen = { color, width: theme.curveWidth * 0.8, opacity: 0.6 };
  for (const line of section.lines) {
    const { seen: shown, hidden } = splitVisibility(r, line, NO_ITEM);
    for (const points of shown) {
      if (points.length === 2) for (const piece of rulerLine(points[0]!, points[1]!, { looseness, rng })) add(piece, seenPen);
      else for (const piece of handCurve(points, { looseness, rng })) add(piece, seenPen);
    }
    for (const points of hidden) {
      for (const dash of dashPolyline(points)) {
        if (dash.length === 2) add(handLine(dash[0]!, dash[1]!, { looseness, rng }), hiddenPen);
        else for (const piece of handCurve(dash, { looseness, rng })) add(piece, hiddenPen);
      }
    }
  }
  for (const [x, y] of section.points) add(scribbledDot([x, y], 2.6, looseness, rng), { color, width: theme.curveWidth * 0.9, opacity: 1 });
  if (section.inset) drawInset(section.inset, section.item.color, style, theme, looseness, rng, add);
}

/** Hatching of a flat region on the screen (even–odd), shown where nothing but `host` is in front of it. */
function hatchRegion(r: Raster, polygons: Projected[][], host: number, style: ShadingStyle, color: string, theme: PencilTheme, looseness: number, rng: Rng, add: (points: Vec2[], pen: Pen) => void): void {
  const depthAt = planeDepth(polygons.flat());
  if (!depthAt) return;
  const flat = polygons.map((polygon) => polygon.map(([x, y]): Vec2 => [x, y]));
  const smudge = style === "smudge";
  const layers = smudge ? [{ angle: SECTION_ANGLE, spacing: theme.smudgeWidth * 0.3 }] : hatchLayers(style, SECTION_TONE, SECTION_ANGLE);
  const [o0, o1] = smudge ? theme.smudgeOpacity : theme.hatchOpacity;
  const pen: Pen = smudge
    ? { color, width: theme.smudgeWidth, opacity: o1, hardness: 0.05, texture: 0.15 }
    : { color, width: theme.hatchWidth, opacity: o0 + (o1 - o0) * SECTION_TONE };
  const jitter = () => ({ offset: rng.signed() * (0.3 + 1.2 * looseness), angle: rng.signed() * (0.4 + 2 * looseness) });
  for (const layer of layers) {
    for (const [a, b] of hatchSegments(flat, layer, { jitter })) {
      const from: Projected = [a[0], a[1], depthAt(a[0], a[1])];
      const to: Projected = [b[0], b[1], depthAt(b[0], b[1])];
      const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
      for (const [t0, t1] of visibleParts(r, from, to, host)) {
        // Small insets at both ends, as a hand stops short of the outline.
        const s0 = t0 + Math.min(0.2, rng.range(0.3, 1 + 2 * looseness) / Math.max(length, 1));
        const s1 = t1 - Math.min(0.2, rng.range(0.3, 1 + 2 * looseness) / Math.max(length, 1));
        if ((s1 - s0) * length < 3) continue;
        add(
          [
            [a[0] + (b[0] - a[0]) * s0, a[1] + (b[1] - a[1]) * s0],
            [a[0] + (b[0] - a[0]) * s1, a[1] + (b[1] - a[1]) * s1],
          ],
          { ...pen, opacity: pen.opacity * rng.range(0.85, 1.1) },
        );
      }
    }
  }
}

/** The 2D figure of a conic: a light frame and the axes along a ruler, the curve free-hand, its inside hatched, and its name. */
function drawInset(inset: Inset, color: string, style: ShadingStyle, theme: PencilTheme, looseness: number, rng: Rng, add: (points: Vec2[], pen: Pen) => void): void {
  const framePen: Pen = { color: theme.graphite, width: theme.gridWidth * 1.4, opacity: 0.6 };
  const { x, y, size } = inset;
  const corners: Vec2[] = [[x, y], [x + size, y], [x + size, y + size], [x, y + size]];
  for (let k = 0; k < 4; k++) for (const piece of rulerLine(corners[k]!, corners[(k + 1) % 4]!, { looseness, rng })) add(piece, framePen);
  const axisPen: Pen = { color: theme.graphite, width: theme.axisWidth * 0.7, opacity: 0.85 };
  for (const [a, b] of inset.axes) for (const piece of rulerLine(a, b, { looseness, rng })) add(piece, axisPen);
  const flat = inset.regions.filter((region) => region.length >= 3);
  if (flat.length > 0) {
    const layers = style === "smudge" ? hatchLayers("hatch", SECTION_TONE, SECTION_ANGLE) : hatchLayers(style, SECTION_TONE, SECTION_ANGLE);
    const pen: Pen = { color, width: theme.hatchWidth, opacity: theme.hatchOpacity[0] + (theme.hatchOpacity[1] - theme.hatchOpacity[0]) * SECTION_TONE };
    const jitter = () => ({ offset: rng.signed() * (0.3 + 1.2 * looseness), angle: rng.signed() * (0.4 + 2 * looseness) });
    for (const layer of layers) for (const [a, b] of hatchSegments(flat, layer, { jitter })) add(handLine(a, b, { looseness: looseness * 0.5, rng }), pen);
  }
  const curvePen: Pen = { color, width: theme.curveWidth * 1.1, opacity: 0.95 };
  for (const curve of inset.curves) for (const piece of handCurve(curve, { looseness, rng })) add(piece, curvePen);
  const labelPen: Pen = { color: theme.graphite, width: theme.labelWidth, opacity: 0.9 };
  handwrite(inset.label, labelPen, looseness, rng, (pts) => add(pts, labelPen));
}
