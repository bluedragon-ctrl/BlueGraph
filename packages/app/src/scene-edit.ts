/**
 * Pure edits of the scene document. Every UI action goes through one of these
 * and gets a new scene back; the old one is left untouched. Item edits come
 * from `@bluegraph/core`, so the app and the MCP server follow the same rules.
 */
import { DEFAULT_VIEW, addItem, newFunction, newRegion, type Paper, type Scene, type View } from "@bluegraph/core";

export { DEFAULT_VIEW, PENCIL_COLORS, nextColor, nextItemId, removeItem, setRegionShape, updateItem, type ItemPatch } from "@bluegraph/core";

/** Adds a function at the end of the list. Returns the new scene and the new item's id. */
export function addFunction(scene: Scene, expr = ""): { scene: Scene; id: string } {
  const item = newFunction(scene, { expr });
  return { scene: addItem(scene, item), id: item.id };
}

/**
 * Adds a shaded region at the end of the list: by default the area between
 * the last function with an expression and the x-axis, in that function's
 * colour. Returns the new scene and the new item's id.
 */
export function addRegion(scene: Scene): { scene: Scene; id: string } {
  const item = newRegion(scene);
  return { scene: addItem(scene, item), id: item.id };
}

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

/** Sets the paper: plain or squared notebook paper. */
export function setPaper(scene: Scene, paper: Paper): Scene {
  return paper === scene.paper ? scene : { ...scene, paper };
}
