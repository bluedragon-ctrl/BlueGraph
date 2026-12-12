/**
 * Solids of revolution: the region between the graph of y = f(x) and the
 * x-axis, for x from `from` to `to`, turned once around the x-axis or the
 * y-axis.
 *
 * The solid is described by its profile: a closed polygon in the half-plane
 * of (r, h), where h runs along the axis and r is the distance from it.
 * Around the x-axis a point (x, y) of the region has h = x and r = |y|;
 * around the y-axis h = y and r = |x|. Turning the profile around the axis
 * gives a mesh like those of the basic solids (see solids.ts): faces
 * counter-clockwise seen from outside, with exact normals where the profile
 * turns smoothly, and rims (creases) where it has a corner. Unlike the basic
 * solids it need not be convex (a vase, a bowl, a ring), so the renderers
 * decide what is hidden by depth, not by which faces turn away.
 */
import { compileFunction, evaluateConstant, type ExpressionError, type Params } from "./expression.js";
import { dot, normalizeVector, type Vec3 } from "./space.js";
import type { Box, RevolutionItem } from "./scene.js";
import type { SolidFace, SolidMesh } from "./solids.js";

/** Which text of a solid of revolution an error is in. */
export type RevolutionField = "expr" | "from" | "to";

/** Samples of the generating curve, and segments around the axis. */
const SAMPLES = 64;
const ROUND = 48;
/** The profile turns smoothly at a point (one normal, no rim) when its direction changes by less than this. */
const SMOOTH_TURN = (30 * Math.PI) / 180;

/** A point of the profile: distance from the axis and position along it. */
export type ProfilePoint = readonly [r: number, h: number];

/** The axis frame: points are h·axis + r(cos θ·e1 + sin θ·e2), with (e1, e2, axis) right-handed, and θ = 0 in the half of the xy-plane where the curve's x (or y) is positive. */
export interface AxisFrame {
  axis: Vec3;
  e1: Vec3;
  e2: Vec3;
}

export const AXIS_FRAMES: Record<RevolutionItem["axis"], AxisFrame> = {
  x: { axis: [1, 0, 0], e1: [0, 1, 0], e2: [0, 0, 1] },
  y: { axis: [0, 1, 0], e1: [1, 0, 0], e2: [0, 0, -1] },
};

export interface RevolutionShape {
  /** The closed profile (the last point joins the first). */
  profile: ProfilePoint[];
  /** Per profile point: whether the profile turns smoothly there. */
  smooth: boolean[];
  frame: AxisFrame;
  /** The generating curve y = f(x) in the xy-plane (z = 0), on the surface of the solid. */
  curve: Vec3[];
  /** The axis of rotation a little beyond both ends of the solid. */
  axisLine: [Vec3, Vec3];
  /** The x-range, as numbers. */
  from: number;
  to: number;
}

export type RevolutionGeometry = { ok: true; shape: RevolutionShape; mesh: SolidMesh } | { ok: false; field: RevolutionField; error: ExpressionError };

/**
 * The problems with the texts of a solid of revolution (empty texts count),
 * in field order; when all can be read, the problem with their values if
 * there is one (a range that ends before it starts, a range across x = 0
 * around the y-axis, f not defined on the whole range).
 */
export function revolutionFieldErrors(item: RevolutionItem, params: Params = {}): { field: RevolutionField; source: string; error: ExpressionError }[] {
  const out: { field: RevolutionField; source: string; error: ExpressionError }[] = [];
  const f = compileFunction(item.expr, params);
  if (!f.ok) out.push({ field: "expr", source: item.expr, error: f.error });
  for (const field of ["from", "to"] as const) {
    const r = evaluateConstant(item[field], params);
    if (!r.ok) out.push({ field, source: item[field], error: r.error });
  }
  if (out.length > 0) return out;
  const shape = revolutionShape(item, params);
  return shape.ok ? [] : [{ field: shape.field, source: item[shape.field], error: shape.error }];
}

type Problem = { ok: false; field: RevolutionField; error: ExpressionError };

/** Reads the texts of a solid of revolution: f and the x-range, or the first problem (including an empty range and, around the y-axis, a range across 0). */
function readItem(item: RevolutionItem, params: Params): { ok: true; f: (x: number) => number; a: number; b: number } | Problem {
  const f = compileFunction(item.expr, params);
  if (!f.ok) return { ok: false, field: "expr", error: f.error };
  const a = evaluateConstant(item.from, params);
  if (!a.ok) return { ok: false, field: "from", error: a.error };
  const b = evaluateConstant(item.to, params);
  if (!b.ok) return { ok: false, field: "to", error: b.error };
  const whole = (source: string) => ({ start: 0, end: source.length });
  if (!Number.isFinite(a.value)) return { ok: false, field: "from", error: { message: "The start of the range is not a number.", ...whole(item.from) } };
  if (!Number.isFinite(b.value)) return { ok: false, field: "to", error: { message: "The end of the range is not a number.", ...whole(item.to) } };
  if (!(a.value < b.value)) return { ok: false, field: "to", error: { message: `The range must end after it starts (x from ${fmt(a.value)} to ${fmt(b.value)}).`, ...whole(item.to) } };
  if (item.axis === "y" && a.value < 0 && b.value > 0) {
    return { ok: false, field: "from", error: { message: "Around the y-axis the range must stay on one side of x = 0 (for example from 0 to 2).", ...whole(item.from) } };
  }
  return { ok: true, f: f.f, a: a.value, b: b.value };
}

const fmt = (v: number) => String(Math.round(v * 1000) / 1000);

/** The profile, generating curve and mesh of a solid of revolution, or the problem with its texts or its values. */
export function revolutionGeometry(item: RevolutionItem, params: Params = {}): RevolutionGeometry {
  const shape = revolutionShape(item, params);
  return shape.ok ? { ok: true, shape: shape.shape, mesh: revolutionMesh(shape.shape) } : shape;
}

/** The profile and generating curve of a solid of revolution (no mesh), or the problem with its texts or its values. */
export function revolutionShape(item: RevolutionItem, params: Params = {}): { ok: true; shape: RevolutionShape } | Problem {
  const read = readItem(item, params);
  if (!read.ok) return read;
  const { f, a, b } = read;
  const xs = Array.from({ length: SAMPLES + 1 }, (_, i) => a + ((b - a) * i) / SAMPLES);
  const ys = xs.map(f);
  const bad = ys.findIndex((y) => !Number.isFinite(y));
  if (bad >= 0) {
    return {
      ok: false,
      field: "expr",
      error: { message: `f is not defined everywhere from x = ${fmt(a)} to x = ${fmt(b)} (not at x = ${fmt(xs[bad]!)}).`, start: 0, end: item.expr.length },
    };
  }
  const frame = AXIS_FRAMES[item.axis];
  // Around the x-axis: h = x, r = |y|, closed along the axis. Around the y-axis: h = y, r = |x|, closed along y = 0.
  const curvePoints: ProfilePoint[] = xs.map((x, i) => (item.axis === "x" ? [Math.abs(ys[i]!), x] : [Math.abs(x), ys[i]!]));
  const ends: [ProfilePoint, ProfilePoint] = item.axis === "x" ? [[0, a], [0, b]] : [[Math.abs(a), 0], [Math.abs(b), 0]];
  const profile = dedupe([ends[0], ...curvePoints, ends[1]]);
  const shape: RevolutionShape = {
    profile,
    smooth: smoothness(profile),
    frame,
    curve: xs.map((x, i) => [x, ys[i]!, 0]),
    axisLine: axisLine(profile, frame),
    from: a,
    to: b,
  };
  return { ok: true, shape };
}

/** Drops points equal to the one before (cyclically), so no edge has length 0. */
function dedupe(points: ProfilePoint[]): ProfilePoint[] {
  const span = Math.max(1e-12, ...points.map(([r, h]) => Math.max(Math.abs(r), Math.abs(h))));
  const same = (p: ProfilePoint, q: ProfilePoint) => Math.abs(p[0] - q[0]) <= 1e-12 * span && Math.abs(p[1] - q[1]) <= 1e-12 * span;
  const out = points.filter((p, i) => i === 0 || !same(p, points[i - 1]!));
  while (out.length > 1 && same(out[0]!, out[out.length - 1]!)) out.pop();
  return out;
}

/** Whether the profile turns by less than `SMOOTH_TURN` at each point. */
function smoothness(profile: ProfilePoint[]): boolean[] {
  const n = profile.length;
  return profile.map((p, k) => {
    const prev = profile[(k + n - 1) % n]!;
    const next = profile[(k + 1) % n]!;
    const u = [p[0] - prev[0], p[1] - prev[1]];
    const v = [next[0] - p[0], next[1] - p[1]];
    const turn = Math.atan2(u[0]! * v[1]! - u[1]! * v[0]!, u[0]! * v[0]! + u[1]! * v[1]!);
    return Math.abs(turn) < SMOOTH_TURN;
  });
}

/** A point of the solid. */
function pointAt(frame: AxisFrame, r: number, h: number, theta: number): Vec3 {
  const c = Math.cos(theta);
  const s = Math.sin(theta);
  const { axis, e1, e2 } = frame;
  return [h * axis[0] + r * (c * e1[0] + s * e2[0]), h * axis[1] + r * (c * e1[1] + s * e2[1]), h * axis[2] + r * (c * e1[2] + s * e2[2])];
}

/** A normal (nr, nh) of the profile turned to angle θ. */
function normalAt(frame: AxisFrame, nr: number, nh: number, theta: number): Vec3 {
  return normalizeVector(pointAt(frame, nr, nh, theta));
}

function axisLine(profile: ProfilePoint[], frame: AxisFrame): [Vec3, Vec3] {
  const hs = profile.map(([, h]) => h);
  const lo = Math.min(...hs, 0);
  const hi = Math.max(...hs, 0);
  const pad = Math.max(0.15 * (hi - lo), 0.5);
  return [pointAt(frame, 0, lo - pad, 0), pointAt(frame, 0, hi + pad, 0)];
}

/** Whether a point (r, h) is inside the profile (even–odd rule). */
export function insideProfile(profile: readonly ProfilePoint[], r: number, h: number): boolean {
  let inside = false;
  for (let i = 0, j = profile.length - 1; i < profile.length; j = i++) {
    const [ri, hi] = profile[i]!;
    const [rj, hj] = profile[j]!;
    if (hi > h !== hj > h && r < ((rj - ri) * (h - hi)) / (hj - hi) + ri) inside = !inside;
  }
  return inside;
}

/** The outward unit normal (nr, nh) of each profile edge (from point k to point k + 1). */
function edgeNormals(profile: ProfilePoint[]): [number, number][] {
  const n = profile.length;
  const span = Math.max(...profile.map(([r, h]) => Math.max(Math.abs(r), Math.abs(h))), 1e-9);
  return profile.map((p, k) => {
    const q = profile[(k + 1) % n]!;
    const dr = q[0] - p[0];
    const dh = q[1] - p[1];
    const length = Math.hypot(dr, dh) || 1;
    // The right-hand normal; flipped if a point just beyond it is inside.
    let normal: [number, number] = [dh / length, -dr / length];
    const step = 1e-6 * span;
    const mid = [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2] as const;
    if (insideProfile(profile, mid[0] + normal[0] * step, mid[1] + normal[1] * step)) normal = [-normal[0], -normal[1]];
    return normal;
  });
}

/** The mesh of the turned profile: a ring of vertices per profile point (one vertex on the axis), a band of faces per profile edge, and a rim at every corner off the axis. */
export function revolutionMesh(shape: RevolutionShape): SolidMesh {
  const { profile, smooth, frame } = shape;
  const n = profile.length;
  const span = Math.max(...profile.map(([r, h]) => Math.max(Math.abs(r), Math.abs(h))), 1e-9);
  const onAxis = (k: number) => profile[k]![0] <= 1e-9 * span;
  const angle = (i: number) => (2 * Math.PI * i) / ROUND;
  const vertices: Vec3[] = [];
  const first: number[] = [];
  for (const [k, [r, h]] of profile.entries()) {
    first.push(vertices.length);
    if (onAxis(k)) vertices.push(pointAt(frame, 0, h, 0));
    else for (let i = 0; i < ROUND; i++) vertices.push(pointAt(frame, r, h, angle(i)));
  }
  const index = (k: number, i: number) => (onAxis(k) ? first[k]! : first[k]! + (i % ROUND));
  const normals = edgeNormals(profile);
  const vertexNormal = (k: number): [number, number] => {
    const a = normals[(k + n - 1) % n]!;
    const b = normals[k]!;
    const m = [a[0] + b[0], a[1] + b[1]] as const;
    const length = Math.hypot(m[0], m[1]) || 1;
    return [m[0] / length, m[1] / length];
  };

  const faces: SolidFace[] = [];
  for (let k = 0; k < n; k++) {
    const l = (k + 1) % n;
    if (onAxis(k) && onAxis(l)) continue;
    const [p, q] = [profile[k]!, profile[l]!];
    const edge = normals[k]!;
    // The right-hand normal turned gives faces counter-clockwise seen from the side of (dh, -dr); the other way round otherwise.
    const right = Math.sign(edge[0] * (q[1] - p[1]) - edge[1] * (q[0] - p[0])) >= 0;
    const nk = smooth[k] ? vertexNormal(k) : edge;
    const nl = smooth[l] ? vertexNormal(l) : edge;
    for (let i = 0; i < ROUND; i++) {
      const spots: [number, number, [number, number]][] = right
        ? [[k, i, nk], [k, i + 1, nk], [l, i + 1, nl], [l, i, nl]]
        : [[k, i, nk], [l, i, nl], [l, i + 1, nl], [k, i + 1, nk]];
      const corners: number[] = [];
      const cornerNormals: Vec3[] = [];
      for (const [pk, pi, [nr, nh]] of spots) {
        const v = index(pk, pi);
        if (corners.includes(v)) continue;
        corners.push(v);
        // On the axis, a corner between two angles takes the middle one.
        const theta = onAxis(pk) ? angle(i) + Math.PI / ROUND : angle(pi);
        cornerNormals.push(normalAt(frame, nr, nh, theta));
      }
      if (corners.length >= 3) faces.push({ corners, normals: cornerNormals });
    }
  }

  const creases: number[][] = [];
  for (let k = 0; k < n; k++) {
    if (smooth[k] || onAxis(k)) continue;
    const ring = Array.from({ length: ROUND }, (_, i) => first[k]! + i);
    creases.push([...ring, ring[0]!]);
  }
  return { vertices, faces, creases, labels: [] };
}

/** How far a point (in the frame's world coordinates) is inside the solid: positive inside, negative outside, about the distance to the surface (along the profile's plane). */
export function revolutionInside(shape: RevolutionShape): (p: Vec3) => number {
  const { profile, frame } = shape;
  const span = Math.max(...profile.map(([r, h]) => Math.max(Math.abs(r), Math.abs(h))), 1e-9);
  // Edges along the axis are not part of the surface.
  const edges = profile
    .map((p, k) => [p, profile[(k + 1) % profile.length]!] as const)
    .filter(([p, q]) => p[0] > 1e-9 * span || q[0] > 1e-9 * span);
  return (point) => {
    const h = dot(point, frame.axis);
    const r = Math.hypot(point[0] - h * frame.axis[0], point[1] - h * frame.axis[1], point[2] - h * frame.axis[2]);
    let best = Infinity;
    for (const [p, q] of edges) {
      const dr = q[0] - p[0];
      const dh = q[1] - p[1];
      const length2 = dr * dr + dh * dh;
      const t = length2 === 0 ? 0 : Math.max(0, Math.min(1, ((r - p[0]) * dr + (h - p[1]) * dh) / length2));
      const d = Math.hypot(r - (p[0] + dr * t), h - (p[1] + dh * t));
      if (d < best) best = d;
    }
    return insideProfile(profile, r, h) ? best : -best;
  };
}

/**
 * The exact inside test of a solid of revolution, from f itself rather than
 * the sampled profile (null when its texts cannot be read). Around the
 * x-axis a point is inside when a ≤ x ≤ b and its distance from the axis is
 * at most |f(x)|; around the y-axis when the point of the curve's side at
 * the same distance from the axis, x₀, is in the range and y lies between
 * 0 and f(x₀).
 */
export function revolutionContains(item: RevolutionItem, params: Params = {}): ((p: Vec3) => boolean) | null {
  const read = readItem(item, params);
  if (!read.ok) return null;
  const { f, a, b } = read;
  if (item.axis === "x") {
    return ([x, y, z]) => {
      if (!(x >= a && x <= b)) return false;
      const fx = Math.abs(f(x));
      return Number.isFinite(fx) && Math.hypot(y, z) <= fx;
    };
  }
  // The range lies on one side of x = 0 (see readItem).
  const side = b <= 0 ? -1 : 1;
  return ([x, y, z]) => {
    const x0 = side * Math.hypot(x, z);
    if (!(x0 >= a && x0 <= b)) return false;
    const fx = f(x0);
    return Number.isFinite(fx) && y >= Math.min(0, fx) && y <= Math.max(0, fx);
  };
}

/**
 * The outline of the solid for a viewer who looks along `toViewer` (in the
 * box's normalized coordinates, as in `Projection`): the lines on the curved
 * parts where the surface turns away from the viewer. As for the basic
 * solids (see `solidSilhouette`), a world normal n faces the viewer when
 * n · (half ⊙ toViewer) > 0, so at a point of the profile with normal
 * (nr, nh) the outline is where nr·(u(θ)·g) + nh·(axis·g) = 0.
 */
export function revolutionSilhouette(shape: RevolutionShape, box: Box, toViewer: Vec3): Vec3[][] {
  const { profile, smooth, frame } = shape;
  const g: Vec3 = [((box.xMax - box.xMin) / 2) * toViewer[0], ((box.yMax - box.yMin) / 2) * toViewer[1], ((box.zMax - box.zMin) / 2) * toViewer[2]];
  const g1 = dot(frame.e1, g);
  const g2 = dot(frame.e2, g);
  const ga = dot(frame.axis, g);
  const rho = Math.hypot(g1, g2);
  if (rho < 1e-9 * Math.hypot(...g)) return [];
  const psi = Math.atan2(g2, g1);
  const n = profile.length;
  const normals = edgeNormals(profile);
  const span = Math.max(...profile.map(([r, h]) => Math.max(Math.abs(r), Math.abs(h))), 1e-9);
  const onAxis = (k: number) => profile[k]![0] <= 1e-9 * span;

  // Runs of edges that meet smoothly; each is a list of (profile point, its normal).
  const runs: { k: number; normal: [number, number] }[][] = [];
  const start = smooth.findIndex((s) => !s);
  const from = start < 0 ? 0 : start;
  let current: { k: number; normal: [number, number] }[] = [];
  for (let step = 0; step < n; step++) {
    const k = (from + step) % n;
    const l = (k + 1) % n;
    if (onAxis(k) && onAxis(l)) {
      if (current.length > 0) runs.push(current);
      current = [];
      continue;
    }
    const edge = normals[k]!;
    const avg = (m: number): [number, number] => {
      const a = normals[(m + n - 1) % n]!;
      const b = normals[m]!;
      const length = Math.hypot(a[0] + b[0], a[1] + b[1]) || 1;
      return [(a[0] + b[0]) / length, (a[1] + b[1]) / length];
    };
    if (current.length === 0) current.push({ k, normal: smooth[k] ? avg(k) : edge });
    current.push({ k: l, normal: smooth[l] ? avg(l) : edge });
    if (!smooth[l]) {
      runs.push(current);
      current = [];
    }
  }
  if (current.length > 0) runs.push(current);

  /** cos(θ − ψ) on the outline at a profile normal; |ratio| ≥ 1 means the whole ring there faces one way. */
  const ratioOf = ([nr, nh]: readonly [number, number]) => (Math.abs(nr) < 1e-12 ? Infinity : (-nh * ga) / (nr * rho));
  const solvable = (k: number, normal: [number, number]) => !onAxis(k) && Math.abs(ratioOf(normal)) < 1;
  const at = (r: number, h: number, ratio: number, sign: number) => pointAt(frame, r, h, psi + sign * Math.acos(Math.max(-1, Math.min(1, ratio))));
  /** Between two points of a run where the outline starts or ends: where |ratio| reaches 1 (both branches meet there), by bisection on the interpolated profile. */
  const meeting = (a: { k: number; normal: [number, number] }, b: { k: number; normal: [number, number] }): { r: number; h: number; ratio: number } => {
    const inside = (t: number) => {
      const nr = a.normal[0] + (b.normal[0] - a.normal[0]) * t;
      const nh = a.normal[1] + (b.normal[1] - a.normal[1]) * t;
      return ratioOf([nr, nh]);
    };
    let lo = 0;
    let hi = 1;
    const aIn = solvable(a.k, a.normal);
    for (let i = 0; i < 30; i++) {
      const mid = (lo + hi) / 2;
      if (Math.abs(inside(mid)) < 1 === aIn) lo = mid;
      else hi = mid;
    }
    const t = aIn ? lo : hi;
    const [pr, ph] = profile[a.k]!;
    const [qr, qh] = profile[b.k]!;
    return { r: pr + (qr - pr) * t, h: ph + (qh - ph) * t, ratio: Math.sign(inside(t)) || 1 };
  };

  const out: Vec3[][] = [];
  for (const run of runs) {
    for (const sign of [1, -1]) {
      let line: Vec3[] = [];
      run.forEach((spot, i) => {
        const { k, normal } = spot;
        const prev = run[i - 1];
        const here = solvable(k, normal);
        if (prev && here !== solvable(prev.k, prev.normal)) {
          const m = meeting(prev, spot);
          line.push(at(m.r, m.h, m.ratio, sign));
        }
        if (here) {
          line.push(at(profile[k]![0], profile[k]![1], ratioOf(normal), sign));
        } else {
          if (line.length >= 2) out.push(line);
          line = [];
        }
      });
      if (line.length >= 2) out.push(line);
    }
  }
  return out;
}

/**
 * The volume of the solid: π∫ f(x)² dx around the x-axis (discs), and
 * 2π∫ |x|·|f(x)| dx around the y-axis (shells), by Simpson's rule. Null when
 * the texts cannot be read or f is not defined on the whole range.
 */
export function revolutionVolume(item: RevolutionItem, params: Params = {}): number | null {
  const read = readItem(item, params);
  if (!read.ok) return null;
  const { f, a, b } = read;
  const integrand = item.axis === "x" ? (x: number) => Math.PI * f(x) ** 2 : (x: number) => 2 * Math.PI * Math.abs(x) * Math.abs(f(x));
  const steps = 2000;
  const h = (b - a) / steps;
  let sum = 0;
  for (let i = 0; i <= steps; i++) {
    const v = integrand(a + h * i);
    if (!Number.isFinite(v)) return null;
    sum += v * (i === 0 || i === steps ? 1 : i % 2 === 1 ? 4 : 2);
  }
  return (sum * h) / 3;
}
