/**
 * Pure edits of the scene's view and look. Every UI action goes through one of
 * these or the item edits of `@bluegraph/core` (shared with the MCP server)
 * and gets a new scene back; the old one is left untouched.
 */
import type { Box, Camera, Paper, Scene, View } from "@bluegraph/core";

/** Smallest and largest width or height of the view, so zooming cannot break the maths. */
export const MIN_VIEW_SIZE = 1e-6;
export const MAX_VIEW_SIZE = 1e7;

/** Whether `view` is a usable range: finite, ordered and not absurdly small or large. */
export function isUsableView(view: View): boolean {
  const w = view.xMax - view.xMin;
  const h = view.yMax - view.yMin;
  return [view.xMin, view.xMax, view.yMin, view.yMax].every(Number.isFinite) && w >= MIN_VIEW_SIZE && h >= MIN_VIEW_SIZE && w <= MAX_VIEW_SIZE && h <= MAX_VIEW_SIZE;
}

/** Sets the view; an unusable view leaves the scene as it is. */
export function setView(scene: Scene, view: View): Scene {
  if (!isUsableView(view)) return scene;
  const v = scene.view;
  if (v.xMin === view.xMin && v.xMax === view.xMax && v.yMin === view.yMin && v.yMax === view.yMax) return scene;
  return { ...scene, view: { ...view } };
}

/** Sets how neat the pencil drawing is (0 = loose sketch, 1 = ruler-precise), clamped to that range. */
export function setNeatness(scene: Scene, neatness: number): Scene {
  if (!Number.isFinite(neatness)) return scene;
  const value = Math.min(1, Math.max(0, neatness));
  return value === scene.neatness ? scene : { ...scene, neatness: value };
}

/** Shows or hides the grid lines (2D: at the ticks, 3D: on the back walls). */
export function setGrid(scene: Scene, grid: boolean): Scene {
  return grid === scene.grid ? scene : { ...scene, grid };
}

/** Sets the paper: plain or squared notebook paper. */
export function setPaper(scene: Scene, paper: Paper): Scene {
  return paper === scene.paper ? scene : { ...scene, paper };
}

/** Whether `box` is usable: finite, ordered and not absurdly small or large on every axis. */
export function isUsableBox(box: Box): boolean {
  return (["x", "y", "z"] as const).every((a) => {
    const min = box[`${a}Min`];
    const max = box[`${a}Max`];
    const size = max - min;
    return Number.isFinite(min) && Number.isFinite(max) && size >= MIN_VIEW_SIZE && size <= MAX_VIEW_SIZE;
  });
}

/** Sets the box of a 3D scene; an unusable box leaves the scene as it is. */
export function setBox(scene: Scene, box: Box): Scene {
  if (!isUsableBox(box)) return scene;
  const b = scene.box;
  if ((Object.keys(b) as (keyof Box)[]).every((k) => b[k] === box[k])) return scene;
  return { ...scene, box: { ...box } };
}

/**
 * The box with the same length on all three axes: the shorter ones grow about
 * their middles to the longest. A 3D box is drawn as a cube, so only then do
 * solids keep their shape.
 */
export function equalBox(box: Box): Box {
  const size = Math.max(box.xMax - box.xMin, box.yMax - box.yMin, box.zMax - box.zMin);
  const next = { ...box };
  for (const axis of ["x", "y", "z"] as const) {
    const min = box[`${axis}Min`];
    const max = box[`${axis}Max`];
    if (max - min === size) continue;
    next[`${axis}Min`] = (min + max - size) / 2;
    next[`${axis}Max`] = (min + max + size) / 2;
  }
  return next;
}

/** Sets the camera of a 3D scene. */
export function setCamera(scene: Scene, camera: Camera): Scene {
  const c = scene.camera;
  if (c.azimuth === camera.azimuth && c.elevation === camera.elevation && c.zoom === camera.zoom) return scene;
  return { ...scene, camera: { ...camera } };
}
