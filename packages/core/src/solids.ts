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
