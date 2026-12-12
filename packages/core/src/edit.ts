/**
 * Pure edits of the scene's items, shared by the app and the MCP server so
 * both follow the same rules. Every edit returns a new scene (or the same
 * scene when nothing changes) and leaves the old one untouched.
 *
 * The edits do not check expressions: the app keeps what the student is
 * typing, while the MCP server checks with `itemErrors` before it keeps an
 * edit.
 */
import { compileFunction, evaluateConstant, type ExpressionError, type Params } from "./expression.js";
import { graphFunction, resolveDomain } from "./geometry.js";
import { curveFieldErrors, type CurveField } from "./curves.js";
import { parseInequality } from "./inequality.js";
import { compileSurface } from "./space.js";
import { revolutionFieldErrors, type RevolutionField } from "./revolution.js";
import { conicCurve, conicTilt, sectionFieldErrors, type SectionField } from "./sections.js";
import { nextColor, nextItemId, nextParameterName } from "./naming.js";
import type { RegionField } from "./region.js";
import {
  CONIC_DEFAULTS,
  CURVE_RANGE_DEFAULTS,
  PARAMETER_DEFAULTS,
  REVOLUTION_DEFAULTS,
  SolidItemSchema,
  REGION_DEFAULTS,
  type ConicSection,
  type Domain,
  type FunctionItem,
  type ImplicitItem,
  type Item,
  type LabelItem,
  type ParameterItem,
  type ParametricItem,
  type PointItem,
  type PolarItem,
  type RegionItem,
  type RevolutionAxis,
  type RevolutionItem,
  type Point3,
  type Scene,
  type SectionItem,
  type SectionShape,
  type SliceAxis,
  type ShadingStyle,
  type CleanStyle,
  type SolidItem,
  type SolidShape,
  type SurfaceItem,
  type TangentItem,
} from "./scene.js";

/**
 * The editable fields of an item; `domain: null` removes the x-range. A
 * tangent's or region's graph is either an expression (`f`, `g`) or a
 * function item named by id (`fId`, `gId`): giving one drops the other.
 */
export interface ItemPatch {
  expr?: string;
  f?: string;
  g?: string;
  /** Tangent and region between graphs: the id of the function item that is the (first) graph. */
  fId?: string;
  /** Region between graphs: the id of the function item that is the second graph. */
  gId?: string;
  inequality?: string;
  color?: string;
  visible?: boolean;
  style?: ShadingStyle;
  /** Surface and solid: how the clean look draws it. */
  clean?: CleanStyle;
  tone?: number;
  angle?: number;
  domain?: Domain | null;
  /** Parameter: its one-letter name, value and slider range. */
  name?: string;
  value?: number;
  min?: number;
  max?: number;
  step?: number;
  /** Point: coordinate expressions. Label: numbers. */
  x?: string | number;
  y?: string | number;
  /** Point: text next to it (`null` removes it). */
  label?: string | null;
  /** Label: its text. */
  text?: string;
  /** Implicit curve: the equation. */
  equation?: string;
  /** Polar curve: r as an expression in theta. */
  r?: string;
  /** Parametric and polar curves: the range of t (theta), as expressions. */
  tMin?: string | number;
  tMax?: string | number;
  /** Tangent: the x of the point of tangency, as an expression. */
  at?: string;
  /** Solid: its shape, the height of its base, the sizes, and whether corners get letters. */
  shape?: SolidShape;
  z?: number;
  side?: number;
  width?: number;
  depth?: number;
  height?: number;
  radius?: number;
  sides?: number;
  labels?: boolean;
  /** Solid of revolution: the x-range (expressions), the axis, and whether the generating curve and the axis are shown. */
  from?: string | number;
  to?: string | number;
  axis?: RevolutionAxis | SliceAxis;
  curve?: boolean;
  /** Section: the id of the solid (cut) or surface (slice) it is of. */
  of?: string;
  /** Plane cut: three points of the plane (instead of `equation`). */
  points?: Point3[];
  /** Conic section: the plane's tilt (degrees from the horizontal) and distance from the apex. */
  tilt?: number | string;
  distance?: number | string;
  /** Slice and conic section: show the cutting plane. Conic section: show the curve in 2D beside the picture. */
  plane?: boolean;
  inset?: boolean;
}

const FUNCTION_FIELDS = ["expr", "color", "visible", "domain"] as const;
const REGION_FIELDS = ["f", "g", "fId", "gId", "inequality", "color", "visible", "style", "tone", "angle", "domain"] as const;
const PARAMETER_FIELDS = ["name", "value", "min", "max", "step"] as const;
const POINT_FIELDS = ["x", "y", "label", "color", "visible"] as const;
const LABEL_FIELDS = ["x", "y", "text", "color", "visible"] as const;
const TANGENT_FIELDS = ["f", "fId", "at", "color", "visible"] as const;
const IMPLICIT_FIELDS = ["equation", "color", "visible"] as const;
const PARAMETRIC_FIELDS = ["x", "y", "tMin", "tMax", "color", "visible"] as const;
const POLAR_FIELDS = ["r", "tMin", "tMax", "color", "visible"] as const;
const SURFACE_FIELDS = ["expr", "color", "style", "clean", "visible"] as const;
const REVOLUTION_FIELDS = ["expr", "from", "to", "axis", "curve", "color", "style", "clean", "visible"] as const;
const CUT_FIELDS = ["of", "equation", "points", "color", "style", "visible"] as const;
const SLICE_FIELDS = ["of", "axis", "at", "plane", "color", "style", "visible"] as const;
const CONIC_FIELDS = ["x", "y", "z", "height", "radius", "tilt", "distance", "plane", "inset", "color", "style", "visible"] as const;
const SOLID_FIELDS = ["shape", "x", "y", "z", "side", "width", "depth", "height", "radius", "sides", "labels", "color", "style", "clean", "visible"] as const;

/** The patch fields an item takes. A region takes f, g, their ids and inequality whatever its shape (see `patchItem`). */
export function patchFields(item: Item): readonly (keyof ItemPatch)[] {
  switch (item.kind) {
    case "function":
      return FUNCTION_FIELDS;
    case "region":
      return REGION_FIELDS;
    case "parameter":
      return PARAMETER_FIELDS;
    case "point":
      return POINT_FIELDS;
    case "label":
      return LABEL_FIELDS;
    case "tangent":
      return TANGENT_FIELDS;
    case "implicit":
      return IMPLICIT_FIELDS;
    case "parametric":
      return PARAMETRIC_FIELDS;
    case "polar":
      return POLAR_FIELDS;
    case "surface":
      return SURFACE_FIELDS;
    case "solid":
      return SOLID_FIELDS;
    case "revolution":
      return REVOLUTION_FIELDS;
    case "section":
      return item.shape === "cut" ? CUT_FIELDS : item.shape === "slice" ? SLICE_FIELDS : CONIC_FIELDS;
  }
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
  /** The upper (or lower) graph of a "between" region, as an expression. */
  f?: string;
  /** The other graph, as an expression; default 0 (the x-axis). */
  g?: string;
  /** The id of a function item as the first graph, instead of f; default (without f): the last function with an expression. */
  fId?: string;
  /** The id of a function item as the second graph, instead of g. */
  gId?: string;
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
  const fId = input.fId ?? (input.f === undefined ? lastFunction(scene)?.id : undefined);
  const f = fId === undefined ? (input.f ?? "") : "";
  const gId = input.gId;
  const g = gId === undefined ? (input.g ?? "0") : "0";
  const functions = scene.items.filter((i): i is FunctionItem => i.kind === "function");
  const source =
    functions.find((i) => i.id === fId || i.id === gId) ??
    functions.find((i) => i.expr.trim() !== "" && ((fId === undefined && sameExpr(f, i.expr)) || (gId === undefined && sameExpr(g, i.expr))));
  return {
    ...common,
    color: input.color ?? source?.color ?? nextColor(scene),
    shape: "between",
    ...(fId !== undefined ? { fId } : {}),
    ...(gId !== undefined ? { gId } : {}),
    f,
    g,
  };
}

/** The last function item with an expression. */
function lastFunction(scene: Scene): FunctionItem | undefined {
  return [...scene.items].reverse().find((i): i is FunctionItem => i.kind === "function" && i.expr.trim() !== "");
}

export interface ParameterInput {
  /** One letter; default: the next free one (a, b, c, …). */
  name?: string;
  /** The item id; default: the name. */
  id?: string;
  value?: number;
  min?: number;
  max?: number;
  step?: number;
}

/** A new parameter item (a slider); its id is its name unless given. */
export function newParameter(scene: Scene, input: ParameterInput = {}): ParameterItem {
  const name = input.name ?? nextParameterName(scene) ?? "a";
  const min = input.min ?? PARAMETER_DEFAULTS.min;
  const max = input.max ?? PARAMETER_DEFAULTS.max;
  const taken = scene.items.some((i) => i.id === name);
  const value = input.value ?? Math.min(max, Math.max(min, PARAMETER_DEFAULTS.value));
  return {
    id: input.id ?? (taken ? nextItemId(scene, "p") : name),
    kind: "parameter",
    name,
    value,
    min,
    max,
    step: input.step ?? PARAMETER_DEFAULTS.step,
  };
}

export interface PointInput {
  x?: string | number;
  y?: string | number;
  label?: string;
  id?: string;
  color?: string;
}

/** A new point item. */
export function newPoint(scene: Scene, input: PointInput = {}): PointItem {
  return {
    id: input.id ?? nextItemId(scene, "pt"),
    kind: "point",
    x: String(input.x ?? "0"),
    y: String(input.y ?? "0"),
    ...(input.label !== undefined && input.label !== "" ? { label: input.label } : {}),
    color: input.color ?? nextColor(scene),
    visible: true,
  };
}

export interface LabelInput {
  x?: number;
  y?: number;
  text?: string;
  id?: string;
  color?: string;
}

/** A new label item, in graphite unless given a colour. */
export function newLabel(scene: Scene, input: LabelInput = {}): LabelItem {
  const { view } = scene;
  return {
    id: input.id ?? nextItemId(scene, "l"),
    kind: "label",
    x: input.x ?? (view.xMin + view.xMax) / 2,
    y: input.y ?? (view.yMin + view.yMax) / 2,
    text: input.text ?? "",
    color: input.color ?? "#38383c",
    visible: true,
  };
}

export interface TangentInput {
  /** The graph, as an expression in x. */
  f?: string;
  /** The id of the function item to touch, instead of f; default (without f): the last function. */
  fId?: string;
  /** x of the point of tangency, as an expression (default 0). */
  at?: string | number;
  id?: string;
  /** Default: the next unused pencil, so the tangent stands out from its graph. */
  color?: string;
}

/** A new tangent item. */
export function newTangent(scene: Scene, input: TangentInput = {}): TangentItem {
  const fId = input.fId ?? (input.f === undefined ? lastFunction(scene)?.id : undefined);
  return {
    id: input.id ?? nextItemId(scene, "t"),
    kind: "tangent",
    ...(fId !== undefined ? { fId } : {}),
    f: fId === undefined ? (input.f ?? "") : "",
    at: String(input.at ?? "0"),
    color: input.color ?? nextColor(scene),
    visible: true,
  };
}

export interface ImplicitInput {
  /** For example `x^2 + y^2 = 25`. */
  equation?: string;
  id?: string;
  color?: string;
}

/** A new implicit curve. */
export function newImplicit(scene: Scene, input: ImplicitInput = {}): ImplicitItem {
  return { id: input.id ?? nextItemId(scene, "c"), kind: "implicit", equation: input.equation ?? "", color: input.color ?? nextColor(scene), visible: true };
}

export interface ParametricInput {
  x?: string;
  y?: string;
  tMin?: string | number;
  tMax?: string | number;
  id?: string;
  color?: string;
}

/** A new parametric curve (default t from 0 to 2π). */
export function newParametric(scene: Scene, input: ParametricInput = {}): ParametricItem {
  return {
    id: input.id ?? nextItemId(scene, "c"),
    kind: "parametric",
    x: input.x ?? "",
    y: input.y ?? "",
    tMin: String(input.tMin ?? CURVE_RANGE_DEFAULTS.tMin),
    tMax: String(input.tMax ?? CURVE_RANGE_DEFAULTS.tMax),
    color: input.color ?? nextColor(scene),
    visible: true,
  };
}

export interface PolarInput {
  r?: string;
  tMin?: string | number;
  tMax?: string | number;
  id?: string;
  color?: string;
}

/** A new polar curve (default theta from 0 to 2π). */
export function newPolar(scene: Scene, input: PolarInput = {}): PolarItem {
  return {
    id: input.id ?? nextItemId(scene, "c"),
    kind: "polar",
    r: input.r ?? "",
    tMin: String(input.tMin ?? CURVE_RANGE_DEFAULTS.tMin),
    tMax: String(input.tMax ?? CURVE_RANGE_DEFAULTS.tMax),
    color: input.color ?? nextColor(scene),
    visible: true,
  };
}

export interface SurfaceInput {
  /** z as an expression in x and y, e.g. `x^2 - y^2`. */
  expr?: string;
  id?: string;
  color?: string;
  /** How the pencil look shades it (default crosshatch). */
  style?: ShadingStyle;
  /** How the clean look draws it (default shaded). */
  clean?: CleanStyle;
}

/** A new surface z = f(x, y) of a 3D scene. */
export function newSurface(scene: Scene, input: SurfaceInput = {}): SurfaceItem {
  return { id: input.id ?? nextItemId(scene, "s"), kind: "surface", expr: input.expr ?? "", color: input.color ?? nextColor(scene), style: input.style ?? "crosshatch", ...(input.clean === undefined ? {} : { clean: input.clean }), visible: true };
}

export interface SolidInput {
  shape: SolidShape;
  id?: string;
  /** The middle of the base (of a sphere: its middle); default the origin. */
  x?: number;
  y?: number;
  z?: number;
  side?: number;
  width?: number;
  depth?: number;
  height?: number;
  radius?: number;
  sides?: number;
  labels?: boolean;
  color?: string;
  style?: ShadingStyle;
  /** How the clean look draws it (default shaded). */
  clean?: CleanStyle;
}

/** A new solid of a 3D scene; only the sizes that were given are stored. */
export function newSolid(scene: Scene, input: SolidInput): SolidItem {
  const sizes = Object.fromEntries((["side", "width", "depth", "height", "radius", "sides"] as const).flatMap((k) => (input[k] === undefined ? [] : [[k, input[k]]])));
  return {
    id: input.id ?? nextItemId(scene, "b"),
    kind: "solid",
    shape: input.shape,
    x: input.x ?? 0,
    y: input.y ?? 0,
    z: input.z ?? 0,
    ...sizes,
    labels: input.labels ?? true,
    color: input.color ?? nextColor(scene),
    style: input.style ?? "crosshatch",
    ...(input.clean === undefined ? {} : { clean: input.clean }),
    visible: true,
  };
}

export interface RevolutionInput {
  /** f(x): the region between its graph and the x-axis is turned. */
  expr?: string;
  /** The x-range, as numbers or expressions (default 0 to 2). */
  from?: string | number;
  to?: string | number;
  /** The axis it turns around (default x). */
  axis?: RevolutionAxis;
  /** Show the generating curve and the axis (default true). */
  curve?: boolean;
  id?: string;
  color?: string;
  style?: ShadingStyle;
  /** How the clean look draws it (default shaded). */
  clean?: CleanStyle;
}

/** A new solid of revolution of a 3D scene. */
export function newRevolution(scene: Scene, input: RevolutionInput = {}): RevolutionItem {
  return {
    id: input.id ?? nextItemId(scene, "v"),
    kind: "revolution",
    expr: input.expr ?? "",
    from: String(input.from ?? REVOLUTION_DEFAULTS.from),
    to: String(input.to ?? REVOLUTION_DEFAULTS.to),
    axis: input.axis ?? REVOLUTION_DEFAULTS.axis,
    curve: input.curve ?? true,
    color: input.color ?? nextColor(scene),
    style: input.style ?? "crosshatch",
    ...(input.clean === undefined ? {} : { clean: input.clean }),
    visible: true,
  };
}

export interface SectionInput {
  shape: SectionShape;
  /** Cut: the solid or solid of revolution; slice: the surface (default: the last one of the scene). */
  of?: string;
  /** Cut: the plane's equation, such as x + y + z = 3 (default: a plane through the middle of the solid). */
  equation?: string;
  /** Cut: three points of the plane instead of an equation. */
  points?: Point3[];
  /** Slice: x, y or z = the values of `at` (default z = 0). */
  axis?: SliceAxis;
  at?: string | number;
  /** Slice and conic: show the cutting plane (default true). */
  plane?: boolean;
  /** Conic: the apex, the size of each half of the cone, and the plane. */
  x?: number;
  y?: number;
  z?: number;
  height?: number;
  radius?: number;
  tilt?: number | string;
  distance?: number | string;
  /** Conic: the curve the tilt is chosen for when `tilt` is left out. */
  curve?: "circle" | "ellipse" | "parabola" | "hyperbola";
  /** Conic: show the curve in 2D beside the picture (default true). */
  inset?: boolean;
  id?: string;
  color?: string;
  style?: ShadingStyle;
}

/**
 * A text that is just a number becomes that number; an expression stays text.
 * So does a number still being typed ("63."), which the field must not rewrite.
 */
function plainNumber(value: number | string): number | string {
  return typeof value === "string" && value.trim() !== "" && String(Number(value)) === value.trim() && Number.isFinite(Number(value)) ? Number(value) : value;
}

/** `plainNumber` for a tilt: a number outside 0 to 90 stays text, so that it is reported like any other bad entry. */
function plainTilt(value: number | string): number | string {
  const n = plainNumber(value);
  return typeof value === "string" && typeof n === "number" && (n < 0 || n > 90) ? value : n;
}

/** A plane through about the middle of a solid, tilted so it cuts a typical section (a cube's is a hexagon). */
function middlePlane(target: Item | undefined): string {
  let centre: [number, number, number] = [0, 0, 0];
  if (target?.kind === "solid") {
    const height = target.shape === "sphere" ? 0 : target.shape === "cube" ? (target.side ?? 2) : (target.height ?? (target.shape === "cuboid" ? 2 : 3));
    centre = [target.x, target.y, target.z + height / 2];
  }
  const c = Math.round((centre[0] + centre[1] + centre[2]) * 10) / 10;
  return `x + y + z = ${c}`;
}

/** A new section of a 3D scene: a plane cut of a solid, slices of a surface, or a conic section. */
export function newSection(scene: Scene, input: SectionInput): SectionItem {
  const common = { id: input.id ?? nextItemId(scene, "sec"), kind: "section" as const, color: input.color ?? nextColor(scene), style: input.style ?? "hatch", visible: true };
  const last = (kinds: readonly string[]) => [...scene.items].reverse().find((i) => kinds.includes(i.kind));
  if (input.shape === "cut") {
    const of = input.of ?? last(["solid", "revolution"])?.id ?? "";
    const target = scene.items.find((i) => i.id === of);
    const plane = input.points ? { points: input.points.map((p) => [...p] as Point3) } : { equation: input.equation ?? middlePlane(target) };
    return { ...common, shape: "cut", of, ...plane };
  }
  if (input.shape === "slice") {
    return { ...common, shape: "slice", of: input.of ?? last(["surface"])?.id ?? "", axis: input.axis ?? "z", at: String(input.at ?? "0"), plane: input.plane ?? true };
  }
  const size = { height: input.height ?? CONIC_DEFAULTS.height, radius: input.radius ?? CONIC_DEFAULTS.radius };
  return {
    ...common,
    shape: "conic",
    x: input.x ?? 0,
    y: input.y ?? 0,
    z: input.z ?? 0,
    ...size,
    tilt: input.tilt !== undefined ? plainTilt(input.tilt) : input.curve ? conicTilt(size, input.curve) : CONIC_DEFAULTS.tilt,
    distance: plainNumber(input.distance ?? CONIC_DEFAULTS.distance),
    plane: input.plane ?? true,
    inset: input.inset ?? true,
  };
}

/** Why a solid's numbers are not usable (one line each); empty when they are. The schema's rules, in words. */
export function solidProblems(item: SolidItem): string[] {
  const parsed = SolidItemSchema.safeParse(item);
  if (parsed.success) return [];
  return parsed.error.issues.map((issue) => `${item.id}: ${issue.path.join(".") || "solid"}: ${issue.message}`);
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

/** Fields that name another item by its id. */
const REFERENCE_FIELDS = ["fId", "gId", "of"] as const;

/** Why `next` cannot be the new id of item `id` (a short name such as f, parabola or g2), or null if it can. */
export function itemIdProblem(scene: Pick<Scene, "items">, id: string, next: string): string | null {
  if (next === "") return "Give it a name.";
  if (!/^[A-Za-z][A-Za-z0-9_]*$/.test(next)) return "A name starts with a letter and has only letters, digits and _.";
  if (next.length > 24) return "That name is too long.";
  if (next !== id && scene.items.some((i) => i.id === next)) return `Something else is already called ${next}.`;
  return null;
}

/** Gives item `id` the id `next` and updates every item that names it (shadings, tangents, sections). Use `itemIdProblem` first. */
export function renameItem(scene: Scene, id: string, next: string): Scene {
  if (next === id || !scene.items.some((i) => i.id === id)) return scene;
  const items = scene.items.map((item) => {
    let out = item.id === id ? { ...item, id: next } : item;
    for (const field of REFERENCE_FIELDS) {
      if ((out as Record<string, unknown>)[field] === id) out = { ...out, [field]: next };
    }
    return out;
  });
  return { ...scene, items };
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
  let fields: readonly string[] = patchFields(item);
  if (item.kind === "region") {
    let shape = item.shape;
    if (shape === "between" && patch.inequality !== undefined) {
      shape = "inequality";
      delete next.f;
      delete next.g;
      delete next.fId;
      delete next.gId;
    } else if (shape === "inequality" && (patch.f !== undefined || patch.fId !== undefined)) {
      shape = "between";
      delete next.inequality;
      next.f = "";
      next.g = "0";
    }
    next.shape = shape;
    fields = REGION_FIELDS.filter((k) => (shape === "between" ? k !== "inequality" : k !== "f" && k !== "g" && k !== "fId" && k !== "gId"));
  }
  if (item.kind === "region" || item.kind === "tangent") {
    // A graph is an expression or a function item: giving one drops the other.
    const pairs = [["f", "fId", ""], ["g", "gId", "0"]] as const;
    for (const [expr, id, empty] of item.kind === "tangent" ? pairs.slice(0, 1) : pairs) {
      if (patch[id] !== undefined) next[expr] = empty;
      else if (patch[expr] !== undefined) delete next[id];
    }
  }
  if (item.kind === "section" && item.shape === "cut") {
    // A cut's plane is an equation or three points: giving one drops the other.
    if (patch.points !== undefined) delete next.equation;
    else if (patch.equation !== undefined) delete next.points;
  }
  for (const key of fields) {
    const value = patch[key as keyof ItemPatch];
    if (value === undefined) continue;
    if (value === null && (key === "domain" || key === "label")) delete next[key];
    else if (key === "domain") next.domain = { ...(value as Domain) };
    else if ((key === "x" || key === "y") && (item.kind === "point" || item.kind === "parametric")) next[key] = String(value);
    else if (key === "tMin" || key === "tMax" || key === "from" || key === "to") next[key] = String(value);
    else if ((key === "x" || key === "y") && (item.kind === "label" || item.kind === "solid" || item.kind === "section")) next[key] = typeof value === "string" ? Number(value) : value;
    else if (key === "at" && item.kind === "section") next.at = String(value);
    else if (key === "tilt") next.tilt = plainTilt(value as number | string);
    else if (key === "distance") next.distance = plainNumber(value as number | string);
    else if (key === "points") next.points = (value as Point3[]).map((p) => [...p]);
    else next[key] = value;
  }
  if (item.kind === "section" && item.shape === "conic" && patch.tilt === undefined && (patch.height !== undefined || patch.radius !== undefined)) {
    // A plane chosen for a curve (a parabola, say) keeps giving that curve when the cone changes.
    const curve = typeof item.tilt === "number" ? conicCurve({ ...item, tilt: item.tilt }) : null;
    if (curve) next.tilt = conicTilt(next as ConicSection, curve);
  }
  if (item.kind === "parameter" && patch.value === undefined) {
    // Narrowing the slider's range pulls the value in.
    const { min, max, value } = next as { min: number; max: number; value: number };
    if (min < max) next.value = Math.min(max, Math.max(min, value));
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
    // A function item named by id gives its expression.
    const exprOf = (fid: string | undefined, expr: string) => (fid === undefined ? expr : (scene.items.find((i): i is FunctionItem => i.id === fid && i.kind === "function")?.expr ?? ""));
    const f = exprOf(item.fId, item.f).trim();
    const g = exprOf(item.gId, item.g).trim() || "0";
    return updateItem(scene, id, { inequality: f === "" ? "" : `${g} <= y <= ${f}` });
  }
  const parsed = parseInequality(item.inequality);
  const lower = parsed.ok ? parsed.inequality.lower?.source : undefined;
  const upper = parsed.ok ? parsed.inequality.upper?.source : undefined;
  return updateItem(scene, id, { f: upper ?? lower ?? "", g: upper !== undefined && lower !== undefined ? lower : "0" });
}

/** A text field of an item that holds an expression. */
export type ItemField = "expr" | RegionField | "x" | "y" | "at" | CurveField | RevolutionField | SectionField;

/** An expression of an item that cannot be read. */
export interface FieldError {
  field: ItemField;
  /** The text of the field. */
  source: string;
  error: ExpressionError;
}

/**
 * The expressions of `item` that cannot be read, in field order. An empty text
 * counts as an error. `params` are the scene's parameters (see `sceneParams`):
 * an expression may use their names. A section is checked against the
 * scene's `items` (the solid or surface it is of must be there).
 */
export function itemErrors(item: Item, params: Params = {}, items: readonly Item[] = []): FieldError[] {
  if (item.kind === "implicit" || item.kind === "parametric" || item.kind === "polar") return curveFieldErrors(item, params);
  if (item.kind === "section") return sectionFieldErrors(item, params, items);
  if (item.kind === "revolution") return revolutionFieldErrors(item, params);
  const out: FieldError[] = [];
  // A graph that is a function item named by id: the error is on the id.
  const graph = (expr: "f" | "g", id: "fId" | "gId", fid: string | undefined, source: string) => {
    if (fid === undefined) return check(expr, source);
    const r = graphFunction(fid, "", items, params);
    if (!r.ok) out.push({ field: id, source: fid, error: r.error });
  };
  const check = (field: ItemField, source: string) => {
    const r =
      field === "inequality"
        ? parseInequality(source, params)
        : field === "x" || field === "y" || field === "at"
          ? evaluateConstant(source, params)
          : item.kind === "surface"
            ? compileSurface(source, params)
            : compileFunction(source, params);
    if (!r.ok) out.push({ field, source, error: r.error });
  };
  switch (item.kind) {
    case "function":
    case "surface":
      check("expr", item.expr);
      break;
    case "region":
      if (item.shape === "between") {
        graph("f", "fId", item.fId, item.f);
        graph("g", "gId", item.gId, item.g);
      } else check("inequality", item.inequality);
      break;
    case "point":
      check("x", item.x);
      check("y", item.y);
      break;
    case "tangent":
      graph("f", "fId", item.fId, item.f);
      check("at", item.at);
      break;
  }
  if (item.kind === "function" || item.kind === "region") {
    // The ends of the x-range may be expressions in the parameters.
    for (const end of ["min", "max"] as const) {
      const bound = item.domain?.[end];
      if (typeof bound !== "string") continue;
      const r = resolveDomain({ [end]: bound }, params);
      if (!r.ok) out.push({ field: end, source: bound, error: r.error });
    }
  }
  return out;
}

