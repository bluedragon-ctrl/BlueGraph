/**
 * 3D maths: the parallel projection of a scene's box onto the screen, orbit
 * and zoom of the camera, and surfaces z = f(x, y) sampled on a grid and cut
 * to the box.
 *
 * The box is drawn as a cube whatever its ranges ("normalized" coordinates
 * run from -1 to 1 on every axis), so a surface over x from -5 to 5 with z
 * from -1 to 1 still fills the picture.
 */
import { compileWith, type ExpressionError, type Params } from "./expression.js";
import { CAMERA_LIMITS, type Box, type Camera, type SurfaceItem } from "./scene.js";

export type Vec3 = readonly [number, number, number];

/** A projected point: screen x and y in CSS pixels, and depth (larger = nearer to the viewer). */
export type Projected = readonly [number, number, number];

export interface Projection {
  readonly box: Box;
  /** Pixels per normalized unit (half a box side). */
  readonly scale: number;
  /** Unit vectors in normalized coordinates: towards the viewer, screen right and screen up. */
  readonly toViewer: Vec3;
  readonly right: Vec3;
  readonly up: Vec3;
  /** World → normalized coordinates (the box becomes [-1, 1]³). */
  normalize(x: number, y: number, z: number): Vec3;
  /** Normalized coordinates → screen. */
  projectNormalized(p: Vec3): Projected;
  /** World → screen. */
  project(x: number, y: number, z: number): Projected;
}

/** Share of half the shorter side of the picture that a box side takes at zoom 1 (room is left for the numbers). */
const FIT = 0.5;

/** The projection of `box` seen through `camera` onto a `width × height` picture, centred. */
export function createProjection(box: Box, camera: Camera, width: number, height: number): Projection {
  const az = (camera.azimuth * Math.PI) / 180;
  const el = (camera.elevation * Math.PI) / 180;
  const toViewer: Vec3 = [Math.cos(el) * Math.cos(az), Math.cos(el) * Math.sin(az), Math.sin(el)];
  const right: Vec3 = [-Math.sin(az), Math.cos(az), 0];
  const up: Vec3 = [-Math.sin(el) * Math.cos(az), -Math.sin(el) * Math.sin(az), Math.cos(el)];
  const scale = camera.zoom * FIT * Math.min(width, height) * 0.5;
  const cx = width / 2;
  const cy = height / 2;
  const mid = [(box.xMin + box.xMax) / 2, (box.yMin + box.yMax) / 2, (box.zMin + box.zMax) / 2] as const;
  const half = [(box.xMax - box.xMin) / 2, (box.yMax - box.yMin) / 2, (box.zMax - box.zMin) / 2] as const;
  const normalize = (x: number, y: number, z: number): Vec3 => [(x - mid[0]) / half[0], (y - mid[1]) / half[1], (z - mid[2]) / half[2]];
  const projectNormalized = (p: Vec3): Projected => [cx + scale * dot(p, right), cy - scale * dot(p, up), dot(p, toViewer)];
  return {
    box,
    scale,
    toViewer,
    right,
    up,
    normalize,
    projectNormalized,
    project: (x, y, z) => projectNormalized(normalize(x, y, z)),
  };
}

export function dot(a: Vec3, b: Vec3): number {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

export function cross(a: Vec3, b: Vec3): Vec3 {
  return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
}

export function normalizeVector(v: Vec3): Vec3 {
  const l = Math.hypot(v[0], v[1], v[2]);
  return l > 0 ? [v[0] / l, v[1] / l, v[2] / l] : [0, 0, 0];
}

/** Degrees of orbit per pixel of drag. */
export const ORBIT_DEGREES_PER_PIXEL = 0.4;

/**
 * The camera after turning it by `dAzimuth` and `dElevation` degrees. The
 * elevation stops at straight above and straight below; the azimuth stays in
 * [-180, 180).
 */
export function orbitCamera(camera: Camera, dAzimuth: number, dElevation: number): Camera {
  const limit = CAMERA_LIMITS.elevation;
  const elevation = Math.min(limit, Math.max(-limit, camera.elevation + dElevation));
  let azimuth = camera.azimuth + dAzimuth;
  azimuth = ((((azimuth + 180) % 360) + 360) % 360) - 180;
  return { ...camera, azimuth, elevation };
}

/** The camera after zooming by `factor` (> 1 zooms in), within the zoom limits. */
export function zoomCamera(camera: Camera, factor: number): Camera {
  if (!(factor > 0) || !Number.isFinite(factor)) return camera;
  const zoom = Math.min(CAMERA_LIMITS.zoomMax, Math.max(CAMERA_LIMITS.zoomMin, camera.zoom * factor));
  return { ...camera, zoom };
}

/** Compiles z = f(x, y) (it may use parameters); an empty text gets a hint with an example. */
export function compileSurface(source: string, params: Params = {}): { ok: true; f: (x: number, y: number) => number } | { ok: false; error: ExpressionError } {
  if (source.trim() === "") return { ok: false, error: { message: "Type an expression in x and y, for example x^2 - y^2.", start: 0, end: 0 } };
  const c = compileWith(source, ["x", "y"], params);
  return c.ok ? { ok: true, f: (x, y) => c.f(x, y) } : c;
}

/** A surface sampled on a regular grid: z[j * (n + 1) + i] at (xs[i], ys[j]); NaN where undefined. */
export interface SurfaceGrid {
  /** Cells per side. */
  n: number;
  xs: Float64Array;
  ys: Float64Array;
  zs: Float64Array;
}

export type SurfaceGeometry = { ok: true; grid: SurfaceGrid; patches: Vec3[][] } | { ok: false; error: ExpressionError };

/** Cells per side of a sampled surface. */
export const SURFACE_CELLS = 32;

/** Samples z = f(x, y) at (n + 1)² points spread evenly over the box's x and y ranges. */
export function sampleSurface(f: (x: number, y: number) => number, box: Box, n = SURFACE_CELLS): SurfaceGrid {
  const xs = new Float64Array(n + 1);
  const ys = new Float64Array(n + 1);
  for (let i = 0; i <= n; i++) {
    xs[i] = box.xMin + ((box.xMax - box.xMin) * i) / n;
    ys[i] = box.yMin + ((box.yMax - box.yMin) * i) / n;
  }
  const zs = new Float64Array((n + 1) * (n + 1));
  for (let j = 0; j <= n; j++) {
    for (let i = 0; i <= n; i++) {
      const z = f(xs[i]!, ys[j]!);
      zs[j * (n + 1) + i] = Number.isFinite(z) ? z : NaN;
    }
  }
  return { n, xs, ys, zs };
}

/** Halvings that find where a surface stops being defined along a cell side. */
const EDGE_STEPS = 12;

/**
 * The cells of a sampled surface as polygons in world coordinates, cut to
 * the box's z range (a cell may become a smaller polygon, or vanish). Each
 * comes as the corners (x0, y0) (x1, y0) (x1, y1) (x0, y1), counter-clockwise
 * seen from above. A cell with undefined corners is left out, unless `f` is
 * given: then the defined part of it is kept, up to where `f` stops being
 * defined along its sides, so a hemisphere gets a smooth rim.
 */
export function surfacePatches(grid: SurfaceGrid, box: Box, f?: (x: number, y: number) => number): Vec3[][] {
  const { n, xs, ys, zs } = grid;
  const out: Vec3[][] = [];
  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) {
      const at = (di: number, dj: number): Vec3 => [xs[i + di]!, ys[j + dj]!, zs[(j + dj) * (n + 1) + i + di]!];
      let polygon = [at(0, 0), at(1, 0), at(1, 1), at(0, 1)];
      const defined = polygon.filter((p) => !Number.isNaN(p[2])).length;
      if (defined === 0 || (defined < 4 && !f)) continue;
      if (defined < 4) polygon = definedPart(polygon, f!);
      const cut = clipZ(clipZ(polygon, box.zMin, 1), box.zMax, -1);
      if (cut.length >= 3) out.push(cut);
    }
  }
  return out;
}

/** The defined corners of a cell, with the last defined point on each side that leads to an undefined corner. */
function definedPart(corners: Vec3[], f: (x: number, y: number) => number): Vec3[] {
  const out: Vec3[] = [];
  for (let k = 0; k < corners.length; k++) {
    const a = corners[k]!;
    const b = corners[(k + 1) % corners.length]!;
    const aOk = !Number.isNaN(a[2]);
    if (aOk) out.push(a);
    if (aOk === Number.isNaN(b[2])) out.push(aOk ? lastDefined(a, b, f) : lastDefined(b, a, f));
  }
  return out;
}

/** Walks from the defined point `good` towards the undefined `bad` and returns the last defined point found. */
function lastDefined(good: Vec3, bad: Vec3, f: (x: number, y: number) => number): Vec3 {
  let lo: Vec3 = good;
  let hi: readonly [number, number] = [bad[0], bad[1]];
  for (let s = 0; s < EDGE_STEPS; s++) {
    const x = (lo[0] + hi[0]) / 2;
    const y = (lo[1] + hi[1]) / 2;
    const z = f(x, y);
    if (Number.isFinite(z)) lo = [x, y, z];
    else hi = [x, y];
  }
  return lo;
}

/** The part of `polygon` with `side · (z - limit) >= 0` (Sutherland–Hodgman against one plane). */
function clipZ(polygon: Vec3[], limit: number, side: 1 | -1): Vec3[] {
  const out: Vec3[] = [];
  const inside = (p: Vec3) => side * (p[2] - limit) >= 0;
  for (let k = 0; k < polygon.length; k++) {
    const a = polygon[k]!;
    const b = polygon[(k + 1) % polygon.length]!;
    if (inside(a)) out.push(a);
    if (inside(a) !== inside(b)) {
      const t = (limit - a[2]) / (b[2] - a[2]);
      out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, limit]);
    }
  }
  return out;
}

/** The surface of `item` inside `box`, or the error of its expression. */
export function surfaceGeometry(item: SurfaceItem, box: Box, params: Params = {}, n = SURFACE_CELLS): SurfaceGeometry {
  const c = compileSurface(item.expr, params);
  if (!c.ok) return c;
  const grid = sampleSurface(c.f, box, n);
  return { ok: true, grid, patches: surfacePatches(grid, box, c.f) };
}
