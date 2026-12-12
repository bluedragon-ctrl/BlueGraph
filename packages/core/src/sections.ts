/**
 * Sections in 3D scenes:
 *
 * - plane cuts of solids: the plane comes from an equation linear in x, y
 *   and z, or from three points; the section is where the plane meets the
 *   solid's mesh (one closed loop per piece, so a ring gives two), shaded
 *   by the even–odd rule;
 * - slices of surfaces z = f(x, y): traces at x = c or y = c (curves on the
 *   surface) and contour lines at z = c, with the cutting planes;
 * - conic sections: a double cone with an upright axis cut by a tilted
 *   plane, giving a circle, an ellipse, a parabola or a hyperbola, worked
 *   out in the plane's own coordinates so it can also be shown in 2D.
 *
 * Everything is in maths (world) coordinates; the renderers project it.
 */
import { compileWith, evaluateConstant, type ExpressionError, type Params } from "./expression.js";
import { equationExpression, marchingSquares } from "./curves.js";
import { clipPolylineToBox, clipSolidMesh, solidContains, solidMesh, type SolidMesh } from "./solids.js";
import { revolutionContains, revolutionGeometry, revolutionInside, revolutionMesh, revolutionSilhouette, type AxisFrame, type ProfilePoint, type RevolutionShape } from "./revolution.js";
import { compileSurface, cross, dot, normalizeVector, type Vec3 } from "./space.js";
import type { Box, ConicSection, CutSection, Item, Point3, SectionItem, SliceAxis, SliceSection } from "./scene.js";
import type { Vec2 } from "./view.js";

/** Which field of a section an error is in. */
export type SectionField = "of" | "equation" | "points" | "at" | "tilt" | "distance";

/** A plane: the points p with normal · p = offset (normal of length 1). */
export interface Plane {
  normal: Vec3;
  offset: number;
}

type Read<T> = { ok: true; value: T } | { ok: false; error: ExpressionError };

const whole = (source: string) => ({ start: 0, end: source.length });

// --- planes -------------------------------------------------------------------

/**
 * The plane of an equation linear in x, y and z, such as `x + y + z = 3`,
 * `z = 2` or `2x - y = 1` (a side may be left out: `x + y - 3` means "= 0").
 */
export function planeFromEquation(source: string, params: Params = {}): Read<Plane> {
  if (source.trim() === "") return { ok: false, error: { message: "Type the plane's equation, for example x + y + z = 3.", start: 0, end: 0 } };
  const eq = equationExpression(source);
  if ("error" in eq) return { ok: false, error: eq.error };
  const c = compileWith(eq.expr, ["x", "y", "z"], params);
  if (!c.ok) return { ok: false, error: eq.offset === 0 ? c.error : { message: c.error.message, ...whole(source) } };
  const f = (x: number, y: number, z: number) => c.f(x, y, z);
  const c0 = f(0, 0, 0);
  const normal: Vec3 = [f(1, 0, 0) - c0, f(0, 1, 0) - c0, f(0, 0, 1) - c0];
  const size = Math.hypot(...normal);
  if (!Number.isFinite(c0) || !Number.isFinite(size)) return { ok: false, error: { message: "The equation cannot be worked out at the origin; a plane's equation is like a·x + b·y + c·z = d.", ...whole(source) } };
  // Linear: the value at a few other points must follow from the first four.
  for (const [x, y, z] of [[1.3, -0.7, 2.1], [-2.9, 3.7, -1.1], [10, 20, -30]] as const) {
    const expected = c0 + normal[0] * x + normal[1] * y + normal[2] * z;
    const actual = f(x, y, z);
    if (!(Math.abs(actual - expected) <= 1e-7 * (1 + Math.abs(expected) + size * 40))) {
      return { ok: false, error: { message: "A plane's equation must be linear in x, y and z, like x + y + z = 3 or z = 2.", ...whole(source) } };
    }
  }
  if (size < 1e-12) return { ok: false, error: { message: "The equation has no x, y or z in it, so it is not a plane.", ...whole(source) } };
  return { ok: true, value: { normal: [normal[0] / size, normal[1] / size, normal[2] / size], offset: -c0 / size } };
}

/** The plane through three points, or an error if they lie on one line. */
export function planeThroughPoints(points: readonly Point3[]): Read<Plane> {
  const text = JSON.stringify(points);
  const [a, b, c] = points;
  if (!a || !b || !c) return { ok: false, error: { message: "Give three points.", ...whole(text) } };
  const n = cross([b[0] - a[0], b[1] - a[1], b[2] - a[2]], [c[0] - a[0], c[1] - a[1], c[2] - a[2]]);
  const span = Math.max(1e-12, ...[a, b, c].flatMap((p) => p.map(Math.abs)));
  if (Math.hypot(...n) <= 1e-9 * span * span) return { ok: false, error: { message: "The three points lie on one line, so they do not fix a plane.", ...whole(text) } };
  const normal = normalizeVector(n);
  return { ok: true, value: { normal, offset: dot(normal, a) } };
}

/** The plane of a plane cut. */
export function cutPlane(item: Pick<CutSection, "equation" | "points">, params: Params = {}): { ok: true; plane: Plane } | { ok: false; field: SectionField; error: ExpressionError } {
  const r = item.points ? planeThroughPoints(item.points) : planeFromEquation(item.equation ?? "", params);
  if (r.ok) return { ok: true, plane: r.value };
  return { ok: false, field: item.points ? "points" : "equation", error: r.error };
}

/** A plane's equation as a student would write it, e.g. "x + y + z = 3" (small whole numbers where the plane allows). */
export function planeEquation(plane: Plane): string {
  let { normal, offset } = plane;
  // Scale so the coefficients become small whole numbers if they can.
  const nonzero = normal.filter((v) => Math.abs(v) > 1e-9);
  const smallest = Math.min(...nonzero.map(Math.abs));
  let scale = 1 / smallest;
  for (let k = 1; k <= 12; k++) {
    const s = k / smallest;
    if ([...normal, offset].every((v) => Math.abs(v * s - Math.round(v * s)) < 1e-6)) {
      scale = s;
      break;
    }
  }
  // The first coefficient positive.
  if ((nonzero[0] ?? 1) < 0) scale = -scale;
  normal = [normal[0] * scale, normal[1] * scale, normal[2] * scale];
  offset *= scale;
  const num = (v: number) => String(Math.round(v * 1000) / 1000);
  let text = "";
  (["x", "y", "z"] as const).forEach((name, i) => {
    const v = normal[i]!;
    if (Math.abs(v) < 1e-9) return;
    const size = Math.abs(v);
    const term = Math.abs(size - 1) < 1e-9 ? name : `${num(size)}${name}`;
    text += text === "" ? (v < 0 ? `-${term}` : term) : v < 0 ? ` - ${term}` : ` + ${term}`;
  });
  return `${text} = ${num(Math.abs(offset) < 1e-9 ? 0 : offset)}`;
}

/** Tolerance from the size of the box. */
function spanOf(box: Box): number {
  return Math.max(box.xMax - box.xMin, box.yMax - box.yMin, box.zMax - box.zMin);
}

/** A convex polygon cut to where `side(q) ≥ 0`. */
function clipConvex(polygon: Vec3[], side: (q: Vec3) => number): Vec3[] {
  const out: Vec3[] = [];
  for (let k = 0; k < polygon.length; k++) {
    const prev = polygon[(k + polygon.length - 1) % polygon.length]!;
    const cur = polygon[k]!;
    const sp = side(prev);
    const sc = side(cur);
    if (sc >= 0 !== sp >= 0) {
      const t = sp / (sp - sc);
      out.push([prev[0] + (cur[0] - prev[0]) * t, prev[1] + (cur[1] - prev[1]) * t, prev[2] + (cur[2] - prev[2]) * t]);
    }
    if (sc >= 0) out.push(cur);
  }
  return out;
}

/** Two unit vectors that span a plane with normal `n`, so (u, v, n) is right-handed. */
export function planeBasis(n: Vec3): [Vec3, Vec3] {
  const helper: Vec3 = Math.abs(n[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0];
  const u = normalizeVector(cross(helper, n));
  return [u, cross(n, u)];
}

/** Where a plane goes through the box: a convex polygon (empty if it misses the box). */
export function planeInBox(plane: Plane, box: Box): Vec3[] {
  const centre: Vec3 = [(box.xMin + box.xMax) / 2, (box.yMin + box.yMax) / 2, (box.zMin + box.zMax) / 2];
  const { normal, offset } = plane;
  const along = offset - dot(normal, centre);
  const foot: Vec3 = [centre[0] + normal[0] * along, centre[1] + normal[1] * along, centre[2] + normal[2] * along];
  const [u, v] = planeBasis(normal);
  const r = 2 * spanOf(box);
  let polygon: Vec3[] = [
    [-r, -r],
    [r, -r],
    [r, r],
    [-r, r],
  ].map(([a, b]) => [foot[0] + u[0] * a! + v[0] * b!, foot[1] + u[1] * a! + v[1] * b!, foot[2] + u[2] * a! + v[2] * b!]);
  const lo = [box.xMin, box.yMin, box.zMin];
  const hi = [box.xMax, box.yMax, box.zMax];
  for (const axis of [0, 1, 2] as const) {
    polygon = clipConvex(polygon, (q) => q[axis] - lo[axis]!);
    polygon = clipConvex(polygon, (q) => hi[axis]! - q[axis]);
    if (polygon.length < 3) return [];
  }
  return polygon;
}

// --- plane cuts -----------------------------------------------------------------

/** A closed piece of the outline of a section (the last point joins the first). */
export type Loop = Vec3[];

/**
 * Where a plane meets a mesh: the segments where it crosses the faces,
 * joined into closed loops. A vertex exactly on the plane counts as lying
 * on one side of it, so a plane through a face gives that face's outline
 * once (not twice): first the positive side, and if that finds nothing (the
 * solid lies on the positive side and only touches the plane) the negative.
 */
export function planeSection(mesh: SolidMesh, plane: Plane): Loop[] {
  const loops = sectionLoops(mesh, plane, 1);
  return loops.length > 0 ? loops : sectionLoops(mesh, plane, -1);
}

function sectionLoops(mesh: SolidMesh, plane: Plane, onPlane: 1 | -1): Loop[] {
  const { normal, offset } = plane;
  const span = Math.max(1e-12, ...mesh.vertices.map((v) => Math.max(Math.abs(v[0]), Math.abs(v[1]), Math.abs(v[2]))));
  const eps = 1e-9 * span;
  const side = mesh.vertices.map((v) => {
    const s = dot(normal, v) - offset;
    return Math.abs(s) <= eps ? onPlane * eps : s;
  });
  const near = 1e-7 * span;
  const keyOf = (p: Vec3) => `${Math.round(p[0] / near)}|${Math.round(p[1] / near)}|${Math.round(p[2] / near)}`;
  const points = new Map<string, Vec3>();
  const links = new Map<string, string[]>();
  const link = (a: string, b: string) => {
    for (const [p, q] of [[a, b], [b, a]] as const) {
      const list = links.get(p);
      if (list) list.push(q);
      else links.set(p, [q]);
    }
  };
  for (const face of mesh.faces) {
    const crossings: Vec3[] = [];
    const n = face.corners.length;
    for (let k = 0; k < n; k++) {
      const a = face.corners[k]!;
      const b = face.corners[(k + 1) % n]!;
      const sa = side[a]!;
      const sb = side[b]!;
      if (sa > 0 === sb > 0) continue;
      const t = sa / (sa - sb);
      const p = mesh.vertices[a]!;
      const q = mesh.vertices[b]!;
      crossings.push([p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t, p[2] + (q[2] - p[2]) * t]);
    }
    if (crossings.length < 2) continue;
    // A face that is not convex can be crossed more than once: pair the crossings along the line.
    const dir = normalizeVector([crossings[1]![0] - crossings[0]![0], crossings[1]![1] - crossings[0]![1], crossings[1]![2] - crossings[0]![2]]);
    crossings.sort((p, q) => dot(p, dir) - dot(q, dir));
    for (let k = 0; k + 1 < crossings.length; k += 2) {
      const ka = keyOf(crossings[k]!);
      const kb = keyOf(crossings[k + 1]!);
      if (ka === kb) continue;
      points.set(ka, crossings[k]!);
      points.set(kb, crossings[k + 1]!);
      link(ka, kb);
    }
  }
  const used = new Set<string>();
  const loops: Loop[] = [];
  const walk = (start: string) => {
    const line: Vec3[] = [];
    let prev: string | null = null;
    let cur: string | null = start;
    while (cur && !used.has(cur)) {
      used.add(cur);
      line.push(points.get(cur)!);
      const next: string | undefined = links.get(cur)!.find((k) => k !== prev && !used.has(k));
      prev = cur;
      cur = next ?? null;
    }
    if (line.length >= 3) loops.push(line);
  };
  // Open chains first (from their ends), then the loops.
  for (const [key, list] of links) if (list.length === 1 && !used.has(key)) walk(key);
  for (const key of links.keys()) if (!used.has(key)) walk(key);
  return loops.map(dropStraight);
}

/** Drops points where a loop goes straight on (the middles of mesh edges a face boundary runs along). */
function dropStraight(loop: Loop): Loop {
  const n = loop.length;
  if (n <= 3) return loop;
  const out = loop.filter((p, k) => {
    const a = loop[(k + n - 1) % n]!;
    const b = loop[(k + 1) % n]!;
    const u: Vec3 = [p[0] - a[0], p[1] - a[1], p[2] - a[2]];
    const v: Vec3 = [b[0] - p[0], b[1] - p[1], b[2] - p[2]];
    const lu = Math.hypot(...u);
    const lv = Math.hypot(...v);
    if (lu === 0 || lv === 0) return false;
    return Math.hypot(...cross(u, v)) > 1e-9 * lu * lv;
  });
  return out.length >= 3 ? out : loop;
}

/** The area inside the loops of a section (even–odd: a loop inside another is a hole). */
export function sectionArea(loops: readonly Loop[], plane: Plane): number {
  const [u, v] = planeBasis(plane.normal);
  const flat = loops.map((loop) => loop.map((p): Vec2 => [dot(p, u), dot(p, v)]));
  let area = 0;
  flat.forEach((polygon, i) => {
    let a = 0;
    for (let k = 0; k < polygon.length; k++) {
      const p = polygon[k]!;
      const q = polygon[(k + 1) % polygon.length]!;
      a += p[0] * q[1] - q[0] * p[1];
    }
    // Inside an odd number of other loops: a hole.
    const depth = flat.filter((other, j) => j !== i && insidePolygon(other, polygon[0]!)).length;
    area += (depth % 2 === 0 ? 1 : -1) * Math.abs(a / 2);
  });
  return Math.max(0, area);
}

function insidePolygon(polygon: readonly Vec2[], [x, y]: Vec2): boolean {
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const [xi, yi] = polygon[i]!;
    const [xj, yj] = polygon[j]!;
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

const POLYGON_NAMES: Record<number, string> = { 3: "triangle", 4: "quadrilateral", 5: "pentagon", 6: "hexagon", 7: "heptagon", 8: "octagon" };

/** The name of a polygon with `corners` corners ("triangle", "hexagon", "12-gon"). */
export function polygonName(corners: number): string {
  return POLYGON_NAMES[corners] ?? `${corners}-gon`;
}

/** A solid or solid of revolution that a plane cut can be made of. */
export type CutTarget = Extract<Item, { kind: "solid" | "revolution" }>;

/** The solid that a section is of, or why there is none. */
export function sectionTarget<K extends "solid" | "revolution" | "surface">(item: { of: string }, items: readonly Item[], kinds: readonly K[]): { ok: true; target: Extract<Item, { kind: K }> } | { ok: false; error: ExpressionError } {
  const target = items.find((i) => i.id === item.of);
  const wanted = kinds.map((k) => (k === "revolution" ? "solid of revolution" : k)).join(" or ");
  if (!target) {
    const ids = items.filter((i) => (kinds as readonly string[]).includes(i.kind)).map((i) => i.id);
    const hint = ids.length > 0 ? ` (${ids.join(", ")} can be used)` : "";
    return { ok: false, error: { message: item.of.trim() === "" ? `Choose the ${wanted} to cut.` : `There is no ${wanted} with id "${item.of}"${hint}.`, ...whole(item.of) } };
  }
  if (!(kinds as readonly string[]).includes(target.kind)) {
    return { ok: false, error: { message: `"${item.of}" is a ${target.kind === "revolution" ? "solid of revolution" : target.kind}; this needs a ${wanted}.`, ...whole(item.of) } };
  }
  return { ok: true, target: target as Extract<Item, { kind: K }> };
}

/** The kinds of item a section of each shape is of. */
export const SECTION_TARGETS = { cut: ["solid", "revolution"], slice: ["surface"] } as const;

export interface CutGeometry {
  plane: Plane;
  loops: Loop[];
  /** Area of the section. */
  area: number;
  /** Corners of the section of a solid with flat faces (cube, cuboid, prism, pyramid) when it is one polygon; null otherwise. */
  corners: number | null;
}

/** The mesh of a cut's target cut to the box (as the renderers draw it). */
export function cutTargetMesh(target: CutTarget, box: Box, params: Params = {}): SolidMesh | null {
  if (target.kind === "solid") return clipSolidMesh(solidMesh(target), box);
  const g = revolutionGeometry(target, params);
  return g.ok ? clipSolidMesh(g.mesh, box, revolutionInside(g.shape)) : null;
}

/**
 * The plane, section loops and area of a plane cut, given its target's mesh
 * (cut to `box`, if one is given). The loops follow the mesh, but the area
 * of a round solid is worked out on its exact surface: a 48-sided rim would
 * make a circle's area about 0.3 % too small, which shows in the third digit.
 */
export function cutGeometry(item: CutSection, target: CutTarget, mesh: SolidMesh, params: Params = {}, box?: Box): { ok: true; cut: CutGeometry } | { ok: false; field: SectionField; error: ExpressionError } {
  const p = cutPlane(item, params);
  if (!p.ok) return p;
  const loops = planeSection(mesh, p.plane);
  const flat = target.kind === "solid" && ["cube", "cuboid", "prism", "pyramid"].includes(target.shape);
  const contains = target.kind === "solid" ? solidContains(target) : revolutionContains(target, params);
  const inside = contains && box ? (q: Vec3) => inBox(box, q) && contains(q) : contains;
  const area = inside && loops.length > 0 ? exactSectionArea(loops, p.plane, inside, meshSize(mesh)) : sectionArea(loops, p.plane);
  return { ok: true, cut: { plane: p.plane, loops, area, corners: flat && loops.length === 1 ? loops[0]!.length : null } };
}

function inBox(box: Box, [x, y, z]: Vec3): boolean {
  return x >= box.xMin && x <= box.xMax && y >= box.yMin && y <= box.yMax && z >= box.zMin && z <= box.zMax;
}

/** The longest side of the mesh's bounding box. */
function meshSize(mesh: SolidMesh): number {
  let size = 0;
  for (const axis of [0, 1, 2] as const) {
    const values = mesh.vertices.map((v) => v[axis]);
    size = Math.max(size, Math.max(...values) - Math.min(...values));
  }
  return size;
}

/** Longest step along a section's outline, as a share of the solid's size, when it is fitted to the exact surface. */
const FIT_STEP = 1 / 600;
/** How far (as a share of the solid's size) a point of the mesh's section may be from the exact one, and the samples that look for it on each side. */
const FIT_REACH = 0.02;
const FIT_SAMPLES = 8;
const FIT_HALVINGS = 40;

/**
 * The area of a section of a round solid: the mesh's loops, more finely
 * divided, with every point moved across the outline (within the plane) to
 * where `inside` changes, then measured as `sectionArea` does. Points on flat
 * parts (caps, the walls of the box) stay where they are.
 */
export function exactSectionArea(loops: readonly Loop[], plane: Plane, inside: (p: Vec3) => boolean, size: number): number {
  const step = Math.max(size * FIT_STEP, 1e-12);
  const reach = size * FIT_REACH;
  const fitted = loops.map((loop) => {
    const out: Vec3[] = [];
    for (let k = 0; k < loop.length; k++) {
      const a = loop[k]!;
      const b = loop[(k + 1) % loop.length]!;
      const edge: Vec3 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
      const across = normalizeVector(cross(plane.normal, edge));
      const pieces = Math.min(64, Math.max(1, Math.ceil(Math.hypot(...edge) / step)));
      for (let j = 0; j < pieces; j++) {
        const t = j / pieces;
        out.push(toBoundary([a[0] + edge[0] * t, a[1] + edge[1] * t, a[2] + edge[2] * t], across, inside, reach));
      }
    }
    return out;
  });
  return sectionArea(fitted, plane);
}

/** The point nearest `q` along `dir` (within `reach` either way) where `inside` changes; `q` itself if it does not change there. */
function toBoundary(q: Vec3, dir: Vec3, inside: (p: Vec3) => boolean, reach: number): Vec3 {
  const at = (t: number): Vec3 => [q[0] + dir[0] * t, q[1] + dir[1] * t, q[2] + dir[2] * t];
  const ts = Array.from({ length: 2 * FIT_SAMPLES + 1 }, (_, i) => (reach * (i - FIT_SAMPLES)) / FIT_SAMPLES);
  const states = ts.map((t) => inside(at(t)));
  let best: [number, number] | null = null;
  for (let i = 0; i + 1 < ts.length; i++) {
    if (states[i] === states[i + 1]) continue;
    const nearness = Math.min(Math.abs(ts[i]!), Math.abs(ts[i + 1]!));
    if (!best || nearness < Math.min(Math.abs(best[0]), Math.abs(best[1]))) best = [ts[i]!, ts[i + 1]!];
  }
  if (!best) return q;
  let [lo, hi] = best;
  const loInside = inside(at(lo));
  for (let i = 0; i < FIT_HALVINGS; i++) {
    const mid = (lo + hi) / 2;
    if (inside(at(mid)) === loInside) lo = mid;
    else hi = mid;
  }
  return at((lo + hi) / 2);
}

// --- slices of surfaces -------------------------------------------------------------

/** Splits a list of values at the commas and semicolons outside brackets; each part with where it starts. */
export function splitList(source: string): { text: string; start: number }[] {
  const out: { text: string; start: number }[] = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i <= source.length; i++) {
    const c = source[i];
    if (c === "(" || c === "[") depth++;
    else if (c === ")" || c === "]") depth--;
    else if (c === undefined || ((c === "," || c === ";") && depth <= 0)) {
      out.push({ text: source.slice(start, i), start });
      start = i + 1;
    }
  }
  return out;
}

/** The values of a slice's `at` (e.g. "-2, 0, 2" or "a"), or the first that cannot be read. */
export function sliceValues(at: string, params: Params = {}): Read<number[]> {
  if (at.trim() === "") return { ok: false, error: { message: "Type where to slice, for example 0 or -2, 0, 2.", start: 0, end: 0 } };
  const values: number[] = [];
  for (const part of splitList(at)) {
    if (part.text.trim() === "") return { ok: false, error: { message: "A value is missing between the commas.", start: part.start, end: part.start } };
    const r = evaluateConstant(part.text, params);
    if (!r.ok) return { ok: false, error: { message: r.error.message, start: part.start + r.error.start, end: part.start + r.error.end } };
    if (!Number.isFinite(r.value)) return { ok: false, error: { message: "This value is not a number.", start: part.start, end: part.start + part.text.length } };
    values.push(r.value);
  }
  return { ok: true, value: values };
}

/** Points per trace of a slice x = c or y = c. */
const TRACE_SAMPLES = 160;

/**
 * The curves where the plane `axis` = `value` meets the surface z = f(x, y)
 * inside the box: a trace (x = c, y = c) or a contour line (z = c). Empty
 * when the plane misses the box.
 */
export function sliceCurves(f: (x: number, y: number) => number, box: Box, axis: SliceAxis, value: number): Vec3[][] {
  const lo = [box.xMin, box.yMin, box.zMin];
  const hi = [box.xMax, box.yMax, box.zMax];
  const index = axis === "x" ? 0 : axis === "y" ? 1 : 2;
  if (value < lo[index]! || value > hi[index]!) return [];
  if (axis === "z") {
    const view = { xMin: box.xMin, xMax: box.xMax, yMin: box.yMin, yMax: box.yMax };
    // Marching squares at about 120 cells a side (it counts 4 "pixels" a cell).
    return marchingSquares((x, y) => f(x, y) - value, view, 480, 480).map((line) => line.map(([x, y]): Vec3 => [x, y, value]));
  }
  const out: Vec3[][] = [];
  let current: Vec3[] = [];
  const flush = () => {
    if (current.length >= 2) out.push(...clipPolylineToBox(current, box));
    current = [];
  };
  const [from, to] = axis === "x" ? [box.yMin, box.yMax] : [box.xMin, box.xMax];
  for (let i = 0; i <= TRACE_SAMPLES; i++) {
    const t = from + ((to - from) * i) / TRACE_SAMPLES;
    const [x, y] = axis === "x" ? [value, t] : [t, value];
    const z = f(x, y);
    if (Number.isFinite(z)) current.push([x, y, z]);
    else flush();
  }
  flush();
  return out;
}

/** The plane `axis` = `value` inside the box, as a rectangle, or null when it misses the box. */
export function slicePlane(box: Box, axis: SliceAxis, value: number): Vec3[] | null {
  const normal: Vec3 = axis === "x" ? [1, 0, 0] : axis === "y" ? [0, 1, 0] : [0, 0, 1];
  const polygon = planeInBox({ normal, offset: value }, box);
  return polygon.length >= 3 ? polygon : null;
}

export interface SliceGeometry {
  values: number[];
  /** Per value: the curves on the surface and the plane (null if outside the box). */
  slices: { value: number; curves: Vec3[][]; plane: Vec3[] | null }[];
}

/** The slices of a surface (given its z = f(x, y) text). */
export function sliceGeometry(item: SliceSection, surfaceExpr: string, box: Box, params: Params = {}): { ok: true; slice: SliceGeometry } | { ok: false; field: SectionField; error: ExpressionError } {
  const values = sliceValues(item.at, params);
  if (!values.ok) return { ok: false, field: "at", error: values.error };
  const c = compileSurface(surfaceExpr, params);
  if (!c.ok) return { ok: false, field: "of", error: { message: `The surface "${item.of}" cannot be drawn: ${c.error.message}`, ...whole(item.of) } };
  return {
    ok: true,
    slice: { values: values.value, slices: values.value.map((value) => ({ value, curves: sliceCurves(c.f, box, item.axis, value), plane: slicePlane(box, item.axis, value) })) },
  };
}

// --- conic sections ---------------------------------------------------------------

/** A conic whose tilt and distance have been worked out to numbers (see `resolveConic`). */
export type ResolvedConic = Omit<ConicSection, "tilt" | "distance"> & { tilt: number; distance: number };

/** The numbers of a conic's tilt and distance with the parameters `params`, or what is wrong with them. */
export function resolveConic(
  item: ConicSection,
  params: Params = {},
): { ok: true; conic: ResolvedConic } | { ok: false; errors: { field: "tilt" | "distance"; source: string; error: ExpressionError }[] } {
  const errors: { field: "tilt" | "distance"; source: string; error: ExpressionError }[] = [];
  const read = (field: "tilt" | "distance"): number => {
    const value = item[field];
    if (typeof value === "number") return value;
    const fail = (error: ExpressionError) => {
      errors.push({ field, source: value, error });
      return NaN;
    };
    if (value.trim() === "") return fail({ message: `Type the ${field}, as a number or with a parameter such as a.`, start: 0, end: 0 });
    const r = evaluateConstant(value, params);
    if (!r.ok) return fail(r.error);
    if (!Number.isFinite(r.value)) return fail({ message: "This value is not a number.", ...whole(value) });
    if (field === "tilt") {
      // A slider's steps may miss the ends by a rounding error.
      if (r.value < -1e-9 || r.value > 90 + 1e-9) return fail({ message: `The tilt is from 0° to 90°; this is ${Math.round(r.value * 100) / 100}°.`, ...whole(value) });
      return Math.min(90, Math.max(0, r.value));
    }
    return r.value;
  };
  const tilt = read("tilt");
  const distance = read("distance");
  return errors.length > 0 ? { ok: false, errors } : { ok: true, conic: { ...item, tilt, distance } };
}

export type ConicType = "circle" | "ellipse" | "parabola" | "hyperbola" | "point" | "line" | "two lines";

/** The cone's half-angle (between its axis and its side), in degrees. */
export function coneHalfAngle(item: Pick<ConicSection, "radius" | "height">): number {
  return (Math.atan2(item.radius, item.height) * 180) / Math.PI;
}

/**
 * Degrees by which a tilt may miss the parabola's and still count as it (and
 * be drawn as exactly it): the parabola's tilt is seldom a round number, so
 * a typed 63.43° or 63.4° for 63.4349…° means the parabola.
 */
export const PARABOLA_TOLERANCE = 0.05;

/** The tilt the plane of a conic is drawn with: the item's, or the parabola's exactly when it is that close to it. */
export function conicPlaneTilt(item: Pick<ResolvedConic, "radius" | "height" | "tilt">): number {
  const critical = 90 - coneHalfAngle(item);
  return Math.abs(item.tilt - critical) <= PARABOLA_TOLERANCE ? critical : item.tilt;
}

/** The curve the plane cuts from the (endless) double cone. */
export function conicType(item: Pick<ResolvedConic, "radius" | "height" | "tilt" | "distance">): ConicType {
  const critical = 90 - coneHalfAngle(item);
  const through = Math.abs(item.distance) < 1e-12;
  if (Math.abs(item.tilt - critical) <= PARABOLA_TOLERANCE) return through ? "line" : "parabola";
  if (item.tilt > critical) return through ? "two lines" : "hyperbola";
  if (through) return "point";
  return item.tilt === 0 ? "circle" : "ellipse";
}

/** The curve whose tilt (see `conicTilt`) the item has, or null for a tilt set by hand. */
export function conicCurve(item: Pick<ResolvedConic, "radius" | "height" | "tilt">): ConicCurve | null {
  if (Math.abs(item.tilt - conicTilt(item, "parabola")) <= PARABOLA_TOLERANCE) return "parabola";
  return CONIC_CURVES.find((c) => c !== "parabola" && Math.abs(conicTilt(item, c) - item.tilt) < 1e-9) ?? null;
}

/** The curves a conic's tilt can be chosen by. */
export const CONIC_CURVES = ["circle", "ellipse", "parabola", "hyperbola"] as const;
export type ConicCurve = (typeof CONIC_CURVES)[number];

/** The tilt that gives a curve of the kind asked for: 0 for a circle, half-way to the parabola for an ellipse, the side's slope for a parabola, half-way to upright for a hyperbola. */
export function conicTilt(item: Pick<ConicSection, "radius" | "height">, type: ConicCurve): number {
  const critical = 90 - coneHalfAngle(item);
  const round = (v: number) => Math.round(v * 10) / 10;
  if (type === "circle") return 0;
  if (type === "ellipse") return round(critical / 2);
  if (type === "parabola") return critical;
  return round((critical + 90) / 2);
}

/** The frame of the plane of a conic: its origin (where it meets the cone's axis, or nearest the apex), its in-plane directions u (uphill) and v (= y), and its normal. */
export interface ConicFrame {
  origin: Vec3;
  u: Vec3;
  v: Vec3;
  normal: Vec3;
}

export interface ConicGeometry {
  type: ConicType;
  frame: ConicFrame;
  plane: Plane;
  /** The double cone (apex at the origin of the shape, translated by `apex`). */
  shape: RevolutionShape;
  apex: Vec3;
  /** The curve on the cone, in the world and in the plane's coordinates (s along u, w along v); a closed curve repeats its first point. */
  curves: Vec3[][];
  curves2d: Vec2[][];
  /** The part of the plane inside the cone, as closed polygons (world and plane coordinates). */
  regions: Vec3[][];
  regions2d: Vec2[][];
}

/** Points along each piece of the curve. */
const CONIC_SAMPLES = 96;

/** The frame of the conic's plane. */
export function conicFrame(item: ResolvedConic): ConicFrame {
  const t = (conicPlaneTilt(item) * Math.PI) / 180;
  // The plane falls towards +x; (u, v, normal) is right-handed.
  const u: Vec3 = [Math.cos(t), 0, -Math.sin(t)];
  const v: Vec3 = [0, 1, 0];
  const normal: Vec3 = [Math.sin(t), 0, Math.cos(t)];
  const d = item.distance;
  return { origin: [item.x + normal[0] * d, item.y, item.z + normal[2] * d], u, v, normal };
}

/** The double cone as the profile of a solid turned around an upright axis through its apex (at the origin). */
function doubleCone(item: ConicSection): RevolutionShape {
  const { radius: r, height: h } = item;
  const frame: AxisFrame = { axis: [0, 0, 1], e1: [1, 0, 0], e2: [0, 1, 0] };
  const profile: ProfilePoint[] = [
    [0, -h],
    [r, -h],
    [0, 0],
    [r, h],
    [0, h],
  ];
  return { profile, smooth: profile.map(() => false), frame, curve: [], axisLine: [[0, 0, -h * 1.15], [0, 0, h * 1.15]], from: -h, to: h };
}

/** The double cone's mesh, its outline for a view and its inside test, in world coordinates (the apex at (x, y, z)). */
export function conicCone(item: ConicSection): { shape: RevolutionShape; apex: Vec3; mesh: SolidMesh; inside: (p: Vec3) => number; silhouette: (box: Box, toViewer: Vec3) => Vec3[][]; axisLine: [Vec3, Vec3] } {
  const shape = doubleCone(item);
  const apex: Vec3 = [item.x, item.y, item.z];
  const move = (p: Vec3): Vec3 => [p[0] + apex[0], p[1] + apex[1], p[2] + apex[2]];
  const local = revolutionMesh(shape);
  const inside = revolutionInside(shape);
  return {
    shape,
    apex,
    mesh: { ...local, vertices: local.vertices.map(move) },
    inside: (p) => inside([p[0] - apex[0], p[1] - apex[1], p[2] - apex[2]]),
    silhouette: (box, toViewer) => revolutionSilhouette(shape, box, toViewer).map((line) => line.map(move)),
    axisLine: [move(shape.axisLine[0]), move(shape.axisLine[1])],
  };
}

/**
 * The conic section of `item`: the curve where the plane meets the double
 * cone (as far as the cone reaches), and the part of the plane inside it.
 *
 * With Q = (point − apex) = d·n + s·u + w·v and k = tan(half-angle), the
 * cone is k²·Qz² = Qx² + Qy², so on the plane w² = g(s) = k²(d cos t −
 * s sin t)² − (s cos t + d sin t)², a quadratic in s. Its leading
 * coefficient k² sin² t − cos² t is negative for an ellipse, 0 for a
 * parabola and positive for a hyperbola. The cone ends where |Qz| = height.
 */
export function conicGeometry(item: ResolvedConic): ConicGeometry {
  const frame = conicFrame(item);
  const t = (conicPlaneTilt(item) * Math.PI) / 180;
  const [sin, cos] = [Math.sin(t), Math.cos(t)];
  const k = item.radius / item.height;
  const d = item.distance;
  const h = item.height;
  const a = k * k * sin * sin - cos * cos;
  const b = -2 * d * sin * cos * (k * k + 1);
  const c = d * d * (k * k * cos * cos - sin * sin);
  const g = (s: number) => a * s * s + b * s + c;
  const type = conicType(item);
  const scale = Math.max(h, item.radius, Math.abs(d));

  // Where g ≥ 0 (as intervals of s, ends marked when g = 0 there).
  type End = { s: number; root: boolean };
  const big = 1e6 * scale;
  let positive: [End, End][] = [];
  if (Math.abs(a) < 1e-12 || type === "parabola" || type === "line") {
    if (Math.abs(b) < 1e-12) positive = c >= 0 ? [[{ s: -big, root: false }, { s: big, root: false }]] : [];
    else {
      const root = -c / b;
      positive = b > 0 ? [[{ s: root, root: true }, { s: big, root: false }]] : [[{ s: -big, root: false }, { s: root, root: true }]];
    }
  } else {
    const disc = b * b - 4 * a * c;
    if (disc < 0) positive = a > 0 ? [[{ s: -big, root: false }, { s: big, root: false }]] : [];
    else {
      const q = Math.sqrt(disc);
      const [r1, r2] = [(-b - q) / (2 * a), (-b + q) / (2 * a)].sort((x, y) => x - y) as [number, number];
      positive = a < 0 ? [[{ s: r1, root: true }, { s: r2, root: true }]] : [[{ s: -big, root: false }, { s: r1, root: true }], [{ s: r2, root: true }, { s: big, root: false }]];
    }
  }
  // Within the cone: -h ≤ Qz = d cos t − s sin t ≤ h.
  const zAt = (s: number) => d * cos - s * sin;
  let lo = -big;
  let hi = big;
  if (Math.abs(sin) > 1e-12) {
    const s1 = (d * cos + h) / sin;
    const s2 = (d * cos - h) / sin;
    lo = Math.min(s1, s2);
    hi = Math.max(s1, s2);
  } else if (Math.abs(zAt(0)) > h) {
    positive = [];
  }
  const pieces: [End, End][] = [];
  for (const [p, q] of positive) {
    const from = p.s < lo ? { s: lo, root: false } : p;
    const to = q.s > hi ? { s: hi, root: false } : q;
    if (to.s - from.s > 1e-12 * scale) pieces.push([from, to]);
    else if (Math.abs(to.s - from.s) <= 1e-12 * scale && from.root && to.root) pieces.push([from, to]);
  }

  const world = ([s, w]: Vec2): Vec3 => [
    frame.origin[0] + frame.u[0] * s + frame.v[0] * w,
    frame.origin[1] + frame.u[1] * s + frame.v[1] * w,
    frame.origin[2] + frame.u[2] * s + frame.v[2] * w,
  ];
  const curves2d: Vec2[][] = [];
  const regions2d: Vec2[][] = [];
  for (const [from, to] of pieces) {
    // Points crowd towards the ends where the curve turns (g = 0).
    const ease = (x: number) => (from.root && to.root ? (1 - Math.cos(Math.PI * x)) / 2 : from.root ? x * x : to.root ? 1 - (1 - x) * (1 - x) : x);
    const ss = Array.from({ length: CONIC_SAMPLES + 1 }, (_, i) => from.s + (to.s - from.s) * ease(i / CONIC_SAMPLES));
    const ws = ss.map((s, i) => ((i === 0 && from.root) || (i === CONIC_SAMPLES && to.root) ? 0 : Math.sqrt(Math.max(0, g(s)))));
    const upper: Vec2[] = ss.map((s, i) => [s, ws[i]!]);
    const lower: Vec2[] = ss.map((s, i) => [s, -ws[i]!]);
    // A single point (the plane touches the cone only at its apex) draws nothing.
    if (to.s - from.s <= 1e-12 * scale) continue;
    // Joined where g = 0 (the tip of the curve); the open ends lie on the cone's rims.
    const back = lower.slice().reverse();
    if (from.root) curves2d.push([...back, ...upper.slice(1)]);
    else if (to.root) curves2d.push([...lower, ...upper.slice().reverse().slice(1)]);
    else curves2d.push(lower, upper);
    regions2d.push([...upper, ...back.slice(to.root ? 1 : 0, from.root ? -1 : undefined)]);
  }
  const plane: Plane = { normal: frame.normal, offset: dot(frame.normal, frame.origin) };
  const cone = doubleCone(item);
  return {
    type,
    frame,
    plane,
    shape: cone,
    apex: [item.x, item.y, item.z],
    curves: curves2d.map((line) => line.map(world)),
    curves2d,
    regions: regions2d.filter((r) => r.length >= 3).map((r) => r.map(world)),
    regions2d: regions2d.filter((r) => r.length >= 3),
  };
}

// --- errors -----------------------------------------------------------------------

/**
 * The problems with a section, in field order: the item it is of (it must
 * exist among `items` and be of the right kind), the plane of a cut, the
 * values of a slice, the tilt and distance of a conic.
 */
export function sectionFieldErrors(item: SectionItem, params: Params = {}, items: readonly Item[] = []): { field: SectionField; source: string; error: ExpressionError }[] {
  if (item.shape === "conic") {
    const r = resolveConic(item, params);
    return r.ok ? [] : r.errors;
  }
  const out: { field: SectionField; source: string; error: ExpressionError }[] = [];
  const target = sectionTarget(item, items, SECTION_TARGETS[item.shape]);
  if (!target.ok) out.push({ field: "of", source: item.of, error: target.error });
  if (item.shape === "cut") {
    const p = cutPlane(item, params);
    if (!p.ok) out.push({ field: p.field, source: p.field === "points" ? JSON.stringify(item.points) : (item.equation ?? ""), error: p.error });
  } else {
    const v = sliceValues(item.at, params);
    if (!v.ok) out.push({ field: "at", source: item.at, error: v.error });
    else if (target.ok && target.target.kind === "surface") {
      const c = compileSurface(target.target.expr, params);
      if (!c.ok) out.push({ field: "of", source: item.of, error: { message: `The surface "${item.of}" cannot be drawn: ${c.error.message}`, ...whole(item.of) } });
    }
  }
  return out;
}
