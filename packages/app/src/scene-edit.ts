/**
 * Pure edits of the scene document. Every UI action goes through one of these
 * and gets a new scene back; the old one is left untouched.
 */
import { parseInequality, type Domain, type FunctionItem, type Item, type Paper, type RegionItem, type Scene, type ShadingStyle, type View } from "@bluegraph/core";

/** Coloured pencils for new functions, used in this order. */
export const PENCIL_COLORS: readonly string[] = [
  "#1f5fbf", // blue
  "#c0392b", // red
  "#2e8b57", // green
  "#d35400", // orange
  "#7d3c98", // violet
  "#8b5a2b", // brown
  "#c2185b", // magenta
  "#117a8b", // teal
];

/** The view a new scene starts with and "Reset view" goes back to. */
export const DEFAULT_VIEW: View = { xMin: -10, xMax: 10, yMin: -7, yMax: 7 };

/** The first id of the form `f1`, `f2`, … (or with another prefix) that no item uses yet. */
export function nextItemId(scene: Scene, prefix = "f"): string {
  const used = new Set(scene.items.map((i) => i.id));
  let n = 1;
  while (used.has(`${prefix}${n}`)) n++;
  return `${prefix}${n}`;
}

/** The first pencil colour no function uses yet (or the next one in the cycle). */
export function nextColor(scene: Scene): string {
  const used = new Set(scene.items.map((i) => i.color.toLowerCase()));
  return PENCIL_COLORS.find((c) => !used.has(c)) ?? PENCIL_COLORS[scene.items.length % PENCIL_COLORS.length]!;
}

/** Adds a function at the end of the list. Returns the new scene and the new item's id. */
export function addFunction(scene: Scene, expr = ""): { scene: Scene; id: string } {
  const id = nextItemId(scene);
  const item: FunctionItem = { id, kind: "function", expr, color: nextColor(scene), visible: true };
  return { scene: { ...scene, items: [...scene.items, item] }, id };
}

/**
 * Adds a shaded region at the end of the list: by default the area between
 * the last function with an expression and the x-axis, in that function's
 * colour. Returns the new scene and the new item's id.
 */
export function addRegion(scene: Scene): { scene: Scene; id: string } {
  const id = nextItemId(scene, "r");
  const source = [...scene.items].reverse().find((i): i is FunctionItem => i.kind === "function" && i.expr.trim() !== "");
  const item: RegionItem = {
    id,
    kind: "region",
    shape: "between",
    f: source?.expr ?? "",
    g: "0",
    color: source?.color ?? nextColor(scene),
    visible: true,
    style: "hatch",
    tone: 0.5,
    angle: 45,
  };
  return { scene: { ...scene, items: [...scene.items, item] }, id };
}

/** The editable fields of a function item. */
export type FunctionPatch = Partial<Pick<FunctionItem, "expr" | "color" | "visible">>;

/** The editable fields of a region item; `f` and `g` apply to "between" regions, `inequality` to inequalities. */
export interface RegionPatch {
  color?: string;
  visible?: boolean;
  style?: ShadingStyle;
  tone?: number;
  angle?: number;
  /** `null` removes the x-range. */
  domain?: Domain | null;
  f?: string;
  g?: string;
  inequality?: string;
}

/** The keys each kind of item takes from a patch. */
const PATCH_KEYS = {
  function: ["expr", "color", "visible"],
  between: ["color", "visible", "style", "tone", "angle", "domain", "f", "g"],
  inequality: ["color", "visible", "style", "tone", "angle", "domain", "inequality"],
} as const;

/** Changes some fields of one item; unknown ids, and fields the item does not have, leave the scene as it is. */
export function updateItem(scene: Scene, id: string, patch: FunctionPatch | RegionPatch): Scene {
  let changed = false;
  const items = scene.items.map((item): Item => {
    if (item.id !== id) return item;
    const keys: readonly string[] = item.kind === "function" ? PATCH_KEYS.function : PATCH_KEYS[item.shape];
    const next: Record<string, unknown> = { ...item };
    for (const [key, value] of Object.entries(patch)) {
      if (!keys.includes(key) || value === undefined) continue;
      if (key === "domain" && value === null) delete next.domain;
      else next[key] = key === "domain" ? { ...(value as Domain) } : value;
    }
    if (JSON.stringify(next) !== JSON.stringify(item)) changed = true;
    return next as Item;
  });
  return changed ? { ...scene, items } : scene;
}

/**
 * Turns a region into the other shape, keeping what it can: between f and g
 * becomes g <= y <= f; an inequality becomes the region between its bounds
 * (or between its one bound and the x-axis).
 */
export function setRegionShape(scene: Scene, id: string, shape: RegionItem["shape"]): Scene {
  const items = scene.items.map((item): Item => {
    if (item.id !== id || item.kind !== "region" || item.shape === shape) return item;
    const { f: _f, g: _g, inequality: _i, shape: _s, ...common } = item as RegionItem & { f?: string; g?: string; inequality?: string };
    if (item.shape === "between") {
      const f = item.f.trim();
      const g = item.g.trim() || "0";
      return { ...common, shape: "inequality", inequality: f === "" ? "" : `${g} <= y <= ${f}` };
    }
    const parsed = parseInequality(item.inequality);
    const lower = parsed.ok ? parsed.inequality.lower?.source : undefined;
    const upper = parsed.ok ? parsed.inequality.upper?.source : undefined;
    return { ...common, shape: "between", f: upper ?? lower ?? "", g: upper !== undefined && lower !== undefined ? lower : "0" };
  });
  return items.some((item, i) => item !== scene.items[i]) ? { ...scene, items } : scene;
}

/** Removes one item. */
export function removeItem(scene: Scene, id: string): Scene {
  const items = scene.items.filter((i) => i.id !== id);
  return items.length === scene.items.length ? scene : { ...scene, items };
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
