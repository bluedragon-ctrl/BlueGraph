/**
 * What the clean and the pencil look share about sections: where they are
 * on the screen.
 *
 * - A plane cut belongs to its solid: the clean look draws it in that
 *   solid's layer, right after the solid, as if the solid were glass (the
 *   section shows through its front; its outline is firm on the faces in
 *   front and dashed on those behind). The pencil look hatches it where
 *   nothing but its own solid is in front.
 * - A conic section belongs to its double cone in the same way; its plane
 *   is a translucent sheet (clean) or an outline (pencil), and the curve is
 *   also drawn in 2D in a small figure beside the picture (`inset`).
 * - A slice of a surface has no solid: its curves lie on the surface and
 *   are drawn over everything, dashed where something hides them.
 */
import {
  conicGeometry,
  cutPlane,
  cutTargetMesh,
  planeInBox,
  planeSection,
  resolveConic,
  sceneParams,
  sectionFieldErrors,
  sliceGeometry,
  type Box,
  type ConicType,
  type ExpressionError,
  type Params,
  type SliceSection,
  type Projected,
  type Projection,
  type Scene,
  type SectionItem,
  type Vec2,
  type Vec3,
} from "@bluegraph/core";
import { placeOutside, type BoxLabel, type BoxLayout } from "./render3d.js";
import type { SolidView } from "./solids3d.js";

/** The 2D figure of a conic beside the picture: its frame, axes and curve, and the curve's name under it. */
export interface Inset {
  /** Top-left corner and size of the square, in CSS pixels. */
  x: number;
  y: number;
  size: number;
  /** The axes of the plane's coordinates (through where the plane meets the cone's axis). */
  axes: [Vec2, Vec2][];
  curves: Vec2[][];
  /** The shaded inside of the curve. */
  regions: Vec2[][];
  label: BoxLabel;
}

export interface SectionView {
  item: SectionItem;
  /** The solid it is drawn with (a cut's solid, a conic's cone), or null. */
  host: SolidView | null;
  /** The shaded part, as screen polygons (even–odd rule). */
  regions: Projected[][];
  /** Its lines: the outline of a cut or a conic, the traces and contour lines of a slice. */
  lines: Projected[][];
  /** The cutting planes inside the box, as convex screen polygons. */
  planes: Projected[][];
  /** Points marked on the plane (a cut through three points). */
  points: Projected[];
  inset: Inset | null;
}

/** The sections of a scene that cannot be drawn, with the reason. */
export function sectionErrors(scene: Scene): { id: string; error: ExpressionError }[] {
  const params = sceneParams(scene);
  return scene.items.flatMap((item) => {
    if (item.kind !== "section" || !item.visible) return [];
    const problem = sectionFieldErrors(item, params, scene.items)[0];
    return problem ? [{ id: item.id, error: problem.error }] : [];
  });
}

/**
 * The visible sections of a scene that can be drawn, seen through the box
 * layout's projection. `solids` are the scene's solid views (see
 * `viewSolids`); a section is drawn with its host among them.
 */
export function viewSections(scene: Scene, box: BoxLayout, solids: readonly SolidView[], size: { width: number; height: number }): SectionView[] {
  const p = box.projection;
  const params = sceneParams(scene);
  const screen = (line: readonly Vec3[]): Projected[] => line.map(([x, y, z]) => p.project(x, y, z));
  const insets: Inset[] = [];
  const out: SectionView[] = [];
  for (const item of scene.items) {
    if (item.kind !== "section" || !item.visible) continue;
    if (sectionFieldErrors(item, params, scene.items).length > 0) continue;
    const base = { item, regions: [] as Projected[][], lines: [] as Projected[][], planes: [] as Projected[][], points: [] as Projected[], inset: null };
    if (item.shape === "cut") {
      const host = solids.find((s) => s.item.id === item.of) ?? null;
      const target = scene.items.find((i) => i.id === item.of);
      const mesh = host?.mesh ?? (target && (target.kind === "solid" || target.kind === "revolution") ? cutTargetMesh(target, scene.box, params) : null);
      const plane = cutPlane(item, params);
      if (!mesh || !plane.ok) continue;
      const loops = planeSection(mesh, plane.plane).map(screen);
      const inBox = (q: readonly number[]) => q[0]! >= scene.box.xMin && q[0]! <= scene.box.xMax && q[1]! >= scene.box.yMin && q[1]! <= scene.box.yMax && q[2]! >= scene.box.zMin && q[2]! <= scene.box.zMax;
      const points = (item.points ?? []).filter(inBox).map(([x, y, z]) => p.project(x, y, z));
      out.push({ ...base, host, regions: loops, lines: loops.map((l) => [...l, l[0]!]), points });
      continue;
    }
    if (item.shape === "slice") {
      const surface = scene.items.find((i) => i.id === item.of);
      if (!surface || surface.kind !== "surface") continue;
      const g = cachedSlice(item, surface.expr, scene.box, params);
      if (!g.ok) continue;
      out.push({
        ...base,
        host: null,
        lines: g.slice.slices.flatMap((s) => s.curves.map(screen)),
        planes: item.plane ? g.slice.slices.flatMap((s) => (s.plane ? [screen(s.plane)] : [])) : [],
      });
      continue;
    }
    const resolved = resolveConic(item, params);
    if (!resolved.ok) continue;
    const g = conicGeometry(resolved.conic);
    const host = solids.find((s) => s.item.id === item.id) ?? null;
    const plane = item.plane ? planeInBox(g.plane, scene.box) : [];
    const view: SectionView = {
      ...base,
      host,
      regions: g.regions.map(clipToBox(scene.box)).filter((r) => r.length >= 3).map(screen),
      lines: g.curves.flatMap((line) => clipLineToBox(line, scene.box)).map(screen),
      planes: plane.length >= 3 ? [screen(plane)] : [],
    };
    if (item.inset && g.curves2d.some((c) => c.length >= 2)) {
      view.inset = conicInset(g.curves2d, g.regions2d, g.type, box, size, insets);
      if (view.inset) insets.push(view.inset);
    }
    out.push(view);
  }
  return out;
}

/** Slices worked out for recent pictures: orbiting changes only the camera, so they are reused. */
const sliceCache = new Map<string, ReturnType<typeof sliceGeometry>>();
const SLICE_CACHE_SIZE = 16;

function cachedSlice(item: SliceSection, expr: string, box: Box, params: Params): ReturnType<typeof sliceGeometry> {
  const key = JSON.stringify([item.axis, item.at, expr, box, params]);
  let entry = sliceCache.get(key);
  if (entry) sliceCache.delete(key);
  else {
    entry = sliceGeometry(item, expr, box, params);
    if (sliceCache.size >= SLICE_CACHE_SIZE) sliceCache.delete(sliceCache.keys().next().value!);
  }
  sliceCache.set(key, entry);
  return entry;
}

/** A polygon on a plane cut to the box (convex walls, so one polygon). */
function clipToBox(box: Scene["box"]) {
  return (polygon: Vec3[]): Vec3[] => {
    let out = polygon;
    const lo = [box.xMin, box.yMin, box.zMin];
    const hi = [box.xMax, box.yMax, box.zMax];
    for (const axis of [0, 1, 2] as const) {
      for (const [limit, sign] of [[lo[axis]!, 1], [hi[axis]!, -1]] as const) {
        const side = (q: Vec3) => sign * (q[axis] - limit);
        const next: Vec3[] = [];
        for (let k = 0; k < out.length; k++) {
          const prev = out[(k + out.length - 1) % out.length]!;
          const cur = out[k]!;
          if (side(cur) >= 0 !== side(prev) >= 0) {
            const t = side(prev) / (side(prev) - side(cur));
            next.push([prev[0] + (cur[0] - prev[0]) * t, prev[1] + (cur[1] - prev[1]) * t, prev[2] + (cur[2] - prev[2]) * t]);
          }
          if (side(cur) >= 0) next.push(cur);
        }
        out = next;
        if (out.length < 3) return [];
      }
    }
    return out;
  };
}

/** The parts of a polyline inside the box. */
function clipLineToBox(line: Vec3[], box: Scene["box"]): Vec3[][] {
  const inside = (q: Vec3) => q[0] >= box.xMin && q[0] <= box.xMax && q[1] >= box.yMin && q[1] <= box.yMax && q[2] >= box.zMin && q[2] <= box.zMax;
  if (line.every(inside)) return [line];
  const out: Vec3[][] = [];
  let current: Vec3[] = [];
  for (const q of line) {
    if (inside(q)) current.push(q);
    else {
      if (current.length >= 2) out.push(current);
      current = [];
    }
  }
  if (current.length >= 2) out.push(current);
  return out;
}

/** Room between the inset and the edge of the picture, and inside the inset around the figure. */
const INSET_MARGIN = 10;
const INSET_PAD = 10;
/** Height of the curve's name. */
export const INSET_FONT = 13;

/**
 * The 2D figure of a conic: its curve in the plane's coordinates (s along
 * the plane uphill, w along y), the same scale both ways, in a square in the
 * corner of the picture that covers least of the box and its labels (and
 * other insets).
 */
function conicInset(curves2d: Vec2[][], regions2d: Vec2[][], type: ConicType, box: BoxLayout, size: { width: number; height: number }, others: readonly Inset[]): Inset | null {
  const side = Math.round(Math.max(90, Math.min(180, 0.28 * Math.min(size.width, size.height))));
  if (side + 2 * INSET_MARGIN > Math.min(size.width, size.height)) return null;
  const corners: [number, number][] = [
    [size.width - side - INSET_MARGIN, INSET_MARGIN],
    [INSET_MARGIN, INSET_MARGIN],
    [size.width - side - INSET_MARGIN, size.height - side - INSET_MARGIN],
    [INSET_MARGIN, size.height - side - INSET_MARGIN],
  ];
  // How much of a square the box (its outline), its labels and other insets cover, by sampling.
  const outline = hull([...box.back, ...box.front, ...box.grid].flatMap(([a, b]) => [[a[0], a[1]] as Vec2, [b[0], b[1]] as Vec2]));
  const covered = ([x0, y0]: [number, number]) => {
    let n = 0;
    for (let i = 0; i < 10; i++) {
      for (let j = 0; j < 10; j++) {
        const x = x0 + ((i + 0.5) * side) / 10;
        const y = y0 + ((j + 0.5) * side) / 10;
        if (outline.length >= 3 && insideConvex(outline, [x, y])) n++;
        if (box.labels.some((l) => x >= l.x - 4 && x <= l.x + l.w + 4 && y >= l.y - 4 && y <= l.y + l.size + 4)) n += 3;
        if (others.some((o) => x >= o.x && x <= o.x + o.size && y >= o.y && y <= o.y + o.size)) n += 100;
      }
    }
    return n;
  };
  const [x, y] = corners.reduce((best, c) => (covered(c) < covered(best) ? c : best));

  // Fit the curve (and the origin) into the square above the name.
  const all = curves2d.flat();
  let [minS, maxS, minW, maxW] = [0, 0, 0, 0];
  for (const [s, w] of all) {
    minS = Math.min(minS, s);
    maxS = Math.max(maxS, s);
    minW = Math.min(minW, w);
    maxW = Math.max(maxW, w);
  }
  const area = { x: x + INSET_PAD, y: y + INSET_PAD, w: side - 2 * INSET_PAD, h: side - 2 * INSET_PAD - INSET_FONT - 4 };
  const spanS = Math.max(maxS - minS, 1e-9);
  const spanW = Math.max(maxW - minW, 1e-9);
  const scale = Math.min(area.w / spanS, area.h / spanW);
  const ox = area.x + (area.w - spanS * scale) / 2 - minS * scale;
  const oy = area.y + (area.h - spanW * scale) / 2 + maxW * scale;
  const toScreen = ([s, w]: Vec2): Vec2 => [ox + s * scale, oy - w * scale];
  const origin = toScreen([0, 0]);
  const axes: [Vec2, Vec2][] = [
    [[area.x - 4, origin[1]], [area.x + area.w + 4, origin[1]]],
    [[origin[0], area.y - 4], [origin[0], area.y + area.h + 4]],
  ];
  const label = placeOutside(type, INSET_FONT, [x + side / 2, y + side - INSET_PAD - INSET_FONT / 2 - 2], [0, 0], 0).label;
  return { x, y, size: side, axes, curves: curves2d.map((c) => c.map(toScreen)), regions: regions2d.map((r) => r.map(toScreen)), label };
}

/** The convex hull of points (counter-clockwise on the screen's y-down axes). */
function hull(points: Vec2[]): Vec2[] {
  const sorted = points.slice().sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  if (sorted.length < 3) return sorted;
  const turn = (o: Vec2, a: Vec2, b: Vec2) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lower: Vec2[] = [];
  for (const q of sorted) {
    while (lower.length >= 2 && turn(lower[lower.length - 2]!, lower[lower.length - 1]!, q) <= 0) lower.pop();
    lower.push(q);
  }
  const upper: Vec2[] = [];
  for (const q of sorted.reverse()) {
    while (upper.length >= 2 && turn(upper[upper.length - 2]!, upper[upper.length - 1]!, q) <= 0) upper.pop();
    upper.push(q);
  }
  return [...lower.slice(0, -1), ...upper.slice(0, -1)];
}

function insideConvex(polygon: Vec2[], q: Vec2): boolean {
  let sign = 0;
  for (let k = 0; k < polygon.length; k++) {
    const a = polygon[k]!;
    const b = polygon[(k + 1) % polygon.length]!;
    const c = (b[0] - a[0]) * (q[1] - a[1]) - (b[1] - a[1]) * (q[0] - a[0]);
    if (c === 0) continue;
    if (sign === 0) sign = Math.sign(c);
    else if (Math.sign(c) !== sign) return false;
  }
  return true;
}

/** The depth of a plane on the screen as a function of the screen point (the projection is parallel, so it is linear), from three of its points. */
export function planeDepth(points: readonly Projected[]): ((x: number, y: number) => number) | null {
  let best: [Projected, Projected, Projected] | null = null;
  let bestArea = 0;
  const n = points.length;
  // A few well-spread triples are enough.
  const step = Math.max(1, Math.floor(n / 12));
  for (let i = 0; i < n; i += step) {
    for (let j = i + 1; j < n; j += step) {
      for (let k = j + 1; k < n; k += step) {
        const [a, b, c] = [points[i]!, points[j]!, points[k]!];
        const area = Math.abs((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]));
        if (area > bestArea) {
          bestArea = area;
          best = [a, b, c];
        }
      }
    }
  }
  if (!best || bestArea < 1e-6) return null;
  const [a, b, c] = best;
  const det = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
  const gx = ((b[2] - a[2]) * (c[1] - a[1]) - (c[2] - a[2]) * (b[1] - a[1])) / det;
  const gy = ((c[2] - a[2]) * (b[0] - a[0]) - (b[2] - a[2]) * (c[0] - a[0])) / det;
  return (x, y) => a[2] + gx * (x - a[0]) + gy * (y - a[1]);
}
