/**
 * The clean renderer of 3D scenes: the box with a grid on its back walls,
 * tick numbers and axis names along three of its edges, and the surfaces
 * z = f(x, y) as lit, meshed patches.
 *
 * Patches are painted back to front (painter's algorithm), which is right
 * for one surface and close enough where surfaces cross; where a surface
 * meets a solid, its patches are placed by the solid's front (see
 * `placeAgainstSolids`); the pencil look of
 * step 13 uses a depth buffer. A solid is painted as a whole at its mean
 * depth: its faces that turn towards the viewer (back to front, for a solid
 * of revolution, which may cover parts of itself), then its edges, so solids
 * in front cover the lines of those behind; the letters at the corners come last. Like the 2D renderer it only draws through the
 * structural canvas types, so it runs in the browser, in a worker and in Node,
 * and it is fast enough for every pointer move while orbiting.
 */
import {
  createProjection,
  cross,
  dot,
  normalizeVector,
  sceneParams,
  surfaceGeometry,
  type Box,
  type Params,
  type Projected,
  type Projection,
  type Scene,
  type SurfaceGeometry,
  type SurfaceItem,
  type Vec3,
} from "@bluegraph/core";
import type { VectorContext2DLike } from "@bluegraph/pencil";
import { textStrokes, textWidth } from "./glyphs.js";
import { formatTick, niceStep, tickValues, type TickStep } from "./ticks.js";
import type { CleanRenderResult, CleanTheme, ItemError } from "./render.js";
import { bodyErrors, dashPolyline, frontDepth, splitByDepth, viewSolids, type SolidView } from "./solids3d.js";

/** Height of tick numbers and axis names in CSS pixels. */
const FONT = 10;
const NAME_FONT = 13;
/** Gap between an edge and its numbers, and the length of a tick mark. */
const LABEL_GAP = 7;
const TICK = 4;
/** Smallest distance between labelled ticks along an edge, in pixels. */
const MIN_TICK_SPACING = 28;
/** Width of the mesh lines and their darkness relative to the surface colour. */
const MESH_WIDTH = 0.6;
const MESH_SHADE = 0.62;

type Axis = 0 | 1 | 2;
const AXIS_NAMES = ["x", "y", "z"] as const;

/** A box edge: parallel to `axis`, at the given signs (±1) of the other two normalized coordinates. */
interface Edge {
  axis: Axis;
  /** Normalized coordinates of the ends. */
  from: Vec3;
  to: Vec3;
  /** The two faces it borders, as [axis, sign]. */
  faces: [[Axis, number], [Axis, number]];
}

/** The twelve edges of the box [-1, 1]³. */
const EDGES: Edge[] = (() => {
  const out: Edge[] = [];
  for (const axis of [0, 1, 2] as const) {
    const [b, c] = ([0, 1, 2] as const).filter((a) => a !== axis) as [Axis, Axis];
    for (const sb of [-1, 1]) {
      for (const sc of [-1, 1]) {
        const from = [0, 0, 0];
        const to = [0, 0, 0];
        from[axis] = -1;
        to[axis] = 1;
        from[b] = to[b] = sb;
        from[c] = to[c] = sc;
        out.push({ axis, from: from as unknown as Vec3, to: to as unknown as Vec3, faces: [[b, sb], [c, sc]] });
      }
    }
  }
  return out;
})();

interface Size {
  width: number;
  height: number;
  pixelRatio: number;
}

/** A straight line on the screen. */
export type ScreenLine = readonly [Projected, Projected];

/** A text of the box (tick number or axis name): top-left corner, width and height. */
export interface BoxLabel {
  text: string;
  x: number;
  y: number;
  w: number;
  size: number;
}

/** Where the clean and the pencil look draw the box of a 3D scene. Depths are those of `Projection`. */
export interface BoxLayout {
  projection: Projection;
  /** Lines at the ticks on the three walls at the back. */
  grid: ScreenLine[];
  /** Edges of the box: those behind the surfaces, and those in front of them. */
  back: ScreenLine[];
  front: ScreenLine[];
  /** Short marks across the labelled edges, and the numbers and names beside them. */
  tickMarks: ScreenLine[];
  labels: BoxLabel[];
}

/** The box of `scene` on a `width × height` picture: edges, wall grid, ticks and labels (each part only if the scene shows it). */
export function boxLayout(scene: Scene, width: number, height: number): BoxLayout {
  const p = createProjection(scene.box, scene.camera, width, height);
  const isBack = ([axis, sign]: [Axis, number]) => sign * p.toViewer[axis] < 0;
  const ticks = axisTicks(p);
  const edgeLine = (e: Edge): ScreenLine => [p.projectNormalized(e.from), p.projectNormalized(e.to)];
  const front = EDGES.filter((e) => !isBack(e.faces[0]) && !isBack(e.faces[1]));
  const labelled = scene.axes ? axisLabels(p, { width, height }, ticks, isBack) : { tickMarks: [], labels: [] };
  return {
    projection: p,
    grid: scene.grid ? wallGridLines(p, ticks, isBack) : [],
    back: scene.axes ? EDGES.filter((e) => !front.includes(e)).map(edgeLine) : [],
    front: scene.axes ? front.map(edgeLine) : [],
    ...labelled,
  };
}

/** Draws a 3D scene onto `ctx`; the caller has resolved the theme. */
export function drawScene3D(ctx: VectorContext2DLike, scene: Scene, size: Size, theme: CleanTheme): CleanRenderResult {
  const { width, height, pixelRatio } = size;
  const box = boxLayout(scene, width, height);
  const p = box.projection;
  const params = sceneParams(scene);

  ctx.save();
  ctx.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = "source-over";
  ctx.fillStyle = theme.background;
  ctx.fillRect(0, 0, width, height);
  ctx.lineCap = "round";
  ctx.lineJoin = "round";

  strokeGrid(ctx, box.grid, theme);

  // Edges behind the surfaces, and the outline of the box.
  strokeLines(ctx, box.back, theme.axis, 0.9, 1);

  const errors: ItemError[] = [];
  const patches: Patch[] = [];
  const light = lightDirection(p);
  for (const item of scene.items) {
    if (item.kind !== "surface" || !item.visible) continue;
    const geometry = cachedSurface(item, scene.box, params);
    if (!geometry.ok) {
      errors.push({ id: item.id, error: geometry.error });
      continue;
    }
    const rgb = parseColor(item.color);
    for (const corners of geometry.patches) patches.push(shadePatch(p, light, corners, rgb));
  }
  errors.push(...bodyErrors(scene));
  const solids = viewSolids(scene, p, light, box.labels);
  drawBackToFront(ctx, patches, solids);
  // Letters are placed clear of each other and, where they can be, of other solids; a corner hidden behind another solid has none. So they go on top.
  for (const solid of solids) drawCornerLabels(ctx, solid, theme);

  // Edges in front of the surfaces stay light, so the surface shows through.
  strokeLines(ctx, box.front, theme.axis, 0.7, 0.35);
  drawAxisLabels(ctx, box, theme);
  ctx.restore();
  return { errors };
}

/** Surfaces sampled for recent pictures: orbiting changes only the camera, so they are reused. */
const surfaceCache = new Map<string, SurfaceGeometry>();
const SURFACE_CACHE_SIZE = 16;

export function cachedSurface(item: SurfaceItem, box: Box, params: Params): SurfaceGeometry {
  const key = JSON.stringify([item.expr, box, params]);
  let geometry = surfaceCache.get(key);
  if (geometry) {
    // Most recently used last.
    surfaceCache.delete(key);
  } else {
    geometry = surfaceGeometry(item, box, params);
    if (surfaceCache.size >= SURFACE_CACHE_SIZE) surfaceCache.delete(surfaceCache.keys().next().value!);
  }
  surfaceCache.set(key, geometry);
  return geometry;
}

/** Tick steps per axis, from how long the axis looks on the screen. */
function axisTicks(p: Projection): (TickStep | null)[] {
  const { box } = p;
  const spans = [box.xMax - box.xMin, box.yMax - box.yMin, box.zMax - box.zMin];
  return ([0, 1, 2] as const).map((axis) => {
    const unit: [number, number, number] = [0, 0, 0];
    unit[axis] = 2;
    // On-screen length of a full box side along this axis.
    const pixels = Math.hypot(p.scale * dot(unit, p.right), p.scale * dot(unit, p.up));
    if (pixels < MIN_TICK_SPACING) return null;
    return niceStep((spans[axis]! * MIN_TICK_SPACING) / pixels);
  });
}

/** World range of an axis. */
function range(box: Box, axis: Axis): [number, number] {
  return axis === 0 ? [box.xMin, box.xMax] : axis === 1 ? [box.yMin, box.yMax] : [box.zMin, box.zMax];
}

/** A world value of an axis in normalized coordinates (-1 … 1). */
function toNormalized(box: Box, axis: Axis, value: number): number {
  const [min, max] = range(box, axis);
  return ((value - min) / (max - min)) * 2 - 1;
}

/** Lines at the ticks on the three walls at the back. */
function wallGridLines(p: Projection, ticks: (TickStep | null)[], isBack: (face: [Axis, number]) => boolean): ScreenLine[] {
  const out: ScreenLine[] = [];
  for (const axis of [0, 1, 2] as const) {
    for (const sign of [-1, 1]) {
      if (!isBack([axis, sign])) continue;
      const [b, c] = ([0, 1, 2] as const).filter((a) => a !== axis) as [Axis, Axis];
      // Lines across the wall at the ticks of b (running along c), and the other way round.
      for (const [along, across] of [[b, c], [c, b]] as const) {
        const tick = ticks[along];
        if (!tick) continue;
        const [min, max] = range(p.box, along);
        for (const v of tickValues(min, max, tick.step)) {
          const n = toNormalized(p.box, along, v);
          if (Math.abs(n) > 0.999) continue;
          const a = [0, 0, 0];
          a[axis] = sign;
          a[along] = n;
          const bEnd = [...a];
          a[across] = -1;
          bEnd[across] = 1;
          out.push([p.projectNormalized(a as unknown as Vec3), p.projectNormalized(bEnd as unknown as Vec3)]);
        }
      }
    }
  }
  return out;
}

function strokeGrid(ctx: VectorContext2DLike, lines: ScreenLine[], theme: CleanTheme): void {
  ctx.beginPath();
  for (const [a, b] of lines) line(ctx, a, b);
  ctx.strokeStyle = theme.gridMajor;
  ctx.lineWidth = 0.8;
  ctx.stroke();
}

function line(ctx: VectorContext2DLike, a: Projected, b: Projected): void {
  ctx.moveTo(a[0], a[1]);
  ctx.lineTo(b[0], b[1]);
}

function strokeLines(ctx: VectorContext2DLike, lines: ScreenLine[], color: string, width: number, alpha: number): void {
  if (lines.length === 0) return;
  ctx.beginPath();
  for (const [a, b] of lines) line(ctx, a, b);
  ctx.globalAlpha = alpha;
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.stroke();
  ctx.globalAlpha = 1;
}

interface Patch {
  points: Projected[];
  depth: number;
  fill: string;
  mesh: string;
  /** For a piece of a split patch: which sides (from point k to k + 1) are part of the patch's own outline; the others are hidden. */
  sides?: boolean[];
}

/** Light from the upper left, a little in front; patches facing it are brightest. */
export function lightDirection(p: Projection): Vec3 {
  const { right, up, toViewer } = p;
  return normalizeVector([0.75 * up[0] - 0.35 * right[0] + 0.55 * toViewer[0], 0.75 * up[1] - 0.35 * right[1] + 0.55 * toViewer[1], 0.75 * up[2] - 0.35 * right[2] + 0.55 * toViewer[2]]);
}

/** Projects a patch and works out its colour: lit from the front, the underside paler. */
function shadePatch(p: Projection, light: Vec3, corners: Vec3[], rgb: [number, number, number]): Patch {
  const normalized = corners.map(([x, y, z]) => p.normalize(x, y, z));
  const points = normalized.map((c) => p.projectNormalized(c));
  const depth = points.reduce((sum, q) => sum + q[2], 0) / points.length;
  const normal = normalizeVector(newellNormal(normalized));
  const lambert = Math.abs(dot(normal, light));
  const k = 0.5 + 0.5 * lambert;
  // The normal points to the top of the surface (+z side): seen from below, show the paler underside.
  const below = dot(normal, p.toViewer) < 0;
  const lit = rgb.map((v) => v * k + (below ? (255 - v * k) * 0.45 : 0)) as [number, number, number];
  const mesh = lit.map((v) => v * MESH_SHADE) as [number, number, number];
  return { points, depth, fill: css(lit), mesh: css(mesh) };
}

/** The normal of a (possibly not flat) polygon, by Newell's method. */
export function newellNormal(points: Vec3[]): Vec3 {
  let nx = 0;
  let ny = 0;
  let nz = 0;
  for (let i = 0; i < points.length; i++) {
    const a = points[i]!;
    const b = points[(i + 1) % points.length]!;
    nx += (a[1] - b[1]) * (a[2] + b[2]);
    ny += (a[2] - b[2]) * (a[0] + b[0]);
    nz += (a[0] - b[0]) * (a[1] + b[1]);
  }
  const n: Vec3 = [nx, ny, nz];
  // Degenerate (a line): any normal will do.
  return n[0] === 0 && n[1] === 0 && n[2] === 0 ? cross([1, 0, 0], [0, 1, 0]) : n;
}

/**
 * Paints surface patches and solids back to front: each patch with its mesh
 * lines (which also hide the seams between patches), each solid with its
 * faces and edges.
 */
function drawBackToFront(ctx: VectorContext2DLike, patches: Patch[], solids: SolidView[]): void {
  const layers: ({ depth: number; patch: Patch } | { depth: number; solid: SolidView })[] = [
    ...placeAgainstSolids(patches, solids).map(({ patch, key }) => ({ depth: key, patch })),
    ...solids.map((solid) => ({ depth: solid.depth, solid })),
  ];
  layers.sort((a, b) => a.depth - b.depth);
  const patchStyle = () => {
    ctx.lineWidth = MESH_WIDTH;
    // Plain joins: much cheaper than round ones for thousands of tiny outlines.
    ctx.lineJoin = "miter";
  };
  patchStyle();
  for (const layer of layers) {
    if ("patch" in layer) {
      fillPatch(ctx, layer.patch);
      continue;
    }
    for (const patch of solidPatches(layer.solid)) fillPatch(ctx, patch);
    ctx.lineJoin = "round";
    drawSolidLines(ctx, layer.solid);
    patchStyle();
  }
  ctx.lineJoin = "round";
}

function fillPatch(ctx: VectorContext2DLike, patch: Patch): void {
  ctx.beginPath();
  patch.points.forEach(([x, y], i) => (i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)));
  ctx.closePath();
  ctx.fillStyle = patch.fill;
  ctx.fill();
  const { sides } = patch;
  if (!sides) {
    ctx.strokeStyle = patch.mesh;
    ctx.stroke();
    return;
  }
  // A piece of a split patch: its inner sides in its own colour (that hides the seams), the patch's outline in the mesh colour.
  ctx.strokeStyle = patch.fill;
  ctx.stroke();
  ctx.beginPath();
  sides.forEach((own, k) => {
    if (!own) return;
    const a = patch.points[k]!;
    const b = patch.points[(k + 1) % patch.points.length]!;
    ctx.moveTo(a[0], a[1]);
    ctx.lineTo(b[0], b[1]);
  });
  ctx.strokeStyle = patch.mesh;
  ctx.stroke();
}

/** How often a patch that runs into a solid is split (each time into one piece per corner). */
const SPLITS = 2;

/**
 * Where surface patches go among the solids in the painter's order. Mean
 * depths are not enough where a surface meets a solid: a patch beside a
 * solid can be nearer on average and still lie behind it. So a patch that
 * overlaps a solid on the screen is compared with the solid's front there
 * (the solid is convex), and goes just before or just after the solid. A
 * patch that is partly in front and partly behind is split a few times, so
 * the line where the surface goes into the solid comes out smooth.
 */
function placeAgainstSolids(patches: Patch[], solids: SolidView[]): { patch: Patch; key: number }[] {
  const out: { patch: Patch; key: number }[] = [];
  if (solids.length === 0) {
    for (const patch of patches) out.push({ patch, key: patch.depth });
    return out;
  }
  const bounds = solids.map((solid) => screenBounds(solid.faces.flatMap((f) => f.points)));
  const place = (patch: Patch, level: number): void => {
    const box = screenBounds(patch.points);
    let key = patch.depth;
    for (const [i, solid] of solids.entries()) {
      const b = bounds[i]!;
      if (box.maxX < b.minX || box.minX > b.maxX || box.maxY < b.minY || box.minY > b.maxY) continue;
      let behind = 0;
      let before = 0;
      for (const [x, y, depth] of patch.points) {
        const front = frontDepth(solid.body, x, y);
        if (front === null) continue;
        if (front > depth) behind++;
        else before++;
      }
      if (behind > 0 && before > 0 && level < SPLITS) {
        for (const piece of splitPatch(patch)) place(piece, level + 1);
        return;
      }
      if (behind > before) key = Math.min(key, solid.depth - 1e-6);
      else if (before > 0) key = Math.max(key, solid.depth + 1e-6);
    }
    out.push({ patch, key });
  };
  for (const patch of patches) place(patch, 0);
  return out;
}

function screenBounds(points: readonly Projected[]): { minX: number; maxX: number; minY: number; maxY: number } {
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const [x, y] of points) {
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  }
  return { minX, maxX, minY, maxY };
}

/** A patch cut into one piece per corner (corner, middle of the next side, middle of the patch, middle of the side before); the projection is parallel, so depths interpolate linearly. */
function splitPatch(patch: Patch): Patch[] {
  const { points } = patch;
  const n = points.length;
  const mid = (a: Projected, b: Projected): Projected => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2];
  const centre = points.reduce<Projected>((m, q) => [m[0] + q[0] / n, m[1] + q[1] / n, m[2] + q[2] / n], [0, 0, 0]);
  const own = patch.sides ?? points.map(() => true);
  return points.map((corner, k) => {
    const next = points[(k + 1) % n]!;
    const prev = points[(k + n - 1) % n]!;
    const piece: Projected[] = [corner, mid(corner, next), centre, mid(prev, corner)];
    return {
      points: piece,
      depth: piece.reduce((sum, q) => sum + q[2], 0) / 4,
      fill: patch.fill,
      mesh: patch.mesh,
      sides: [own[k]!, false, false, own[(k + n - 1) % n]!],
    };
  });
}

/** The faces of a solid that turn towards the viewer, lit like surfaces; back to front where the solid is not convex (a convex solid's front faces do not cover each other). */
function solidPatches(view: SolidView): Patch[] {
  const rgb = parseColor(view.item.color);
  const patches = view.faces
    .filter((face) => face.facing > 0)
    .map((face) => {
      const tone = face.darkness.reduce((a, b) => a + b, 0) / face.darkness.length;
      const k = 1 - 0.5 * tone;
      const fill = css(rgb.map((v) => v * k + (255 - v * k) * 0.35 * (1 - tone)) as [number, number, number]);
      const depth = view.convex ? view.depth : face.points.reduce((sum, q) => sum + q[2], 0) / face.points.length;
      return { points: face.points, depth, fill, mesh: fill };
    });
  if (!view.convex) patches.sort((a, b) => a.depth - b.depth);
  return patches;
}

/** Edges and rims of a solid (hidden ones dashed) and the outlines of round ones, in a darker shade of its colour. */
function drawSolidLines(ctx: VectorContext2DLike, view: SolidView): void {
  const rgb = parseColor(view.item.color).map((v) => v * 0.55) as [number, number, number];
  ctx.strokeStyle = css(rgb);
  ctx.lineWidth = 1.3;
  ctx.beginPath();
  for (const run of view.runs) if (run.visible) polyline(ctx, run.points);
  for (const line of view.silhouettes) polyline(ctx, line);
  ctx.stroke();
  ctx.globalAlpha = 0.7;
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (const run of view.runs) {
    if (run.visible) continue;
    for (const dash of dashPolyline(run.points)) polyline(ctx, dash);
  }
  ctx.stroke();
  ctx.globalAlpha = 1;
  drawMarks(ctx, view);
}

/** Length of the long dash, the gaps and the dot of the axis line (dash-dot, as in technical drawing). */
export const AXIS_DASH = [14, 3, 1, 3] as const;

/** A polyline cut into the dashes and dots of an axis line. */
export function dashDotPolyline(points: readonly (readonly number[])[]): [number, number][][] {
  const [long, gap, dot] = AXIS_DASH;
  // A dash-dot is a dash of `long`, then a dot: a dash of `dot` with gaps either side.
  const out: [number, number][][] = [];
  const pieces = dashPolyline(points, long + gap + dot, gap);
  for (const piece of pieces) {
    // Each piece of length long + gap + dot is split into the long dash and the dot.
    const dashes = dashPolyline(piece, long, gap);
    out.push(...dashes);
  }
  return out;
}

/** The generating curve of a solid of revolution (graphite, firm where seen, dashed behind the solid) and its axis (dash-dot, dashed inside). */
function drawMarks(ctx: VectorContext2DLike, view: SolidView): void {
  if (view.marks.length === 0) return;
  const ink = "rgb(56, 56, 60)";
  for (const mark of view.marks) {
    const runs = splitByDepth(view.body, mark.points);
    const curve = mark.kind === "curve";
    ctx.strokeStyle = ink;
    ctx.lineWidth = curve ? 1.8 : 0.9;
    ctx.beginPath();
    for (const run of runs) {
      if (!run.visible) continue;
      if (curve) polyline(ctx, run.points);
      else for (const dash of dashDotPolyline(run.points)) polyline(ctx, dash);
    }
    ctx.stroke();
    ctx.globalAlpha = 0.6;
    ctx.lineWidth = curve ? 1.2 : 0.8;
    ctx.beginPath();
    for (const run of runs) {
      if (run.visible) continue;
      for (const dash of dashPolyline(run.points)) polyline(ctx, dash);
    }
    ctx.stroke();
    ctx.globalAlpha = 1;
  }
}

function polyline(ctx: VectorContext2DLike, points: readonly (readonly number[])[]): void {
  points.forEach((q, i) => (i === 0 ? ctx.moveTo(q[0]!, q[1]!) : ctx.lineTo(q[0]!, q[1]!)));
}

/** The letters at the corners of a solid, in the stroke font. */
function drawCornerLabels(ctx: VectorContext2DLike, view: SolidView, theme: CleanTheme): void {
  const { labels } = view;
  if (labels.length === 0) return;
  ctx.beginPath();
  for (const label of labels) for (const stroke of textStrokes(label.text, label.x, label.y, label.size)) polyline(ctx, stroke);
  ctx.strokeStyle = theme.background;
  ctx.lineWidth = 4;
  ctx.stroke();
  ctx.strokeStyle = theme.text;
  ctx.lineWidth = 1.3;
  ctx.stroke();
}

/** Whether two labels come closer than `gap` pixels. */
function overlaps(a: BoxLabel, b: BoxLabel, gap = 8): boolean {
  return a.x < b.x + b.w + gap && b.x < a.x + a.w + gap && a.y < b.y + b.size + gap && b.y < a.y + a.size + gap;
}

/**
 * Tick marks, numbers and the axis name along one edge per axis: for x and
 * y the lowest edge of the outline, for z the leftmost one, unless it meets
 * an x or y edge that looks upright (the box seen nearly along that axis):
 * then the numbers would run into each other, so z goes to another edge.
 * Numbers sit outside the box, away from its middle.
 */
function axisLabels(p: Projection, size: { width: number; height: number }, ticks: (TickStep | null)[], isBack: (face: [Axis, number]) => boolean): { tickMarks: ScreenLine[]; labels: BoxLabel[] } {
  const centre = p.projectNormalized([0, 0, 0]);
  const outline = EDGES.filter((e) => isBack(e.faces[0]) !== isBack(e.faces[1]));
  const mid = (e: Edge) => {
    const a = p.projectNormalized(e.from);
    const b = p.projectNormalized(e.to);
    return [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2] as const;
  };
  const lowest = (edges: Edge[]) => edges.reduce<Edge | null>((best, e) => (!best || mid(e)[1] > mid(best)[1] ? e : best), null);
  const leftmost = (edges: Edge[]) => edges.reduce<Edge | null>((best, e) => (!best || mid(e)[0] < mid(best)[0] ? e : best), null);
  const xEdge = lowest(outline.filter((e) => e.axis === 0));
  const yEdge = lowest(outline.filter((e) => e.axis === 1));
  const zEdges = outline.filter((e) => e.axis === 2);
  const touches = (e: Edge, other: Edge) => [e.from, e.to].some((c) => [other.from, other.to].some((d) => c.every((v, i) => v === d[i])));
  /** An x or y edge that looks nearly upright (within 30°) would put its numbers in line with those of a z edge it touches. */
  const upright = (e: Edge) => {
    const a = p.projectNormalized(e.from);
    const b = p.projectNormalized(e.to);
    return Math.abs(b[0] - a[0]) < 0.5 * Math.hypot(b[0] - a[0], b[1] - a[1]);
  };
  const stacks = (e: Edge, other: Edge | null) => other !== null && upright(other) && touches(e, other);
  const zEdge = leftmost(zEdges.filter((e) => !stacks(e, xEdge) && !stacks(e, yEdge))) ?? leftmost(zEdges);

  const texts: BoxLabel[] = [];
  const tickMarks: ScreenLine[] = [];
  for (const [axis, edge] of [[0, xEdge], [1, yEdge], [2, zEdge]] as const) {
    const tick = ticks[axis];
    if (!tick || !edge) continue;
    const a = p.projectNormalized(edge.from);
    const b = p.projectNormalized(edge.to);
    const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (length < 1) continue;
    const dir = [(b[0] - a[0]) / length, (b[1] - a[1]) / length] as const;
    // Perpendicular to the edge on the screen, pointing away from the middle of the box.
    let out = [-dir[1], dir[0]] as const;
    const m = mid(edge);
    if (out[0] * (m[0] - centre[0]) + out[1] * (m[1] - centre[1]) < 0) out = [-out[0], -out[1]];

    const [min, max] = range(p.box, axis);
    let reach = 0;
    for (const v of tickValues(min, max, tick.step)) {
      const t = (toNormalized(p.box, axis, v) + 1) / 2;
      const at = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t] as const;
      tickMarks.push([[at[0], at[1], 0], [at[0] + out[0] * TICK, at[1] + out[1] * TICK, 0]]);
      const text = formatTick(v, tick);
      const placed = placeOutside(text, FONT, at, out, LABEL_GAP);
      reach = Math.max(reach, placed.reach);
      // Where two edges meet, their end numbers could collide: the first one placed stays.
      if (!texts.some((other) => overlaps(other, placed.label))) texts.push(placed.label);
    }
    // The name stays inside the picture, even if it has to come closer to the numbers.
    const name = placeOutside(AXIS_NAMES[axis], NAME_FONT, m, out, LABEL_GAP + reach + 6).label;
    name.x = Math.min(size.width - name.w - 2, Math.max(2, name.x));
    name.y = Math.min(size.height - name.size - 2, Math.max(2, name.y));
    texts.push(name);
  }
  return { tickMarks, labels: texts };
}

/** Draws the tick marks and the numbers and names of `box`. */
function drawAxisLabels(ctx: VectorContext2DLike, box: BoxLayout, theme: CleanTheme): void {
  ctx.beginPath();
  for (const [a, b] of box.tickMarks) line(ctx, a, b);
  ctx.strokeStyle = theme.axis;
  ctx.lineWidth = 1;
  ctx.stroke();

  ctx.beginPath();
  for (const label of box.labels) {
    for (const stroke of textStrokes(label.text, label.x, label.y, label.size)) {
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

/**
 * A text placed beyond `at` in the direction `out`, `gap` pixels from it
 * (measured to the nearest side of the text). `reach` is how far the text
 * extends along `out`.
 */
export function placeOutside(text: string, size: number, at: readonly [number, number], out: readonly [number, number], gap: number): { label: BoxLabel; reach: number } {
  const w = textWidth(text) * size;
  const extent = Math.abs(out[0]) * (w / 2) + Math.abs(out[1]) * (size / 2);
  const cx = at[0] + out[0] * (gap + extent);
  const cy = at[1] + out[1] * (gap + extent);
  return { label: { text, x: cx - w / 2, y: cy - size / 2, w, size }, reach: 2 * extent };
}

function parseColor(hex: string): [number, number, number] {
  const n = Number.parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function css([r, g, b]: [number, number, number]): string {
  return `rgb(${Math.round(r)}, ${Math.round(g)}, ${Math.round(b)})`;
}
