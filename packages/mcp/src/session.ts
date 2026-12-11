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
  addItem,
  createScene,
  itemErrors,
  newFunction,
  newRegion,
  parseScene,
  patchFields,
  patchItem,
  removeItem,
  type ExpressionError,
  type FunctionInput,
  type Item,
  type ItemPatch,
  type Paper,
  type RegionInput,
  type Scene,
} from "@bluegraph/core";

export type { FunctionInput, ItemPatch, RegionInput } from "@bluegraph/core";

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

const LABELS = { expr: "expression", f: "f", g: "g", inequality: "inequality" } as const;

/** Problems with an item's expressions, one line each (empty when it compiles). */
export function itemProblems(item: Item): string[] {
  return itemErrors(item).map(({ field, source, error }) => `${item.id}: ${LABELS[field]} "${source}": ${describeError(source, error)}`);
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
    return this.#add(newFunction(this.#scene, input));
  }

  addRegion(input: RegionInput): EditResult {
    const hasGraphs = input.f !== undefined || input.g !== undefined;
    if (input.inequality !== undefined && hasGraphs) return { ok: false, errors: ["Give either an inequality or f (and g), not both."] };
    if (input.inequality === undefined && input.f === undefined) return { ok: false, errors: ["Give f (the area between f and g, g defaults to 0) or an inequality such as y > 2x + 1."] };
    return this.#add(newRegion(this.#scene, input));
  }

  #add(item: Item): EditResult {
    if (this.#has(item.id)) return { ok: false, errors: [`An item with id "${item.id}" already exists.`] };
    const problems = itemProblems(item);
    if (problems.length > 0) return { ok: false, errors: problems };
    return this.#commit(addItem(this.#scene, item), `Added ${describeItem(item)}.`, item.id);
  }

  /** Changes fields of one item; a region switches its shape as `patchItem` describes. */
  updateItem(id: string, patch: ItemPatch): EditResult {
    const item = this.#scene.items.find((i) => i.id === id);
    if (!item) return { ok: false, errors: [this.#unknownId(id)] };
    const allowed = patchFields(item);
    const given = (Object.keys(patch) as (keyof ItemPatch)[]).filter((k) => patch[k] !== undefined);
    const wrong = given.filter((k) => !allowed.includes(k));
    if (wrong.length > 0) return { ok: false, errors: [`A ${item.kind} has no field ${wrong.map((k) => `"${k}"`).join(", ")}; it has ${allowed.join(", ")}.`] };
    if (given.length === 0) return { ok: false, errors: ["Nothing to change."] };
    if (patch.inequality !== undefined && (patch.f !== undefined || patch.g !== undefined)) return { ok: false, errors: ["Give either an inequality or f and g, not both."] };
    if (item.kind === "region" && item.shape === "inequality" && patch.g !== undefined && patch.f === undefined) {
      return { ok: false, errors: [`${id} is an inequality region; give f as well to turn it into the region between f and g.`] };
    }
    const updated = patchItem(item, patch);
    const problems = itemProblems(updated);
    if (problems.length > 0) return { ok: false, errors: problems };
    const items = this.#scene.items.map((i) => (i.id === id ? updated : i));
    return this.#commit({ ...this.#scene, items }, `Updated ${describeItem(updated)}.`, id);
  }

  removeItem(id: string): EditResult {
    if (!this.#has(id)) return { ok: false, errors: [this.#unknownId(id)] };
    return this.#commit(removeItem(this.#scene, id), `Removed ${id}.`, id);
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
