/**
 * Basic solids: cube, cuboid, prism, pyramid, cylinder, cone and sphere as
 * triangle/polygon meshes in maths coordinates, with the lines a student
 * draws: the sharp edges (`creases`), and the silhouette of the round ones,
 * which depends on where they are seen from.
 *
 * Faces are listed counter-clockwise seen from outside, so a face is turned
 * towards the viewer when its normal has a positive dot product with the
 * direction to the viewer. Round faces carry their exact normals, so tone
 * and silhouettes do not depend on how finely they are cut.
 */
import { cross, dot, normalizeVector, type Vec3 } from "./space.js";
import type { Box, SolidItem, SolidShape } from "./scene.js";

/** Sizes of a solid with the defaults filled in; only the fields of its shape matter. */
export interface SolidSpec {
  shape: SolidShape;
  side: number;
  width: number;
  depth: number;
  height: number;
  radius: number;
  sides: number;
}

/** The size defaults, per shape (what a school figure looks like in a box of ±5). */
export function solidSpec(item: Pick<SolidItem, "shape" | "side" | "width" | "depth" | "height" | "radius" | "sides">): SolidSpec {
  const { shape } = item;
  const side = item.side ?? 2;
  return {
    shape,
    side,
    width: shape === "cube" ? side : (item.width ?? 3),
    depth: shape === "cube" ? side : (item.depth ?? 2),
    height: shape === "cube" ? side : (item.height ?? (shape === "cuboid" ? 2 : 3)),
    radius: item.radius ?? (shape === "sphere" ? 1.5 : 1),
    sides: item.sides ?? (shape === "prism" ? 3 : 4),
  };
}

export interface SolidFace {
  /** Indices into `vertices`, counter-clockwise seen from outside. */
  corners: number[];
  /** Outward unit normals per corner for curved faces; flat faces leave it out. */
  normals?: Vec3[];
}

export interface SolidMesh {
  vertices: Vec3[];
  faces: SolidFace[];
  /** Sharp edges and rims, as lines through vertex indices (a closed line repeats its first index). */
  creases: number[][];
  /** Letters at vertices. */
  labels: { text: string; vertex: number }[];
}

/** Segments of a round solid's rims and curved faces. */
const ROUND = 48;
/** Rings of the sphere from pole to pole (even, so the equator is a ring). */
const RINGS = 24;

/** The mesh of a solid, in world coordinates. */
export function solidMesh(item: SolidItem): SolidMesh {
  const spec = solidSpec(item);
  const at = (x: number, y: number, z: number): Vec3 => [item.x + x, item.y + y, item.z + z];
  switch (spec.shape) {
    case "cube":
    case "cuboid": {
      const [hw, hd] = [spec.width / 2, spec.depth / 2];
      return prismMesh(
        [[-hw, -hd], [hw, -hd], [hw, hd], [-hw, hd]],
        spec.height,
        item.labels,
        at,
        false,
      );
    }
    case "prism":
      return prismMesh(regularPolygon(spec.sides, spec.side), spec.height, item.labels, at, false);
    case "pyramid":
      return prismMesh(regularPolygon(spec.sides, spec.side), spec.height, item.labels, at, true);
    case "cylinder":
      return cylinderMesh(spec, at);
    case "cone":
      return coneMesh(spec, at, item.labels);
    case "sphere":
      return sphereMesh(spec, item);
  }
}

/**
 * The exact inside test of a round solid (cylinder, cone, sphere), or null
 * for a solid with flat faces, whose mesh is already exact. Used where the
 * mesh's 48-sided rims would be too coarse, such as the area of a section.
 */
export function solidContains(item: SolidItem): ((p: Vec3) => boolean) | null {
  const spec = solidSpec(item);
  const r = spec.radius;
  const h = spec.height;
  const from = (p: Vec3): Vec3 => [p[0] - item.x, p[1] - item.y, p[2] - item.z];
  switch (spec.shape) {
    case "cylinder":
      return (p) => {
        const [x, y, z] = from(p);
        return z >= 0 && z <= h && Math.hypot(x, y) <= r;
      };
    case "cone":
      return (p) => {
        const [x, y, z] = from(p);
        return z >= 0 && z <= h && Math.hypot(x, y) <= r * (1 - z / h);
      };
    case "sphere":
      return (p) => Math.hypot(...from(p)) <= r;
    default:
      return null;
  }
}

/** Corners of a regular polygon of edge `side` around the origin, counter-clockwise; squares come out axis-parallel. */
export function regularPolygon(n: number, side: number): [number, number][] {
  const r = side / (2 * Math.sin(Math.PI / n));
  const out: [number, number][] = [];
  for (let k = 0; k < n; k++) {
    const angle = (2 * Math.PI * k) / n - Math.PI / 2 + Math.PI / n;
    out.push([r * Math.cos(angle), r * Math.sin(angle)]);
  }
  return out;
}

const LETTERS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";

/** A prism with the given base (or a pyramid when `apex`): bottom corners first, then the top ones (or the apex, called S). */
function prismMesh(base: readonly (readonly [number, number])[], height: number, labels: boolean, at: (x: number, y: number, z: number) => Vec3, apex: boolean): SolidMesh {
  const n = base.length;
  const vertices: Vec3[] = base.map(([x, y]) => at(x, y, 0));
  const faces: SolidFace[] = [{ corners: Array.from({ length: n }, (_, i) => n - 1 - i) }];
  const creases: number[][] = [];
  for (let i = 0; i < n; i++) creases.push([i, (i + 1) % n]);
  if (apex) {
    vertices.push(at(0, 0, height));
    for (let i = 0; i < n; i++) {
      faces.push({ corners: [i, (i + 1) % n, n] });
      creases.push([i, n]);
    }
  } else {
    for (const [x, y] of base) vertices.push(at(x, y, height));
    faces.push({ corners: Array.from({ length: n }, (_, i) => n + i) });
    for (let i = 0; i < n; i++) {
      faces.push({ corners: [i, (i + 1) % n, n + ((i + 1) % n), n + i] });
      creases.push([n + i, n + ((i + 1) % n)], [i, n + i]);
    }
  }
  const names = labels ? vertices.map((_, i) => ({ text: apex && i === n ? "S" : (LETTERS[i] ?? ""), vertex: i })) : [];
  return { vertices, faces, creases, labels: names };
}

function ring(count: number, radius: number, z: number, at: (x: number, y: number, z: number) => Vec3): Vec3[] {
  return Array.from({ length: count }, (_, i) => {
    const a = (2 * Math.PI * i) / count;
    return at(radius * Math.cos(a), radius * Math.sin(a), z);
  });
}

function cylinderMesh(spec: SolidSpec, at: (x: number, y: number, z: number) => Vec3): SolidMesh {
  const n = ROUND;
  const vertices = [...ring(n, spec.radius, 0, at), ...ring(n, spec.radius, spec.height, at)];
  const radial = (i: number): Vec3 => [Math.cos((2 * Math.PI * i) / n), Math.sin((2 * Math.PI * i) / n), 0];
  const faces: SolidFace[] = [{ corners: Array.from({ length: n }, (_, i) => n - 1 - i) }, { corners: Array.from({ length: n }, (_, i) => n + i) }];
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    faces.push({ corners: [i, j, n + j, n + i], normals: [radial(i), radial(j), radial(j), radial(i)] });
  }
  const closed = (from: number) => [...Array.from({ length: n }, (_, i) => from + i), from];
  return { vertices, faces, creases: [closed(0), closed(n)], labels: [] };
}

function coneMesh(spec: SolidSpec, at: (x: number, y: number, z: number) => Vec3, labels: boolean): SolidMesh {
  const n = ROUND;
  const vertices = [...ring(n, spec.radius, 0, at), at(0, 0, spec.height)];
  const faces: SolidFace[] = [{ corners: Array.from({ length: n }, (_, i) => n - 1 - i) }];
  const normal = (angle: number): Vec3 => normalizeVector([spec.height * Math.cos(angle), spec.height * Math.sin(angle), spec.radius]);
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    const a = (2 * Math.PI * i) / n;
    const b = (2 * Math.PI * (i + 1)) / n;
    faces.push({ corners: [i, j, n], normals: [normal(a), normal(b), normal((a + b) / 2)] });
  }
  return { vertices, faces, creases: [[...Array.from({ length: n }, (_, i) => i), 0]], labels: labels ? [{ text: "S", vertex: n }] : [] };
}

function sphereMesh(spec: SolidSpec, item: SolidItem): SolidMesh {
  const n = ROUND;
  const m = RINGS;
  const r = spec.radius;
  const c: Vec3 = [item.x, item.y, item.z];
  const unit = (phi: number, theta: number): Vec3 => [Math.sin(phi) * Math.cos(theta), Math.sin(phi) * Math.sin(theta), Math.cos(phi)];
  const point = (u: Vec3): Vec3 => [c[0] + r * u[0], c[1] + r * u[1], c[2] + r * u[2]];
  // The poles are single vertices (0 = top, 1 = bottom); ring j (1 … m-1) follows.
  const vertices: Vec3[] = [point([0, 0, 1]), point([0, 0, -1])];
  for (let j = 1; j < m; j++) for (let i = 0; i < n; i++) vertices.push(point(unit((Math.PI * j) / m, (2 * Math.PI * i) / n)));
  const index = (j: number, i: number) => (j === 0 ? 0 : j === m ? 1 : 2 + (j - 1) * n + (i % n));
  const faces: SolidFace[] = [];
  for (let j = 0; j < m; j++) {
    for (let i = 0; i < n; i++) {
      const spots: [number, number][] = [[j, i], [j + 1, i], [j + 1, i + 1], [j, i + 1]];
      const keep = spots.filter(([jj, ii], k) => {
        const [pj, pi] = spots[(k + 3) % 4]!;
        return index(jj, ii) !== index(pj, pi);
      });
      faces.push({ corners: keep.map(([jj, ii]) => index(jj, ii)), normals: keep.map(([jj, ii]) => unit((Math.PI * jj) / m, (2 * Math.PI * ii) / n)) });
    }
  }
  const equator = Array.from({ length: n }, (_, i) => index(m / 2, i));
  return { vertices, faces, creases: [[...equator, equator[0]!]], labels: [] };
}

/**
 * The lines where a round solid turns away from a viewer who looks along
 * `toViewer` (in the box's normalized coordinates, as in `Projection`), as
 * polylines of world points: the two outermost lines of a cylinder, the two
 * lines from a cone's apex to its base rim, and the great circle of a sphere.
 * Solids with corners have none (their edges are the outline). Because the
 * box is drawn as a cube, a normal n (world) appears as (n·half) in
 * normalized coordinates, and a surface point is on the outline where that
 * is perpendicular to the viewing direction.
 */
export function solidSilhouette(item: SolidItem, box: Box, toViewer: Vec3): Vec3[][] {
  const spec = solidSpec(item);
  const g: Vec3 = [((box.xMax - box.xMin) / 2) * toViewer[0], ((box.yMax - box.yMin) / 2) * toViewer[1], ((box.zMax - box.zMin) / 2) * toViewer[2]];
  const at = (x: number, y: number, z: number): Vec3 => [item.x + x, item.y + y, item.z + z];
  const rim = (angle: number, z: number): Vec3 => at(spec.radius * Math.cos(angle), spec.radius * Math.sin(angle), z);
  const phi = Math.atan2(g[1], g[0]);
  const flat = Math.hypot(g[0], g[1]);
  switch (spec.shape) {
    case "cylinder": {
      if (flat < 1e-9) return [];
      return [phi + Math.PI / 2, phi - Math.PI / 2].map((a) => [rim(a, 0), rim(a, spec.height)]);
    }
    case "cone": {
      // The side normal is (h cos t, h sin t, r): h·flat·cos(t - phi) + r·g_z = 0.
      const ratio = (-spec.radius * g[2]) / (spec.height * flat);
      if (flat < 1e-9 || Math.abs(ratio) >= 1) return [];
      const apex = at(0, 0, spec.height);
      const spread = Math.acos(ratio);
      return [phi + spread, phi - spread].map((a) => [rim(a, 0), apex]);
    }
    case "sphere": {
      const axis = normalizeVector(g);
      const helper: Vec3 = Math.abs(axis[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0];
      const e1 = normalizeVector(cross(axis, helper));
      const e2 = cross(axis, e1);
      const out: Vec3[] = [];
      for (let k = 0; k <= ROUND * 2; k++) {
        const t = (2 * Math.PI * k) / (ROUND * 2);
        const c = Math.cos(t);
        const s = Math.sin(t);
        out.push(at(spec.radius * (c * e1[0] + s * e2[0]), spec.radius * (c * e1[1] + s * e2[1]), spec.radius * (c * e1[2] + s * e2[2])));
      }
      return [out];
    }
    default:
      return [];
  }
}

/** The outward normal of a face in the box's normalized coordinates (`half` = half the box's sides): from its corner normals or, for a flat face, its own. */
export function faceNormals(mesh: SolidMesh, face: SolidFace, half: Vec3): Vec3[] {
  const scaled = (n: Vec3): Vec3 => normalizeVector([n[0] * half[0], n[1] * half[1], n[2] * half[2]]);
  if (face.normals) return face.normals.map(scaled);
  const points = face.corners.map((i) => mesh.vertices[i]!);
  let nx = 0;
  let ny = 0;
  let nz = 0;
  for (let i = 0; i < points.length; i++) {
    const a = points[i]!;
    const b = points[(i + 1) % points.length]!;
    // Newell's method in normalized coordinates.
    const [ax, ay, az] = [a[0] / half[0], a[1] / half[1], a[2] / half[2]];
    const [bx, by, bz] = [b[0] / half[0], b[1] / half[1], b[2] / half[2]];
    nx += (ay - by) * (az + bz);
    ny += (az - bz) * (ax + bx);
    nz += (ax - bx) * (ay + by);
  }
  const n = normalizeVector([nx, ny, nz]);
  return face.corners.map(() => n);
}

/** Whether a face turns towards a viewer in direction `toViewer` (normalized coordinates); the dot product of its middle normal with `toViewer`. */
export function faceFacing(mesh: SolidMesh, face: SolidFace, half: Vec3, toViewer: Vec3): number {
  const normals = faceNormals(mesh, face, half);
  const sum: Vec3 = normals.reduce<Vec3>((s, n) => [s[0] + n[0], s[1] + n[1], s[2] + n[2]], [0, 0, 0]);
  return dot(sum, toViewer) / normals.length;
}

/** A wall of the box: points with `side · (p[axis] − value) ≤ 0` are inside. */
interface Wall {
  axis: 0 | 1 | 2;
  value: number;
  side: 1 | -1;
}

function wallsOf(box: Box): Wall[] {
  return [
    { axis: 0, value: box.xMin, side: -1 },
    { axis: 0, value: box.xMax, side: 1 },
    { axis: 1, value: box.yMin, side: -1 },
    { axis: 1, value: box.yMax, side: 1 },
    { axis: 2, value: box.zMin, side: -1 },
    { axis: 2, value: box.zMax, side: 1 },
  ];
}

/** How far inside a wall a point is (negative: outside). */
const inside = (w: Wall, p: Vec3) => w.side * (w.value - p[w.axis]);

/** Tolerance for "on a wall", from the size of the box. */
function tolerance(box: Box): number {
  return 1e-9 * Math.max(box.xMax - box.xMin, box.yMax - box.yMin, box.zMax - box.zMin);
}

/**
 * The part of a solid inside the box, like a surface is cut at the top and
 * bottom of the box. Where a wall cuts it, the cut becomes a flat face (a
 * cap) whose outline is a crease, so a student sees where the solid was
 * cut. Letters stay only at corners inside the box. A solid inside the box
 * comes back unchanged. For a convex solid (no `insideOf`) the cap on a wall
 * is that wall cut by the planes of all faces. A solid that need not be
 * convex gives `insideOf`, how far a point is inside it (negative outside):
 * its caps are traced on a grid over the wall (marching squares), and the
 * cut outline is where its faces meet the wall.
 */
export function clipSolidMesh(mesh: SolidMesh, box: Box, insideOf?: (p: Vec3) => number): SolidMesh {
  const eps = tolerance(box);
  const walls = wallsOf(box).filter((w) => mesh.vertices.some((v) => inside(w, v) < -eps));
  if (walls.length === 0) return mesh;
  const vertices = mesh.vertices.slice();
  const cuts = new Map<string, number>();
  /** The point where the segment between two vertices crosses a wall; the same for every face and crease that share the segment. */
  const cut = (a: number, b: number, wall: number): number => {
    const [lo, hi] = a < b ? [a, b] : [b, a];
    const w = walls[wall]!;
    const sLo = inside(w, vertices[lo]!);
    const sHi = inside(w, vertices[hi]!);
    if (Math.abs(sLo) <= eps) return lo;
    if (Math.abs(sHi) <= eps) return hi;
    const key = `${lo}|${hi}|${wall}`;
    let index = cuts.get(key);
    if (index === undefined) {
      const t = sLo / (sLo - sHi);
      const p = vertices[lo]!;
      const q = vertices[hi]!;
      const point: [number, number, number] = [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t, p[2] + (q[2] - p[2]) * t];
      // Exactly on the wall, so caps find it.
      point[w.axis] = w.value;
      index = vertices.length;
      vertices.push(point);
      cuts.set(key, index);
    }
    return index;
  };
  const isIn = (wall: number, v: number) => inside(walls[wall]!, vertices[v]!) >= -eps;

  // Faces, wall by wall (Sutherland–Hodgman), carrying the corner normals of round faces along.
  const faces: SolidFace[] = [];
  for (const face of mesh.faces) {
    let corners = face.corners.map((v, k) => ({ v, n: face.normals?.[k] }));
    for (let wall = 0; wall < walls.length && corners.length >= 3; wall++) {
      const out: typeof corners = [];
      for (let k = 0; k < corners.length; k++) {
        const prev = corners[(k + corners.length - 1) % corners.length]!;
        const cur = corners[k]!;
        const curIn = isIn(wall, cur.v);
        if (curIn !== isIn(wall, prev.v)) {
          const v = cut(prev.v, cur.v, wall);
          const w = walls[wall]!;
          const sp = inside(w, vertices[prev.v]!);
          const t = sp / (sp - inside(w, vertices[cur.v]!));
          const n = prev.n && cur.n ? normalizeVector([prev.n[0] + (cur.n[0] - prev.n[0]) * t, prev.n[1] + (cur.n[1] - prev.n[1]) * t, prev.n[2] + (cur.n[2] - prev.n[2]) * t]) : undefined;
          out.push({ v, n });
        }
        if (curIn) out.push(cur);
      }
      corners = out.filter((c, k) => c.v !== out[(k + out.length - 1) % out.length]!.v);
    }
    if (corners.length < 3) continue;
    faces.push(face.normals ? { corners: corners.map((c) => c.v), normals: corners.map((c) => c.n!) } : { corners: corners.map((c) => c.v) });
  }

  // Creases: each segment wall by wall.
  const segments: [number, number][] = [];
  for (const line of mesh.creases) {
    for (let k = 0; k + 1 < line.length; k++) {
      let a = line[k]!;
      let b = line[k + 1]!;
      let keep = true;
      for (let wall = 0; wall < walls.length && keep; wall++) {
        const aIn = isIn(wall, a);
        const bIn = isIn(wall, b);
        if (!aIn && !bIn) keep = false;
        else if (!aIn) a = cut(a, b, wall);
        else if (!bIn) b = cut(a, b, wall);
      }
      if (keep && a !== b) segments.push([a, b]);
    }
  }

  const span = Math.max(box.xMax - box.xMin, box.yMax - box.yMin, box.zMax - box.zMin);
  const near = 1e-7 * span;
  const snap = (point: Vec3): number => {
    const found = vertices.findIndex((v) => Math.abs(v[0] - point[0]) <= near && Math.abs(v[1] - point[1]) <= near && Math.abs(v[2] - point[2]) <= near);
    if (found >= 0) return found;
    vertices.push(point);
    return vertices.length - 1;
  };
  if (insideOf) {
    // The cut outline: sides of the cut faces that lie on a wall.
    const onWall = (v: number) => walls.some((w) => Math.abs(inside(w, vertices[v]!)) <= eps);
    for (const face of faces) {
      face.corners.forEach((a, k) => {
        const b = face.corners[(k + 1) % face.corners.length]!;
        if (onWall(a) && onWall(b) && walls.some((w) => Math.abs(inside(w, vertices[a]!)) <= eps && Math.abs(inside(w, vertices[b]!)) <= eps)) segments.push([a, b]);
      });
    }
    for (const w of walls) {
      for (const polygon of wallCaps(box, w, insideOf)) {
        const start = vertices.length;
        for (const q of polygon) vertices.push(q);
        faces.push({ corners: polygon.map((_, k) => start + k) });
      }
    }
  } else {
    // Caps of a convex solid: each wall that cuts it, cut by the planes of all faces.
    const planes = mesh.faces.map((face) => {
      const points = face.corners.map((i) => mesh.vertices[i]!);
      const normal = newell(points);
      return { normal, offset: dot(normal, points[0]!) };
    });
    for (const w of walls) {
      let polygon = wallRectangle(box, w);
      for (const { normal, offset } of planes) {
        polygon = clipPolygon(polygon, (q) => offset - dot(normal, q), eps);
        if (polygon.length < 3) break;
      }
      if (polygon.length < 3) continue;
      const corners = polygon.map(snap).filter((v, k, all) => v !== all[(k + all.length - 1) % all.length]);
      if (corners.length < 3) continue;
      faces.push({ corners });
      corners.forEach((v, k) => segments.push([v, corners[(k + 1) % corners.length]!]));
    }
  }

  // Keep the vertices in use, each segment once.
  const used = new Map<number, number>();
  const keep = (v: number) => {
    let index = used.get(v);
    if (index === undefined) {
      index = used.size;
      used.set(v, index);
    }
    return index;
  };
  const outFaces = faces.map((f) => ({ ...f, corners: f.corners.map(keep) }));
  const seen = new Set<string>();
  const creases: number[][] = [];
  for (const [a, b] of segments) {
    const key = a < b ? `${a}|${b}` : `${b}|${a}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const last = creases[creases.length - 1];
    const ka = keep(a);
    const kb = keep(b);
    if (last && last[last.length - 1] === ka) last.push(kb);
    else creases.push([ka, kb]);
  }
  const labels = mesh.labels.filter(({ vertex }) => walls.every((_, wall) => isIn(wall, vertex))).map(({ text, vertex }) => ({ text, vertex: keep(vertex) }));
  const outVertices: Vec3[] = new Array(used.size);
  for (const [v, index] of used) outVertices[index] = vertices[v]!;
  return { vertices: outVertices, faces: outFaces, creases, labels };
}

/** Grid cells per side of a wall for the caps of a solid that need not be convex. */
const CAP_CELLS = 64;

/**
 * Where a wall of the box lies inside a solid, as small flat polygons
 * (counter-clockwise seen from outside the box): marching squares over a
 * grid on the wall, with whole runs of cells inside joined into one strip.
 */
function wallCaps(box: Box, w: Wall, insideOf: (p: Vec3) => number): Vec3[][] {
  const lo = [box.xMin, box.yMin, box.zMin];
  const hi = [box.xMax, box.yMax, box.zMax];
  const b = ((w.axis + 1) % 3) as 0 | 1 | 2;
  const c = ((w.axis + 2) % 3) as 0 | 1 | 2;
  const n = CAP_CELLS;
  const u = (i: number) => lo[b]! + ((hi[b]! - lo[b]!) * i) / n;
  const v = (j: number) => lo[c]! + ((hi[c]! - lo[c]!) * j) / n;
  const at = (s: number, t: number): Vec3 => {
    const p: [number, number, number] = [0, 0, 0];
    p[w.axis] = w.value;
    p[b] = s;
    p[c] = t;
    return p;
  };
  const values = new Float64Array((n + 1) * (n + 1));
  for (let j = 0; j <= n; j++) for (let i = 0; i <= n; i++) values[j * (n + 1) + i] = insideOf(at(u(i), v(j)));
  const value = (i: number, j: number) => values[j * (n + 1) + i]!;
  const out: Vec3[][] = [];
  // (b, c, axis) is right-handed: b → c is counter-clockwise seen from +axis.
  const orient = (polygon: Vec3[]) => (w.side > 0 ? polygon : polygon.reverse());
  for (let j = 0; j < n; j++) {
    let run = -1;
    const flush = (end: number) => {
      if (run < 0) return;
      out.push(orient([at(u(run), v(j)), at(u(end), v(j)), at(u(end), v(j + 1)), at(u(run), v(j + 1))]));
      run = -1;
    };
    for (let i = 0; i < n; i++) {
      // The cell's corners counter-clockwise in (b, c).
      const corners: [number, number][] = [[i, j], [i + 1, j], [i + 1, j + 1], [i, j + 1]];
      const inCount = corners.filter(([ci, cj]) => value(ci, cj) >= 0).length;
      if (inCount === 4) {
        if (run < 0) run = i;
        continue;
      }
      flush(i);
      if (inCount === 0) continue;
      const polygon: Vec3[] = [];
      corners.forEach(([ci, cj], k) => {
        const [di, dj] = corners[(k + 1) % 4]!;
        const a = value(ci, cj);
        const d = value(di, dj);
        if (a >= 0) polygon.push(at(u(ci), v(cj)));
        if (a >= 0 !== d >= 0) {
          const t = a / (a - d);
          polygon.push(at(u(ci) + (u(di) - u(ci)) * t, v(cj) + (v(dj) - v(cj)) * t));
        }
      });
      // A corner exactly on the outline is also the crossing next to it.
      const distinct = polygon.filter((q, k) => {
        const prev = polygon[(k + polygon.length - 1) % polygon.length]!;
        return q[b] !== prev[b] || q[c] !== prev[c];
      });
      if (distinct.length >= 3) out.push(orient(distinct));
    }
    flush(n);
  }
  return out;
}

/** The wall of the box as a rectangle, counter-clockwise seen from outside the box. */
function wallRectangle(box: Box, w: Wall): Vec3[] {
  const lo = [box.xMin, box.yMin, box.zMin];
  const hi = [box.xMax, box.yMax, box.zMax];
  const b = ((w.axis + 1) % 3) as 0 | 1 | 2;
  const c = ((w.axis + 2) % 3) as 0 | 1 | 2;
  const corner = (u: number, v: number): Vec3 => {
    const p: [number, number, number] = [0, 0, 0];
    p[w.axis] = w.value;
    p[b] = u;
    p[c] = v;
    return p;
  };
  // (b, c, axis) is right-handed, so b → c turns counter-clockwise seen from +axis.
  const square = [corner(lo[b]!, lo[c]!), corner(hi[b]!, lo[c]!), corner(hi[b]!, hi[c]!), corner(lo[b]!, hi[c]!)];
  return w.side > 0 ? square : square.reverse();
}

/** A convex polygon cut to where `inside(q) ≥ 0`. */
function clipPolygon(polygon: Vec3[], insideOf: (q: Vec3) => number, eps: number): Vec3[] {
  const out: Vec3[] = [];
  for (let k = 0; k < polygon.length; k++) {
    const prev = polygon[(k + polygon.length - 1) % polygon.length]!;
    const cur = polygon[k]!;
    const sp = insideOf(prev);
    const sc = insideOf(cur);
    if (sc >= -eps !== sp >= -eps) {
      const t = sp / (sp - sc);
      out.push([prev[0] + (cur[0] - prev[0]) * t, prev[1] + (cur[1] - prev[1]) * t, prev[2] + (cur[2] - prev[2]) * t]);
    }
    if (sc >= -eps) out.push(cur);
  }
  return out;
}

/** Newell's normal of a polygon (not normalized). */
function newell(points: Vec3[]): Vec3 {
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
  return [nx, ny, nz];
}

/** The parts of a polyline inside the box. */
export function clipPolylineToBox(points: readonly Vec3[], box: Box): Vec3[][] {
  const walls = wallsOf(box);
  const eps = tolerance(box);
  const out: Vec3[][] = [];
  let current: Vec3[] = [];
  const flush = () => {
    if (current.length >= 2) out.push(current);
    current = [];
  };
  for (let k = 0; k + 1 < points.length; k++) {
    const a = points[k]!;
    const b = points[k + 1]!;
    let t0 = 0;
    let t1 = 1;
    for (const w of walls) {
      const sa = inside(w, a);
      const sb = inside(w, b);
      if (sa < -eps && sb < -eps) {
        t1 = -1;
        break;
      }
      if (sa < -eps) t0 = Math.max(t0, sa / (sa - sb));
      else if (sb < -eps) t1 = Math.min(t1, sa / (sa - sb));
    }
    if (t1 <= t0) {
      flush();
      continue;
    }
    const at = (t: number): Vec3 => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
    if (t0 > 0) flush();
    if (current.length === 0) current.push(at(t0));
    current.push(at(t1));
    if (t1 < 1) flush();
  }
  flush();
  return out;
}
