/**
 * What the clean and the pencil look share about solids (basic solids and
 * solids of revolution): the mesh seen from
 * the camera (which faces turn towards the viewer, tone per corner), the
 * rims and edges split into visible and hidden runs, silhouettes, and where
 * the letters at the corners go. The clean renderer draws these directly;
 * the pencil look takes the mesh into its depth buffer and decides what is
 * hidden from that, but uses the same lines and letters.
 *
 * Basic solids are convex, so a face that turns away from the viewer is
 * hidden and an edge is seen when a face next to it is. A solid of
 * revolution need not be convex (a bowl, a ring): it can hide parts of
 * itself, so its lines are split by the depth of its own front instead.
 */
import {
  clipPolylineToBox,
  clipSolidMesh,
  conicCone,
  faceNormals,
  revolutionGeometry,
  revolutionInside,
  revolutionSilhouette,
  sceneParams,
  solidMesh,
  solidSilhouette,
  dot,
  type Box,
  type ConicSection,
  type ExpressionError,
  type Params,
  type Projection,
  type Projected,
  type RevolutionItem,
  type RevolutionShape,
  type Scene,
  type SolidItem,
  type SolidMesh,
  type Vec3,
} from "@bluegraph/core";
import { placeOutside, type BoxLabel } from "./render3d.js";

/** Height of the letters at corners, in CSS pixels. */
export const CORNER_FONT = 13;
/** The colour of the cone of a conic section. */
export const CONE_COLOR = "#8795a3";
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

/** A solid item: a basic solid, a solid of revolution, or the double cone of a conic section. */
export type BodyItem = SolidItem | RevolutionItem | ConicSection;

/** A line that belongs to a solid but is not one of its edges: the generating curve of a solid of revolution (on its surface) and its axis (through it), or the axis of a cone. */
export interface BodyMark {
  kind: "curve" | "axis";
  /** On the screen, cut to the box. */
  points: Projected[];
}

export interface SolidView {
  item: BodyItem;
  /** The colour it is drawn in: its own, but a conic's cone is a neutral grey, so the section on it stands out. */
  color: string;
  /** Whether the solid is convex (a basic solid): then its faces turned towards the viewer do not cover each other. */
  convex: boolean;
  mesh: SolidMesh;
  faces: ViewFace[];
  /** Edges and rims as runs; `visible` says whether a front-facing face touches the run. */
  runs: EdgeRun[];
  /** Outlines of round solids (polylines on the screen); for a solid of revolution only the parts it does not hide itself. */
  silhouettes: Projected[][];
  /** Generating curve and axis of a solid of revolution. */
  marks: BodyMark[];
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
  /** Side of a grid cell in pixels (default 1); coarser for solids of revolution, whose many faces are slow to rasterise on every frame. */
  cell?: number;
  grid?: { x0: number; y0: number; width: number; height: number; cell: number; depth: Float32Array };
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

/** The visible solids of a scene, solids of revolution and the cones of conic sections included. */
export function solidsOf(scene: Scene): BodyItem[] {
  return scene.items.filter((i): i is BodyItem => (i.kind === "solid" || i.kind === "revolution" || (i.kind === "section" && i.shape === "conic")) && i.visible);
}

/** Whether a solid gets letters at its corners. */
const lettered = (item: BodyItem) => item.kind === "solid" && item.labels && item.shape !== "sphere" && item.shape !== "cylinder";

/** A solid of revolution, cut to the box (cached: orbiting only changes the camera). */
interface RevolutionBody {
  shape: RevolutionShape;
  mesh: SolidMesh;
}

const revolutionCache = new Map<string, { ok: true; body: RevolutionBody } | { ok: false; error: ExpressionError }>();
const REVOLUTION_CACHE_SIZE = 16;

/** The solid of revolution of `item` cut to `box`, or the problem with its texts. */
export function revolutionBody(item: RevolutionItem, box: Box, params: Params): { ok: true; body: RevolutionBody } | { ok: false; error: ExpressionError } {
  const key = JSON.stringify([item.expr, item.from, item.to, item.axis, box, params]);
  let entry = revolutionCache.get(key);
  if (entry) {
    revolutionCache.delete(key);
  } else {
    const g = revolutionGeometry(item, params);
    entry = g.ok ? { ok: true, body: { shape: g.shape, mesh: clipSolidMesh(g.mesh, box, revolutionInside(g.shape)) } } : { ok: false, error: g.error };
    if (revolutionCache.size >= REVOLUTION_CACHE_SIZE) revolutionCache.delete(revolutionCache.keys().next().value!);
  }
  revolutionCache.set(key, entry);
  return entry;
}

/** The double cone of a conic section, cut to the box, with its outline for a view and its axis (cached like solids of revolution). */
interface ConeBody {
  mesh: SolidMesh;
  silhouette: (box: Box, toViewer: Vec3) => Vec3[][];
  axisLine: [Vec3, Vec3];
}

const coneCache = new Map<string, ConeBody>();

export function coneBody(item: ConicSection, box: Box): ConeBody {
  const key = JSON.stringify([item.x, item.y, item.z, item.height, item.radius, box]);
  let entry = coneCache.get(key);
  if (entry) {
    coneCache.delete(key);
  } else {
    const cone = conicCone(item);
    entry = { mesh: clipSolidMesh(cone.mesh, box, cone.inside), silhouette: cone.silhouette, axisLine: cone.axisLine };
    if (coneCache.size >= REVOLUTION_CACHE_SIZE) coneCache.delete(coneCache.keys().next().value!);
  }
  coneCache.set(key, entry);
  return entry;
}

/** The solids of revolution of a scene that cannot be drawn, with the reason. */
export function bodyErrors(scene: Scene): { id: string; error: ExpressionError }[] {
  const params = sceneParams(scene);
  return solidsOf(scene).flatMap((item) => {
    if (item.kind !== "revolution") return [];
    const body = revolutionBody(item, scene.box, params);
    return body.ok ? [] : [{ id: item.id, error: body.error }];
  });
}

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
  const params = sceneParams(scene);
  const views = solidsOf(scene).flatMap((item) => {
    const view = viewSolid(item, p, light, "'".repeat(primes), params);
    if (lettered(item)) primes++;
    return view ? [view] : [];
  });
  placeCornerLabels(views, taken);
  return views;
}

/**
 * Looks at a solid through `p`; `light` is the direction of the light in
 * normalized coordinates; `mark` goes after each letter. A solid of
 * revolution whose texts cannot be read (see `bodyErrors`) gives null.
 */
export function viewSolid(item: SolidItem, p: Projection, light: Vec3, mark?: string, params?: Params): SolidView;
export function viewSolid(item: BodyItem, p: Projection, light: Vec3, mark?: string, params?: Params): SolidView | null;
export function viewSolid(item: BodyItem, p: Projection, light: Vec3, mark = "", params: Params = {}): SolidView | null {
  let mesh: SolidMesh;
  /** A body that need not be convex: its outline for the view, and the lines drawn with it. */
  let round: { outline: Vec3[][]; marks: { kind: BodyMark["kind"]; line: readonly Vec3[] }[] } | null = null;
  if (item.kind === "revolution") {
    const body = revolutionBody(item, p.box, params);
    if (!body.ok) return null;
    const shape: RevolutionShape = body.body.shape;
    mesh = body.body.mesh;
    round = {
      outline: revolutionSilhouette(shape, p.box, p.toViewer),
      marks: item.curve ? [{ kind: "curve", line: shape.curve }, { kind: "axis", line: shape.axisLine }] : [],
    };
  } else if (item.kind === "section") {
    // The double cone of a conic section, with its axis.
    const cone = coneBody(item, p.box);
    mesh = cone.mesh;
    round = { outline: cone.silhouette(p.box, p.toViewer), marks: [{ kind: "axis", line: cone.axisLine }] };
  } else {
    // Like surfaces, solids are cut at the walls of the box.
    mesh = clipSolidMesh(solidMesh(item), p.box);
  }
  const half = halfBox(p);
  const projected = mesh.vertices.map(([x, y, z]) => p.project(x, y, z));
  const faces: ViewFace[] = mesh.faces.map((face) => {
    const normals = faceNormals(mesh, face, half);
    // As `faceFacing`, without working out the normals again.
    const facing = normals.reduce((sum, n) => sum + dot(n, p.toViewer), 0) / normals.length;
    return { corners: face.corners, points: face.corners.map((i) => projected[i]!), darkness: normals.map((n) => solidDarkness(n, light)), facing };
  });
  const depth = projected.length === 0 ? 0 : projected.reduce((sum, q) => sum + q[2], 0) / projected.length;
  const corners = cornersOf(mesh, projected, mark);
  const body: Body = { faces: faces.filter((f) => f.facing > 0).map((f) => f.points), ...(round ? { cell: 2 } : {}) };
  const color = item.kind === "section" ? CONE_COLOR : item.color;
  if (!round) {
    return {
      item,
      color,
      convex: true,
      mesh,
      faces,
      runs: edgeRuns(mesh, faces, projected),
      silhouettes: silhouettes(solidSilhouette(item as SolidItem, p.box, p.toViewer), p),
      marks: [],
      labels: corners.map((c) => cornerLabel(c, c.out)),
      corners,
      body,
      depth,
    };
  }
  const lines = (world: readonly Vec3[]) => clipPolylineToBox(world, p.box).map((line) => line.map(([x, y, z]) => p.project(x, y, z)));
  return {
    item,
    color,
    convex: false,
    mesh,
    faces,
    runs: mesh.creases.flatMap((line) => splitByDepth(body, line.map((i) => projected[i]!))),
    silhouettes: silhouettes(round.outline, p).flatMap((line) => splitByDepth(body, line).flatMap((run) => (run.visible ? [run.points] : []))),
    marks: round.marks.flatMap(({ kind, line }) => lines(line).map((points) => ({ kind, points }))),
    labels: [],
    corners: [],
    body,
    depth,
  };
}

/** How much nearer (in box half-sides) a body's front must be to hide a point of a line. */
const HIDE_BIAS = 0.035;
/** Distance between depth tests along a line, in pixels. */
const DEPTH_STEP = 2;

/**
 * A polyline on the screen split into runs that `body` hides (its front is
 * clearly nearer) and runs it does not. As in the pencil look, the farthest
 * of the pixels around a point decides, so a line along the border of the
 * body stays seen.
 */
export function splitByDepth(body: Body, points: readonly Projected[]): EdgeRun[] {
  const hiddenAt = (x: number, y: number, depth: number) => {
    let blocker = Infinity;
    const cell = body.cell ?? 1;
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        const d = frontDepth(body, x + dx * cell, y + dy * cell);
        blocker = Math.min(blocker, d ?? -Infinity);
      }
    }
    return blocker > depth + HIDE_BIAS;
  };
  const runs: EdgeRun[] = [];
  let current: EdgeRun | null = null;
  // The line's own points, and where it goes behind the body or comes out.
  const add = (q: Projected, visible: boolean) => {
    if (!current || current.visible !== visible) {
      const last = current?.points[current.points.length - 1];
      current = { points: last ? [last] : [], visible };
      runs.push(current);
    }
    current.points.push(q);
  };
  const first = points[0];
  if (!first) return runs;
  let state = !hiddenAt(first[0], first[1], first[2]);
  add(first, state);
  for (let i = 0; i + 1 < points.length; i++) {
    const a = points[i]!;
    const b = points[i + 1]!;
    const steps = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / DEPTH_STEP));
    let before: Projected = a;
    for (let k = 1; k <= steps; k++) {
      const t = k / steps;
      const q: Projected = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
      const visible = !hiddenAt(q[0], q[1], q[2]);
      if (visible !== state) {
        // The run so far ends at the last sample of its kind; the next one starts there.
        if (current!.points[current!.points.length - 1] !== before) current!.points.push(before);
        add(q, visible);
      } else if (k === steps) {
        add(q, visible);
      }
      state = visible;
      before = q;
    }
  }
  return runs.filter((run) => run.points.length >= 2);
}

/** The depth of the front of a body at a point of the screen, or null where the body is not. */
export function frontDepth(body: Body, x: number, y: number): number | null {
  const grid = (body.grid ??= frontGrid(body.faces, body.cell ?? 1));
  const ix = Math.floor(x / grid.cell) - grid.x0;
  const iy = Math.floor(y / grid.cell) - grid.y0;
  if (ix < 0 || iy < 0 || ix >= grid.width || iy >= grid.height) return null;
  const d = grid.depth[iy * grid.width + ix]!;
  return d === -Infinity ? null : d;
}

/** Rasterises the front faces into cells of `cell` pixels (tested at cell centres, a hair generously), nearest wins. */
function frontGrid(screenFaces: Projected[][], cell: number): NonNullable<Body["grid"]> {
  // In cell units.
  const faces = cell === 1 ? screenFaces : screenFaces.map((face) => face.map(([x, y, d]): Projected => [x / cell, y / cell, d]));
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
  if (!(maxX >= minX)) return { x0: 0, y0: 0, width: 0, height: 0, cell, depth: new Float32Array(0) };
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
  return { x0, y0, width, height, cell, depth };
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

function silhouettes(lines: Vec3[][], p: Projection): Projected[][] {
  return lines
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
