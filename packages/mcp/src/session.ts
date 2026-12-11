/**
 * The scene the MCP server holds, and the edits its tools make to it.
 *
 * Every edit is checked before it is kept: the new scene must pass the
 * scene schema, and new or changed expressions must compile. A rejected edit
 * leaves the scene as it was and explains why in one line per problem, so
 * Claude can correct itself. Expressions of items that were already there
 * are only reported (a scene with a typo is still a valid scene).
 *
 * No MCP or canvas code here, so the edits are easy to test.
 */
import {
  compileFunction,
  createScene,
  nextColor,
  nextItemId,
  parseInequality,
  parseScene,
  type Domain,
  type ExpressionError,
  type FunctionItem,
  type Item,
  type Paper,
  type RegionItem,
  type Scene,
  type ShadingStyle,
} from "@bluegraph/core";

/** The result of an edit: a one-line summary, or the problems that stopped it. */
export type EditResult = { ok: true; message: string; id?: string } | { ok: false; errors: string[] };

export interface ViewPatch {
  xMin?: number;
  xMax?: number;
  yMin?: number;
  yMax?: number;
  grid?: boolean;
  axes?: boolean;
  paper?: Paper;
  neatness?: number;
}

export interface FunctionInput {
  expr: string;
  id?: string;
  color?: string;
  domain?: Domain;
}

export interface RegionInput {
  /** The upper (or lower) graph of a "between" region. */
  f?: string;
  /** The other graph; default 0 (the x-axis). */
  g?: string;
  /** An inequality in y instead of f and g, such as `y > 2x + 1`. */
  inequality?: string;
  id?: string;
  color?: string;
  style?: ShadingStyle;
  tone?: number;
  angle?: number;
  domain?: Domain;
}

/** Fields `update_item` may change; `domain: null` removes the x-range. */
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

const FUNCTION_KEYS: readonly (keyof ItemPatch)[] = ["expr", "color", "visible", "domain"];
const REGION_KEYS: readonly (keyof ItemPatch)[] = ["f", "g", "inequality", "color", "visible", "style", "tone", "angle", "domain"];

/** Problems with an item's expressions, one line each (empty when it compiles). */
export function itemProblems(item: Item): string[] {
  const out: string[] = [];
  const check = (label: string, source: string, error: ExpressionError | null) => {
    if (error) out.push(`${item.id}: ${label} "${source}": ${describeError(source, error)}`);
  };
  if (item.kind === "function") {
    const r = compileFunction(item.expr);
    check("expression", item.expr, r.ok ? null : r.error);
  } else if (item.shape === "between") {
    const f = compileFunction(item.f);
    check("f", item.f, f.ok ? null : f.error);
    const g = compileFunction(item.g);
    check("g", item.g, g.ok ? null : g.error);
  } else {
    const r = parseInequality(item.inequality);
    check("inequality", item.inequality, r.ok ? null : r.error);
  }
  return out;
}

/** Problems with the expressions of all visible items. */
export function sceneProblems(scene: Scene): string[] {
  return scene.items.filter((i) => i.visible).flatMap(itemProblems);
}

/** The error message, with the part of the text it points at. */
function describeError(source: string, error: ExpressionError): string {
  const part = source.slice(error.start, error.end).trim();
  return part && part !== source.trim() ? `${error.message} (at "${part}")` : error.message;
}

/** Same text, ignoring spaces: `x^2` matches `x ^ 2`. */
function sameExpr(a: string, b: string): boolean {
  const norm = (s: string) => s.replace(/^\s*y\s*=/, "").replace(/\s+/g, "");
  return norm(a) === norm(b);
}

/** A short description of an item, for tool results. */
export function describeItem(item: Item): string {
  const hidden = item.visible ? "" : ", hidden";
  const domain = item.domain ? `, for ${item.domain.min ?? "-∞"} ≤ x ≤ ${item.domain.max ?? "∞"}` : "";
  if (item.kind === "function") return `${item.id}: y = ${item.expr} (${item.color}${domain}${hidden})`;
  const what = item.shape === "between" ? `between y = ${item.f} and y = ${item.g}` : item.inequality;
  return `${item.id}: region ${what} (${item.style}, tone ${item.tone}, ${item.color}${domain}${hidden})`;
}

export type SceneListener = (scene: Scene) => void;

/** Holds the scene and applies the tools' edits to it. */
export class GraphSession {
  #scene: Scene;
  readonly #listeners = new Set<SceneListener>();

  constructor(scene: Scene = createScene()) {
    this.#scene = scene;
  }

  get scene(): Scene {
    return this.#scene;
  }

  /** Calls `listener` after every change; returns a function that stops it. */
  subscribe(listener: SceneListener): () => void {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }

  /** Validates `input` and keeps it if it is a valid scene. */
  #commit(input: unknown, message: string, id?: string): EditResult {
    const parsed = parseScene(input);
    if (!parsed.ok) return { ok: false, errors: parsed.errors };
    this.#scene = parsed.scene;
    for (const listener of this.#listeners) listener(parsed.scene);
    return id === undefined ? { ok: true, message } : { ok: true, message, id };
  }

  /** An empty graph with the given settings (defaults for the rest). Keeps the seed. */
  newGraph(settings: ViewPatch = {}): EditResult {
    const { xMin, xMax, yMin, yMax, ...rest } = settings;
    const base = createScene();
    const view = { ...base.view, ...defined({ xMin, xMax, yMin, yMax }) };
    return this.#commit({ ...base, seed: this.#scene.seed, ...defined(rest), view }, `New empty graph, ${describeView(view)}.`);
  }

  /** Changes some of the view settings. */
  setView(patch: ViewPatch): EditResult {
    const { xMin, xMax, yMin, yMax, ...rest } = patch;
    const view = { ...this.#scene.view, ...defined({ xMin, xMax, yMin, yMax }) };
    return this.#commit({ ...this.#scene, ...defined(rest), view }, `View set: ${describeView(view)}.`);
  }

  addFunction(input: FunctionInput): EditResult {
    const id = input.id ?? nextItemId(this.#scene, "f");
    if (this.#has(id)) return { ok: false, errors: [`An item with id "${id}" already exists.`] };
    const item: FunctionItem = {
      id,
      kind: "function",
      expr: input.expr,
      color: input.color ?? nextColor(this.#scene),
      visible: true,
      ...(input.domain ? { domain: input.domain } : {}),
    };
    const problems = itemProblems(item);
    if (problems.length > 0) return { ok: false, errors: problems };
    return this.#commit({ ...this.#scene, items: [...this.#scene.items, item] }, `Added ${describeItem(item)}.`, id);
  }

  addRegion(input: RegionInput): EditResult {
    const hasGraphs = input.f !== undefined || input.g !== undefined;
    if (input.inequality !== undefined && hasGraphs) return { ok: false, errors: ["Give either an inequality or f (and g), not both."] };
    if (input.inequality === undefined && input.f === undefined) return { ok: false, errors: ["Give f (the area between f and g, g defaults to 0) or an inequality such as y > 2x + 1."] };
    const id = input.id ?? nextItemId(this.#scene, "r");
    if (this.#has(id)) return { ok: false, errors: [`An item with id "${id}" already exists.`] };
    const common = {
      id,
      kind: "region" as const,
      color: input.color ?? this.#regionColor(input),
      visible: true,
      style: input.style ?? "hatch",
      tone: input.tone ?? 0.5,
      angle: input.angle ?? 45,
      ...(input.domain ? { domain: input.domain } : {}),
    };
    const item: RegionItem =
      input.inequality !== undefined
        ? { ...common, shape: "inequality", inequality: input.inequality }
        : { ...common, shape: "between", f: input.f!, g: input.g ?? "0" };
    const problems = itemProblems(item);
    if (problems.length > 0) return { ok: false, errors: problems };
    return this.#commit({ ...this.#scene, items: [...this.#scene.items, item] }, `Added ${describeItem(item)}.`, id);
  }

  /** The colour of the function the region is drawn from, if there is one; else a new pencil. */
  #regionColor(input: RegionInput): string {
    const sources = [input.f, input.g].filter((s): s is string => s !== undefined);
    const match = this.#scene.items.find((i) => i.kind === "function" && sources.some((s) => sameExpr(s, i.expr)));
    return match?.color ?? nextColor(this.#scene);
  }

  /**
   * Changes fields of one item. Giving a region an `inequality` turns it into
   * an inequality region; giving an inequality region `f` (or `g`) turns it
   * into a "between" region.
   */
  updateItem(id: string, patch: ItemPatch): EditResult {
    const item = this.#scene.items.find((i) => i.id === id);
    if (!item) return { ok: false, errors: [this.#unknownId(id)] };
    const allowed = item.kind === "function" ? FUNCTION_KEYS : REGION_KEYS;
    const given = (Object.keys(patch) as (keyof ItemPatch)[]).filter((k) => patch[k] !== undefined);
    const wrong = given.filter((k) => !allowed.includes(k));
    if (wrong.length > 0) return { ok: false, errors: [`A ${item.kind} has no field ${wrong.map((k) => `"${k}"`).join(", ")}; it has ${allowed.join(", ")}.`] };
    if (given.length === 0) return { ok: false, errors: ["Nothing to change."] };
    if (patch.inequality !== undefined && (patch.f !== undefined || patch.g !== undefined)) return { ok: false, errors: ["Give either an inequality or f and g, not both."] };

    let next: Record<string, unknown> = { ...item };
    if (item.kind === "region") {
      // Switch the shape when the patch asks for the other one.
      if (item.shape === "between" && patch.inequality !== undefined) {
        const { f: _f, g: _g, ...rest } = item;
        next = { ...rest, shape: "inequality" };
      } else if (item.shape === "inequality" && (patch.f !== undefined || patch.g !== undefined)) {
        if (patch.f === undefined) return { ok: false, errors: [`${id} is an inequality region; give f as well to turn it into the region between f and g.`] };
        const { inequality: _i, ...rest } = item;
        next = { ...rest, shape: "between", g: "0" };
      }
    }
    for (const key of given) {
      if (key === "domain" && patch.domain === null) delete next.domain;
      else next[key] = patch[key];
    }
    const updated = next as Item;
    const problems = itemProblems(updated);
    if (problems.length > 0) return { ok: false, errors: problems };
    const items = this.#scene.items.map((i) => (i.id === id ? updated : i));
    return this.#commit({ ...this.#scene, items }, `Updated ${describeItem(updated)}.`, id);
  }

  removeItem(id: string): EditResult {
    if (!this.#has(id)) return { ok: false, errors: [this.#unknownId(id)] };
    return this.#commit({ ...this.#scene, items: this.#scene.items.filter((i) => i.id !== id) }, `Removed ${id}.`, id);
  }

  /** Replaces the whole scene (defaults are filled in). */
  setScene(input: unknown): EditResult {
    return this.#commit(input, "Scene replaced.");
  }

  #has(id: string): boolean {
    return this.#scene.items.some((i) => i.id === id);
  }

  #unknownId(id: string): string {
    const ids = this.#scene.items.map((i) => i.id);
    return `No item with id "${id}". ${ids.length > 0 ? `Items: ${ids.join(", ")}.` : "The graph is empty."}`;
  }
}

function describeView(v: { xMin: number; xMax: number; yMin: number; yMax: number }): string {
  return `x from ${v.xMin} to ${v.xMax}, y from ${v.yMin} to ${v.yMax}`;
}

/** The fields of `o` that are not undefined. */
function defined<T extends object>(o: T): Partial<T> {
  return Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as Partial<T>;
}
