/**
 * What the clean and the pencil look share about solids: the mesh seen from
 * the camera (which faces turn towards the viewer, tone per corner), the
 * rims and edges split into visible and hidden runs, silhouettes, and where
 * the letters at the corners go. The clean renderer draws these directly;
 * the pencil look takes the mesh into its depth buffer and decides what is
 * hidden from that, but uses the same lines and letters.
 */
import { clipPolylineToBox, clipSolidMesh, faceFacing, faceNormals, solidMesh, solidSilhouette, dot, type Projection, type Projected, type Scene, type SolidItem, type SolidMesh, type Vec3 } from "@bluegraph/core";
import { placeOutside, type BoxLabel } from "./render3d.js";

/** Height of the letters at corners, in CSS pixels. */
export const CORNER_FONT = 13;
/** Gap between a corner and its letter. */
const CORNER_GAP = 3;
/** Length of a dash and of the gap after it, in pixels, for hidden edges. */
export const DASH = 6;
export const DASH_GAP = 4;

/** A face on the screen. */
export interface ViewFace {
  corners: number[];
  points: Projected[];
  /** Darkness 0 (facing the light) … 1 per corner. */
  darkness: number[];
  /** Positive when the face turns towards the viewer. */
  facing: number;
}

/** A piece of an edge or rim on the screen, and whether the viewer sees it (clean look: by the faces next to it). */
export interface EdgeRun {
  points: Projected[];
  visible: boolean;
}

export interface SolidView {
  item: SolidItem;
  mesh: SolidMesh;
  faces: ViewFace[];
  /** Edges and rims as runs; `visible` says whether a front-facing face touches the run. */
  runs: EdgeRun[];
  /** Outlines of round solids (polylines on the screen). */
  silhouettes: Projected[][];
  labels: BoxLabel[];
  /** Mean depth of its corners (as in `Projected`, larger = nearer): the clean look paints solids back to front by it. */
  depth: number;
}

/** Darkness for a light that falls `lit` (0 … 1) straight onto a place: 1 is fully lit (bright), 0 is in shadow (dark). */
function toneFor(lit: number): number {
  // Rounding can put `lit` a hair above 1, and a negative number to a fractional power is NaN.
  // Half lit is about a third dark: only places turned well away from the light get dense tone.
  return 0.95 * Math.max(0, 1 - lit) ** 1.6;
}

/**
 * Darkness of a surface turned like `normal`: facing the light is bright,
 * turned away is dark. A surface z = f(x, y) has two sides that can both be
 * seen, so either side may face the light.
 */
export function darkness(normal: Vec3, light: Vec3): number {
  return toneFor(Math.abs(dot(normal, light)));
}

/** Darkness of the outside of a solid with outward `normal`: a closed body is only lit from outside, so a place turned away from the light is in shadow. */
export function solidDarkness(normal: Vec3, light: Vec3): number {
  return toneFor(Math.max(0, dot(normal, light)));
}

/** Half the sides of the box (the scale of its normalized coordinates). */
export function halfBox(p: Projection): Vec3 {
  const { box } = p;
  return [(box.xMax - box.xMin) / 2, (box.yMax - box.yMin) / 2, (box.zMax - box.zMin) / 2];
}

/** The visible solids of a scene. */
export function solidsOf(scene: Scene): SolidItem[] {
  return scene.items.filter((i): i is SolidItem => i.kind === "solid" && i.visible);
}

/** Looks at a solid through `p`; `light` is the direction of the light in normalized coordinates. */
export function viewSolid(item: SolidItem, p: Projection, light: Vec3): SolidView {
  // Like surfaces, solids are cut at the walls of the box.
  const mesh = clipSolidMesh(solidMesh(item), p.box);
  const half = halfBox(p);
  const projected = mesh.vertices.map(([x, y, z]) => p.project(x, y, z));
  const faces: ViewFace[] = mesh.faces.map((face) => ({
    corners: face.corners,
    points: face.corners.map((i) => projected[i]!),
    darkness: faceNormals(mesh, face, half).map((n) => solidDarkness(n, light)),
    facing: faceFacing(mesh, face, half, p.toViewer),
  }));
  const depth = projected.length === 0 ? 0 : projected.reduce((sum, q) => sum + q[2], 0) / projected.length;
  return { item, mesh, faces, runs: edgeRuns(mesh, faces, projected), silhouettes: silhouettes(item, p), labels: cornerLabels(mesh, projected), depth };
}

/** The key of the edge between two vertices. */
const edgeKey = (a: number, b: number) => (a < b ? `${a}|${b}` : `${b}|${a}`);

/** Splits the creases of a mesh into runs that are or are not touched by a face turned towards the viewer. */
function edgeRuns(mesh: SolidMesh, faces: ViewFace[], projected: Projected[]): EdgeRun[] {
  const front = new Map<string, boolean>();
  mesh.faces.forEach((face, f) => {
    const seen = faces[f]!.facing > 0;
    face.corners.forEach((a, k) => {
      const key = edgeKey(a, face.corners[(k + 1) % face.corners.length]!);
      front.set(key, (front.get(key) ?? false) || seen);
    });
  });
  const runs: EdgeRun[] = [];
  for (const line of mesh.creases) {
    let current: EdgeRun | null = null;
    for (let k = 0; k + 1 < line.length; k++) {
      const a = line[k]!;
      const b = line[k + 1]!;
      const visible = front.get(edgeKey(a, b)) ?? true;
      if (!current || current.visible !== visible) {
        current = { points: [projected[a]!], visible };
        runs.push(current);
      }
      current.points.push(projected[b]!);
    }
  }
  return runs;
}

function silhouettes(item: SolidItem, p: Projection): Projected[][] {
  return solidSilhouette(item, p.box, p.toViewer)
    .flatMap((line) => clipPolylineToBox(line, p.box))
    .map((line) => line.map(([x, y, z]) => p.project(x, y, z)));
}

/** Letters beside the corners, pushed away from the middle of the solid on the screen. */
function cornerLabels(mesh: SolidMesh, projected: Projected[]): BoxLabel[] {
  if (mesh.labels.length === 0) return [];
  const centre = projected.reduce<[number, number]>((s, q) => [s[0] + q[0] / projected.length, s[1] + q[1] / projected.length], [0, 0]);
  return mesh.labels.map(({ text, vertex }) => {
    const at = projected[vertex]!;
    let dx = at[0] - centre[0];
    let dy = at[1] - centre[1];
    const length = Math.hypot(dx, dy);
    if (length < 1e-6) {
      dx = 0;
      dy = -1;
    } else {
      dx /= length;
      dy /= length;
    }
    return placeOutside(text, CORNER_FONT, [at[0], at[1]], [dx, dy], CORNER_GAP).label;
  });
}

/** A polyline cut into dashes of `dash` pixels with `gap` pixels between them. */
export function dashPolyline(points: readonly (readonly number[])[], dash = DASH, gap = DASH_GAP): [number, number][][] {
  const out: [number, number][][] = [];
  let current: [number, number][] | null = null;
  let drawing = true;
  let left = dash;
  const first = points[0];
  if (!first) return out;
  current = [[first[0]!, first[1]!]];
  for (let i = 0; i + 1 < points.length; i++) {
    const a = points[i]!;
    const b = points[i + 1]!;
    const length = Math.hypot(b[0]! - a[0]!, b[1]! - a[1]!);
    let at = 0;
    while (length - at > left) {
      at += left;
      const t = at / length;
      const point: [number, number] = [a[0]! + (b[0]! - a[0]!) * t, a[1]! + (b[1]! - a[1]!) * t];
      if (drawing) {
        current!.push(point);
        out.push(current!);
        current = null;
      } else {
        current = [point];
      }
      drawing = !drawing;
      left = drawing ? dash : gap;
    }
    left -= length - at;
    if (drawing && current) current.push([b[0]!, b[1]!]);
  }
  if (drawing && current && current.length >= 2) out.push(current);
  return out;
}
