/**
 * Pure edits of the scene's items, shared by the app and the MCP server so
 * both follow the same rules. Every edit returns a new scene (or the same
 * scene when nothing changes) and leaves the old one untouched.
 *
 * The edits do not check expressions: the app keeps what the student is
 * typing, while the MCP server checks with `itemErrors` before it keeps an
 * edit.
 */
import { compileFunction, type ExpressionError } from "./expression.js";
import { parseInequality } from "./inequality.js";
import { nextColor, nextItemId } from "./naming.js";
import type { RegionField } from "./region.js";
import { REGION_DEFAULTS, type Domain, type FunctionItem, type Item, type RegionItem, type Scene, type ShadingStyle } from "./scene.js";

/** The editable fields of an item; `domain: null` removes the x-range. */
export interface ItemPatch {
  expr?: string;
  f?: string;
  g?: string;
  inequality?: string;
  color?: string;
  visible?: boolean;
  style?: ShadingStyle;
  tone?: number;
  angle?: number;
  domain?: Domain | null;
}

const FUNCTION_FIELDS = ["expr", "color", "visible", "domain"] as const;
const REGION_FIELDS = ["f", "g", "inequality", "color", "visible", "style", "tone", "angle", "domain"] as const;

/** The patch fields an item takes. A region takes f, g and inequality whatever its shape (see `patchItem`). */
export function patchFields(item: Item): readonly (keyof ItemPatch)[] {
  return item.kind === "function" ? FUNCTION_FIELDS : REGION_FIELDS;
}

export interface FunctionInput {
  expr?: string;
  id?: string;
  color?: string;
  domain?: Domain;
}

/** A new function item: the next free id and pencil unless given. */
export function newFunction(scene: Scene, input: FunctionInput = {}): FunctionItem {
  return {
    id: input.id ?? nextItemId(scene, "f"),
    kind: "function",
    expr: input.expr ?? "",
    color: input.color ?? nextColor(scene),
    visible: true,
    ...(input.domain ? { domain: { ...input.domain } } : {}),
  };
}

export interface RegionInput {
  /** The upper (or lower) graph of a "between" region; default: the last function with an expression. */
  f?: string;
  /** The other graph; default 0 (the x-axis). */
  g?: string;
  /** An inequality in y instead of f and g, such as `y > 2x + 1`. */
  inequality?: string;
  id?: string;
  /** Default: the colour of the function the region is drawn from, else the next pencil. */
  color?: string;
  style?: ShadingStyle;
  tone?: number;
  angle?: number;
  domain?: Domain;
}

/** A new region item: an inequality if one is given, else the region between f and g. */
export function newRegion(scene: Scene, input: RegionInput = {}): RegionItem {
  const common = {
    id: input.id ?? nextItemId(scene, "r"),
    kind: "region" as const,
    visible: true,
    style: input.style ?? REGION_DEFAULTS.style,
    tone: input.tone ?? REGION_DEFAULTS.tone,
    angle: input.angle ?? REGION_DEFAULTS.angle,
    ...(input.domain ? { domain: { ...input.domain } } : {}),
  };
  if (input.inequality !== undefined) {
    return { ...common, color: input.color ?? nextColor(scene), shape: "inequality", inequality: input.inequality };
  }
  const last = [...scene.items].reverse().find((i): i is FunctionItem => i.kind === "function" && i.expr.trim() !== "");
  const f = input.f ?? last?.expr ?? "";
  const g = input.g ?? "0";
  const source = scene.items.find((i) => i.kind === "function" && i.expr.trim() !== "" && (sameExpr(f, i.expr) || sameExpr(g, i.expr)));
  return { ...common, color: input.color ?? source?.color ?? nextColor(scene), shape: "between", f, g };
}

/** Same expression text, ignoring spaces and a leading `y =`: `x^2` matches `y = x ^ 2`. */
export function sameExpr(a: string, b: string): boolean {
  const norm = (s: string) => s.replace(/^\s*y\s*=/, "").replace(/\s+/g, "");
  return norm(a) === norm(b);
}

/** Adds `item` at the end of the list. */
export function addItem(scene: Scene, item: Item): Scene {
  return { ...scene, items: [...scene.items, item] };
}

/** Removes one item. */
export function removeItem(scene: Scene, id: string): Scene {
  const items = scene.items.filter((i) => i.id !== id);
  return items.length === scene.items.length ? scene : { ...scene, items };
}

/** Changes some fields of one item (see `patchItem`); an unknown id leaves the scene as it is. */
export function updateItem(scene: Scene, id: string, patch: ItemPatch): Scene {
  let changed = false;
  const items = scene.items.map((item) => {
    if (item.id !== id) return item;
    const next = patchItem(item, patch);
    changed = next !== item;
    return next;
  });
  return changed ? { ...scene, items } : scene;
}

/**
 * The item with some fields changed; fields it does not take are ignored,
 * and the same item comes back when nothing changes. Giving a "between"
 * region an `inequality` turns it into an inequality region; giving an
 * inequality region `f` turns it into a "between" region (g defaults to 0).
 */
export function patchItem(item: Item, patch: ItemPatch): Item {
  const next: Record<string, unknown> = { ...item };
  let fields: readonly string[] = FUNCTION_FIELDS;
  if (item.kind === "region") {
    let shape = item.shape;
    if (shape === "between" && patch.inequality !== undefined) {
      shape = "inequality";
      delete next.f;
      delete next.g;
    } else if (shape === "inequality" && patch.f !== undefined) {
      shape = "between";
      delete next.inequality;
      next.g = "0";
    }
    next.shape = shape;
    fields = REGION_FIELDS.filter((k) => (shape === "between" ? k !== "inequality" : k !== "f" && k !== "g"));
  }
  for (const key of fields) {
    const value = patch[key as keyof ItemPatch];
    if (value === undefined) continue;
    if (key === "domain" && value === null) delete next.domain;
    else next[key] = key === "domain" ? { ...(value as Domain) } : value;
  }
  return JSON.stringify(next) === JSON.stringify(item) ? item : (next as Item);
}

/**
 * Turns a region into the other shape, keeping what it can: between f and g
 * becomes g <= y <= f; an inequality becomes the region between its bounds
 * (or between its one bound and the x-axis).
 */
export function setRegionShape(scene: Scene, id: string, shape: RegionItem["shape"]): Scene {
  const item = scene.items.find((i) => i.id === id);
  if (!item || item.kind !== "region" || item.shape === shape) return scene;
  if (item.shape === "between") {
    const f = item.f.trim();
    const g = item.g.trim() || "0";
    return updateItem(scene, id, { inequality: f === "" ? "" : `${g} <= y <= ${f}` });
  }
  const parsed = parseInequality(item.inequality);
  const lower = parsed.ok ? parsed.inequality.lower?.source : undefined;
  const upper = parsed.ok ? parsed.inequality.upper?.source : undefined;
  return updateItem(scene, id, { f: upper ?? lower ?? "", g: upper !== undefined && lower !== undefined ? lower : "0" });
}

/** A text field of an item that holds an expression. */
export type ItemField = "expr" | RegionField;

/** An expression of an item that cannot be read. */
export interface FieldError {
  field: ItemField;
  /** The text of the field. */
  source: string;
  error: ExpressionError;
}

/** The expressions of `item` that cannot be read, in field order. An empty text counts as an error. */
export function itemErrors(item: Item): FieldError[] {
  const fields: [ItemField, string][] =
    item.kind === "function" ? [["expr", item.expr]] : item.shape === "between" ? [["f", item.f], ["g", item.g]] : [["inequality", item.inequality]];
  return fields.flatMap(([field, source]) => {
    const r = field === "inequality" ? parseInequality(source) : compileFunction(source);
    return r.ok ? [] : [{ field, source, error: r.error }];
  });
}
