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
  /** Letters at the corners, placed (see `viewSolids`). */
  labels: BoxLabel[];
  /** The lettered corners: where they are on the screen and which way is away from the middle of the solid. */
  corners: Corner[];
  /** The solid as a convex body on the screen, for "what is in front of what". */
  body: Body;
  /** Mean depth of its corners (as in `Projected`, larger = nearer): the clean look paints solids back to front by it. */
  depth: number;
}

/** A lettered corner of a solid. */
export interface Corner {
  text: string;
  at: Projected;
  /** Unit direction on the screen away from the middle of the solid: the first place to try for the letter. */
  out: [number, number];
}

/**
 * A solid on the screen, for "what is in front of what": its faces that turn
 * towards the viewer, and (made when first asked) the depth of its front
 * per pixel over its bounding box.
 */
export interface Body {
  faces: Projected[][];
  grid?: { x0: number; y0: number; width: number; height: number; depth: Float32Array };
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

/** Whether a solid gets letters at its corners. */
const lettered = (item: SolidItem) => item.labels && item.shape !== "sphere" && item.shape !== "cylinder";

/**
 * The visible solids of a scene seen through `p`, with their letters placed.
 * Every lettered solid after the first gets primes (A', B', … then A'', …),
 * so no two corners share a name. A letter goes beside its corner, away
 * from the middle of its solid, but turns round the corner where that would
 * cover another letter, a tick number (`taken`), another corner or another
 * solid. A corner hidden behind another solid loses its letter, which would
 * otherwise float on that solid.
 */
export function viewSolids(scene: Scene, p: Projection, light: Vec3, taken: readonly BoxLabel[] = []): SolidView[] {
  let primes = 0;
  const views = solidsOf(scene).map((item) => {
    const view = viewSolid(item, p, light, "'".repeat(primes));
    if (lettered(item)) primes++;
    return view;
  });
  placeCornerLabels(views, taken);
  return views;
}

/** Looks at a solid through `p`; `light` is the direction of the light in normalized coordinates; `mark` goes after each letter. */
export function viewSolid(item: SolidItem, p: Projection, light: Vec3, mark = ""): SolidView {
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
  const corners = cornersOf(mesh, projected, mark);
  return {
    item,
    mesh,
    faces,
    runs: edgeRuns(mesh, faces, projected),
    silhouettes: silhouettes(item, p),
    labels: corners.map((c) => cornerLabel(c, c.out)),
    corners,
    body: { faces: faces.filter((f) => f.facing > 0).map((f) => f.points) },
    depth,
  };
}

/** The depth of the front of a body at a point of the screen, or null where the body is not. */
export function frontDepth(body: Body, x: number, y: number): number | null {
  const grid = (body.grid ??= frontGrid(body.faces));
  const ix = Math.floor(x) - grid.x0;
  const iy = Math.floor(y) - grid.y0;
  if (ix < 0 || iy < 0 || ix >= grid.width || iy >= grid.height) return null;
  const d = grid.depth[iy * grid.width + ix]!;
  return d === -Infinity ? null : d;
}

/** Rasterises the front faces at one cell per pixel (tested at cell centres, a hair generously), nearest wins. */
function frontGrid(faces: Projected[][]): NonNullable<Body["grid"]> {
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const face of faces) {
    for (const [x, y] of face) {
      minX = Math.min(minX, x);
      maxX = Math.max(maxX, x);
      minY = Math.min(minY, y);
      maxY = Math.max(maxY, y);
    }
  }
  if (!(maxX >= minX)) return { x0: 0, y0: 0, width: 0, height: 0, depth: new Float32Array(0) };
  const x0 = Math.floor(minX);
  const y0 = Math.floor(minY);
  const width = Math.floor(maxX) - x0 + 1;
  const height = Math.floor(maxY) - y0 + 1;
  const depth = new Float32Array(width * height).fill(-Infinity);
  for (const face of faces) {
    for (let k = 1; k + 1 < face.length; k++) {
      const a = face[0]!;
      const b = face[k]!;
      const c = face[k + 1]!;
      const area = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
      if (Math.abs(area) < 1e-9) continue;
      const cx0 = Math.max(0, Math.floor(Math.min(a[0], b[0], c[0])) - x0);
      const cx1 = Math.min(width - 1, Math.floor(Math.max(a[0], b[0], c[0])) - x0);
      const cy0 = Math.max(0, Math.floor(Math.min(a[1], b[1], c[1])) - y0);
      const cy1 = Math.min(height - 1, Math.floor(Math.max(a[1], b[1], c[1])) - y0);
      for (let iy = cy0; iy <= cy1; iy++) {
        const py = y0 + iy + 0.5;
        for (let ix = cx0; ix <= cx1; ix++) {
          const px = x0 + ix + 0.5;
          const wa = ((b[0] - px) * (c[1] - py) - (b[1] - py) * (c[0] - px)) / area;
          const wb = ((px - a[0]) * (c[1] - a[1]) - (py - a[1]) * (c[0] - a[0])) / area;
          const wc = 1 - wa - wb;
          if (wa < -0.002 || wb < -0.002 || wc < -0.002) continue;
          const d = wa * a[2] + wb * b[2] + wc * c[2];
          const i = iy * width + ix;
          if (d > depth[i]!) depth[i] = d;
        }
      }
    }
  }
  return { x0, y0, width, height, depth };
}

/** Turns of the first direction tried for a letter, in degrees, in the order they are tried. */
const TURNS = [0, 35, -35, 70, -70, 105, -105, 140, -140, 180];

function cornerLabel(corner: Corner, out: readonly [number, number], gap = CORNER_GAP): BoxLabel {
  return placeOutside(corner.text, CORNER_FONT, [corner.at[0], corner.at[1]], out, gap).label;
}

/** Smallest room between two letters (or a letter and a number), in pixels. */
const LETTER_ROOM = 7;

/** Places the letters of all solids (see `viewSolids`). */
function placeCornerLabels(views: SolidView[], taken: readonly BoxLabel[]): void {
  const placed: BoxLabel[] = [...taken];
  const anchors = views.flatMap((view) => view.corners.map((c) => ({ view, at: c.at })));
  for (const view of views) {
    const others = views.filter((v) => v !== view);
    const labels: BoxLabel[] = [];
    for (const corner of view.corners) {
      const [x, y, depth] = corner.at;
      if (others.some((o) => (frontDepth(o.body, x, y) ?? -Infinity) > depth + 0.02)) continue;
      // Round the corner close to it, then the same a little farther out.
      const candidates = [CORNER_GAP, CORNER_GAP + 6].flatMap((gap) =>
        TURNS.map((deg) => {
          const t = (deg * Math.PI) / 180;
          const [dx, dy] = corner.out;
          return cornerLabel(corner, [dx * Math.cos(t) - dy * Math.sin(t), dx * Math.sin(t) + dy * Math.cos(t)], gap);
        }),
      );
      const room = (label: BoxLabel) => Math.min(Infinity, ...placed.map((other) => apart(label, other)));
      const free = (label: BoxLabel) => room(label) >= LETTER_ROOM && !anchors.some((a) => a.at !== corner.at && inside(label, a.at[0], a.at[1], 3));
      const off = (solids: SolidView[]) => (label: BoxLabel) => !solids.some((o) => spots(label).some(([sx, sy]) => frontDepth(o.body, sx, sy) !== null));
      const offAll = off(views);
      const offOthers = off(others);
      // Best beside every solid, else at least off the others, else only clear of other letters, else where there is most room.
      const label =
        candidates.find((l) => free(l) && offAll(l)) ??
        candidates.find((l) => free(l) && offOthers(l)) ??
        candidates.find(free) ??
        candidates.reduce((best, l) => (room(l) > room(best) ? l : best));
      labels.push(label);
      placed.push(label);
    }
    view.labels = labels;
  }
}

/** How far apart two labels are (negative when they overlap). */
function apart(a: BoxLabel, b: BoxLabel): number {
  return Math.max(b.x - (a.x + a.w), a.x - (b.x + b.w), b.y - (a.y + a.size), a.y - (b.y + b.size));
}

function inside(label: BoxLabel, x: number, y: number, margin: number): boolean {
  return x > label.x - margin && x < label.x + label.w + margin && y > label.y - margin && y < label.y + label.size + margin;
}

/** The corners and the middle of a label. */
function spots(l: BoxLabel): [number, number][] {
  return [[l.x, l.y], [l.x + l.w, l.y], [l.x, l.y + l.size], [l.x + l.w, l.y + l.size], [l.x + l.w / 2, l.y + l.size / 2]];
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

/** The lettered corners, each with the direction away from the middle of the solid on the screen. */
function cornersOf(mesh: SolidMesh, projected: Projected[], mark: string): Corner[] {
  if (mesh.labels.length === 0) return [];
  const centre = projected.reduce<[number, number]>((s, q) => [s[0] + q[0] / projected.length, s[1] + q[1] / projected.length], [0, 0]);
  return mesh.labels.map(({ text, vertex }) => {
    const at = projected[vertex]!;
    const dx = at[0] - centre[0];
    const dy = at[1] - centre[1];
    const length = Math.hypot(dx, dy);
    return { text: text + mark, at, out: length < 1e-6 ? [0, -1] : [dx / length, dy / length] };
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
