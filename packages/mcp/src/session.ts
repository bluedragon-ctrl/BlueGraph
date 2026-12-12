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
  analyzeScene,
  createScene,
  dimensionProblem,
  formatDomain,
  formatValue,
  itemErrors,
  itemNoun,
  newFunction,
  newImplicit,
  newLabel,
  newParameter,
  newParametric,
  newPoint,
  newPolar,
  newRegion,
  newRevolution,
  newSection,
  newSolid,
  coneHalfAngle,
  conicCurve,
  conicType,
  resolveConic,
  cutGeometry,
  cutTargetMesh,
  planeEquation,
  polygonName,
  newSurface,
  newTangent,
  parseScene,
  patchFields,
  patchItem,
  removeItem,
  revolutionVolume,
  solidProblems,
  sceneParams,
  type AnalysisOptions,
  type AnalysisPoint,
  type ExpressionError,
  type FunctionInput,
  type ImplicitInput,
  type Dimension,
  type Item,
  type ItemPatch,
  type LabelInput,
  type Paper,
  type ParameterInput,
  type ParametricInput,
  type Params,
  type PointInput,
  type PolarInput,
  type RegionInput,
  type RevolutionInput,
  type Scene,
  type SectionInput,
  type SectionItem,
  type SolidInput,
  type SurfaceInput,
  type TangentInput,
} from "@bluegraph/core";

export type { FunctionInput, ImplicitInput, ItemPatch, LabelInput, ParameterInput, ParametricInput, PointInput, PolarInput, RegionInput, RevolutionInput, SectionInput, SolidInput, SurfaceInput, TangentInput } from "@bluegraph/core";

/** The result of an edit: a one-line summary, or the problems that stopped it. */
export type EditResult = { ok: true; message: string; id?: string } | { ok: false; errors: string[] };

export interface ViewPatch {
  /** 2D: the visible part of the plane. 3D: the box (with zMin, zMax). */
  xMin?: number;
  xMax?: number;
  yMin?: number;
  yMax?: number;
  zMin?: number;
  zMax?: number;
  /** 3D: the camera. */
  azimuth?: number;
  elevation?: number;
  zoom?: number;
  grid?: boolean;
  axes?: boolean;
  paper?: Paper;
  neatness?: number;
}

const LABELS = { expr: "expression", f: "f", g: "g", fId: "fId", gId: "gId", min: "domain min", max: "domain max", inequality: "inequality", x: "x", y: "y", at: "at", equation: "equation", r: "r", tMin: "tMin", tMax: "tMax", from: "from", to: "to", of: "of", points: "points", tilt: "tilt", distance: "distance" } as const;

/** Problems with an item's expressions, one line each (empty when it compiles). `params` are the scene's parameters, `items` its items (a section must be of one of them). */
export function itemProblems(item: Item, params: Params = {}, items: readonly Item[] = []): string[] {
  if (item.kind === "solid") return solidProblems(item);
  return itemErrors(item, params, items).map(({ field, source, error }) => {
    const unknown = /^Unknown name "(\w)"/.exec(error.message);
    const hint = unknown && !(unknown[1]! in params) ? " (add a parameter with that name first)" : "";
    return `${item.id}: ${LABELS[field]} "${source}": ${describeError(source, error)}${hint}`;
  });
}

/** A graph as text: "f1 (y = x^2)" for a function named by id, else "y = x^2". */
function graphName(id: string | undefined, expr: string, scene?: Pick<Scene, "items">): string {
  if (id === undefined) return `y = ${expr}`;
  const target = scene?.items.find((i) => i.id === id);
  return target?.kind === "function" ? `${id} (y = ${target.expr})` : id;
}

/** Problems with the expressions of all visible items. */
export function sceneProblems(scene: Scene): string[] {
  const params = sceneParams(scene);
  return scene.items.filter((i) => i.kind === "parameter" || i.visible).flatMap((i) => itemProblems(i, params, scene.items));
}

/** The error message, with the part of the text it points at. */
function describeError(source: string, error: ExpressionError): string {
  const part = source.slice(error.start, error.end).trim();
  return part && part !== source.trim() ? `${error.message} (at "${part}")` : error.message;
}

/** A short description of an item, for tool results; `params` are the scene's parameters (a solid of revolution tells its volume), `scene` the rest of the scene (a plane cut tells its section). */
export function describeItem(item: Item, params: Params = {}, scene?: Pick<Scene, "items" | "box">): string {
  if (item.kind === "parameter") return `${item.id}: parameter ${item.name} = ${item.value} (from ${item.min} to ${item.max}, step ${item.step})`;
  const hidden = item.visible ? "" : ", hidden";
  if (item.kind === "section") return `${item.id}: ${describeSection(item, params, scene)} (${item.color}${hidden})`;
  if (item.kind === "surface") return `${item.id}: surface z = ${item.expr} (${item.color}${hidden})`;
  if (item.kind === "solid") return `${item.id}: ${item.shape} at (${item.x}, ${item.y}, ${item.z}) (${item.color}${hidden})`;
  if (item.kind === "revolution") {
    const volume = revolutionVolume(item, params);
    const v = volume === null ? "" : `, volume ≈ ${formatValue(volume)}`;
    return `${item.id}: solid of revolution of y = ${item.expr} for ${item.from} ≤ x ≤ ${item.to} around the ${item.axis}-axis (${item.color}${v}${hidden})`;
  }
  if (item.kind === "implicit") return `${item.id}: curve ${item.equation} (${item.color}${hidden})`;
  if (item.kind === "parametric") return `${item.id}: parametric curve x = ${item.x}, y = ${item.y} for ${item.tMin} ≤ t ≤ ${item.tMax} (${item.color}${hidden})`;
  if (item.kind === "polar") return `${item.id}: polar curve r = ${item.r} for ${item.tMin} ≤ theta ≤ ${item.tMax} (${item.color}${hidden})`;
  if (item.kind === "point") return `${item.id}: point (${item.x}, ${item.y})${item.label ? ` labelled "${item.label}"` : ""} (${item.color}${hidden})`;
  if (item.kind === "label") return `${item.id}: label "${item.text}" at (${item.x}, ${item.y}) (${item.color}${hidden})`;
  if (item.kind === "tangent") return `${item.id}: tangent of ${graphName(item.fId, item.f, scene)} at x = ${item.at} (${item.color}${hidden})`;
  const domain = item.domain ? `, for ${formatDomain(item.domain)}` : "";
  if (item.kind === "function") return `${item.id}: y = ${item.expr} (${item.color}${domain}${hidden})`;
  const what = item.shape === "between" ? `between ${graphName(item.fId, item.f, scene)} and ${graphName(item.gId, item.g.trim() === "" ? "0" : item.g, scene)}` : item.inequality;
  return `${item.id}: region ${what} (${item.style}, tone ${item.tone}, ${item.color}${domain}${hidden})`;
}

/** What a section shows: the plane cut's polygon and area, where a surface is sliced, which curve a cone gives and why. */
function describeSection(item: SectionItem, params: Params, scene?: Pick<Scene, "items" | "box">): string {
  const n = (v: number) => formatValue(v);
  if (item.shape === "slice") {
    const what = item.axis === "z" ? "contour lines" : "traces";
    return `${what} of ${item.of} at ${item.axis} = ${item.at}${item.plane ? ", with the cutting planes" : ""}`;
  }
  if (item.shape === "conic") {
    const resolved = resolveConic(item, params);
    if (!resolved.ok) return `conic section with tilt ${item.tilt} and distance ${item.distance}, which cannot be worked out`;
    const { conic } = resolved;
    const type = conicType(conic);
    const side = 90 - coneHalfAngle(conic);
    const compare = conicCurve(conic) === "parabola" ? "as steep as" : conic.tilt < side ? "less steep than" : "steeper than";
    const from = (value: number | string) => (typeof value === "string" ? ` (= ${value})` : "");
    return (
      `conic section: ${type === "two lines" ? "two lines" : `a${/^[aeiou]/.test(type) ? "n" : ""} ${type}`} ` +
      `(double cone with apex (${item.x}, ${item.y}, ${item.z}), height ${item.height} and radius ${item.radius} each way; ` +
      `the plane is tilted ${n(conic.tilt)}°${from(item.tilt)} from the horizontal, ${compare} the cone's side (${n(side)}°), ${n(conic.distance)}${from(item.distance)} from the apex)`
    );
  }
  const plane = item.points ? `the plane through ${item.points.map((p) => `(${p.join(", ")})`).join(", ")}` : `the plane ${item.equation}`;
  const target = scene?.items.find((i) => i.id === item.of);
  if (!scene || !target || (target.kind !== "solid" && target.kind !== "revolution")) return `plane cut of ${item.of} by ${plane}`;
  const mesh = cutTargetMesh(target, scene.box, params);
  const g = mesh ? cutGeometry(item, target, mesh, params, scene.box) : null;
  if (!g || !g.ok) return `plane cut of ${item.of} by ${plane}`;
  const equation = item.points ? ` (${planeEquation(g.cut.plane)})` : "";
  if (g.cut.loops.length === 0) return `plane cut of ${item.of} by ${plane}${equation}: the plane misses the solid`;
  const shape = g.cut.corners !== null ? `a ${polygonName(g.cut.corners)}` : g.cut.loops.length > 1 ? `${g.cut.loops.length} pieces` : "a curved section";
  return `plane cut of ${item.of} by ${plane}${equation}: ${shape}, area ≈ ${n(g.cut.area)}`;
}

/** The analysis of the visible functions as text: zeros, extrema, y-intercepts and intersections. */
export function describeAnalysis(scene: Scene, options: AnalysisOptions = {}): string {
  if (scene.dimension === "3d") return "analyze works on 2D graphs; this graph is 3D.";
  const analysis = analyzeScene(scene, options);
  const xMin = options.xMin ?? scene.view.xMin;
  const xMax = options.xMax ?? scene.view.xMax;
  const pt = (p: AnalysisPoint) => `(${formatValue(p.x)}, ${formatValue(p.y)})`;
  const list = (name: string, points: AnalysisPoint[]) => (points.length > 0 ? [`  ${name}: ${points.map(pt).join(", ")}`] : []);
  const lines = [`For x from ${formatValue(xMin)} to ${formatValue(xMax)}:`];
  for (const f of analysis.functions) {
    const found = [...list("zeros (crossing the x-axis)", f.zeros), ...list("local maxima", f.maxima), ...list("local minima", f.minima), ...(f.yIntercept ? list("y-intercept", [f.yIntercept]) : [])];
    lines.push(`${f.id}: y = ${f.expr}`, ...(found.length > 0 ? found : ["  nothing found in this range"]));
  }
  for (const i of analysis.intersections) lines.push(`${i.a} and ${i.b} meet at ${i.points.map(pt).join(", ")}`);
  if (analysis.functions.length === 0) lines.push("There are no functions to analyse.");
  else if (analysis.functions.length > 1 && analysis.intersections.length === 0) lines.push("No two graphs meet in this range.");
  return lines.join("\n");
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

  /** An empty graph (2D unless `dimension` is "3d") with the given settings (defaults for the rest). Keeps the seed. */
  newGraph(settings: ViewPatch & { dimension?: Dimension } = {}): EditResult {
    const { dimension = "2d", ...rest } = settings;
    const base = createScene(dimension);
    const wrong = wrongSettings(rest, dimension);
    if (wrong) return { ok: false, errors: [wrong] };
    const next = applyView({ ...base, seed: this.#scene.seed }, rest);
    return this.#commit(next, `New empty ${dimension.toUpperCase()} graph, ${describeView(next)}.`);
  }

  /** Changes some of the view settings: the view of a 2D graph, or the box and camera of a 3D one. */
  setView(patch: ViewPatch): EditResult {
    const wrong = wrongSettings(patch, this.#scene.dimension);
    if (wrong) return { ok: false, errors: [wrong] };
    const next = applyView(this.#scene, patch);
    return this.#commit(next, `View set: ${describeView(next)}.`);
  }

  addFunction(input: FunctionInput): EditResult {
    return this.#add(newFunction(this.#scene, input));
  }

  addRegion(input: RegionInput): EditResult {
    const hasGraphs = input.f !== undefined || input.g !== undefined || input.fId !== undefined || input.gId !== undefined;
    if (input.inequality !== undefined && hasGraphs) return { ok: false, errors: ["Give either an inequality or the graphs (fId or f, and gId or g), not both."] };
    if (input.f !== undefined && input.fId !== undefined) return { ok: false, errors: ["Give the first graph either as fId (a function's id) or as f (an expression), not both."] };
    if (input.g !== undefined && input.gId !== undefined) return { ok: false, errors: ["Give the second graph either as gId (a function's id) or as g (an expression), not both."] };
    if (input.inequality === undefined && input.f === undefined && input.fId === undefined) {
      return { ok: false, errors: ["Give fId (the id of a function) or f (an expression) for the area between it and g (default the x-axis), or an inequality such as y > 2x + 1."] };
    }
    return this.#add(newRegion(this.#scene, input));
  }

  addImplicit(input: ImplicitInput): EditResult {
    if (input.equation === undefined || input.equation.trim() === "") return { ok: false, errors: ["Give the equation, for example x^2 + y^2 = 25."] };
    return this.#add(newImplicit(this.#scene, input));
  }

  addParametric(input: ParametricInput): EditResult {
    if (input.x === undefined || input.y === undefined) return { ok: false, errors: ["Give x and y as expressions in t, for example x = 3cos(t), y = 3sin(t)."] };
    return this.#add(newParametric(this.#scene, input));
  }

  addPolar(input: PolarInput): EditResult {
    if (input.r === undefined) return { ok: false, errors: ["Give r as an expression in theta, for example 1 + cos(theta)."] };
    return this.#add(newPolar(this.#scene, input));
  }

  addSurface(input: SurfaceInput): EditResult {
    if (input.expr === undefined || input.expr.trim() === "") return { ok: false, errors: ["Give z as an expression in x and y, for example x^2 - y^2."] };
    return this.#add(newSurface(this.#scene, input));
  }

  addSolid(input: SolidInput): EditResult {
    return this.#add(newSolid(this.#scene, input));
  }

  addRevolution(input: RevolutionInput): EditResult {
    if (input.expr === undefined || input.expr.trim() === "") return { ok: false, errors: ["Give f as an expression in x, for example sqrt(x); the region between its graph and the x-axis is turned."] };
    return this.#add(newRevolution(this.#scene, input));
  }

  addSection(input: SectionInput): EditResult {
    if (input.shape === "cut") {
      if (input.equation !== undefined && input.points !== undefined) return { ok: false, errors: ["Give the plane either as an equation or as three points, not both."] };
      if (input.of === undefined && !this.#scene.items.some((i) => i.kind === "solid" || i.kind === "revolution")) return { ok: false, errors: ["Add a solid first (add_solid or add_revolution), or give of, the id of the solid to cut."] };
    }
    if (input.shape === "slice" && input.of === undefined && !this.#scene.items.some((i) => i.kind === "surface")) return { ok: false, errors: ["Add a surface first (add_surface), or give of, the id of the surface to slice."] };
    if (input.shape === "conic" && input.tilt !== undefined && input.curve !== undefined) return { ok: false, errors: ["Give either tilt or curve (which chooses the tilt), not both."] };
    return this.#add(newSection(this.#scene, input));
  }

  addParameter(input: ParameterInput): EditResult {
    return this.#add(newParameter(this.#scene, input));
  }

  addPoint(input: PointInput): EditResult {
    if (input.x === undefined || input.y === undefined) return { ok: false, errors: ["Give x and y, as numbers or expressions in the parameters (for example x = 1, y = \"a + 2\")."] };
    return this.#add(newPoint(this.#scene, input));
  }

  addLabel(input: LabelInput): EditResult {
    if (input.text === undefined || input.text.trim() === "") return { ok: false, errors: ["Give the text of the label."] };
    return this.#add(newLabel(this.#scene, input));
  }

  addTangent(input: TangentInput): EditResult {
    if (input.f !== undefined && input.fId !== undefined) return { ok: false, errors: ["Give the graph either as fId (a function's id) or as f (an expression), not both."] };
    if (input.f === undefined && input.fId === undefined && !this.#scene.items.some((i) => i.kind === "function" && i.expr.trim() !== "")) {
      return { ok: false, errors: ["Give fId, the id of the function to touch, or f, the graph as an expression such as x^2."] };
    }
    return this.#add(newTangent(this.#scene, input));
  }

  #add(item: Item): EditResult {
    const misplaced = dimensionProblem(item.kind, this.#scene.dimension);
    if (misplaced) return { ok: false, errors: [misplaced.replace("switch the graph to 3D first (dimension \"3d\")", "start one with new_graph and dimension \"3d\"")] };
    if (this.#has(item.id)) return { ok: false, errors: [`An item with id "${item.id}" already exists.`] };
    const problems = itemProblems(item, sceneParams(this.#scene), this.#scene.items);
    if (problems.length > 0) return { ok: false, errors: problems };
    const next = addItem(this.#scene, item);
    return this.#commit(next, `Added ${describeItem(item, sceneParams(next), next)}.`, item.id);
  }

  /** Changes fields of one item; a region switches its shape as `patchItem` describes. */
  updateItem(id: string, patch: ItemPatch): EditResult {
    const item = this.#scene.items.find((i) => i.id === id);
    if (!item) return { ok: false, errors: [this.#unknownId(id)] };
    const allowed = patchFields(item);
    const given = (Object.keys(patch) as (keyof ItemPatch)[]).filter((k) => patch[k] !== undefined);
    const wrong = given.filter((k) => !allowed.includes(k));
    if (wrong.length > 0) return { ok: false, errors: [`A ${itemNoun(item.kind)} has no field ${wrong.map((k) => `"${k}"`).join(", ")}; it has ${allowed.join(", ")}.`] };
    if (given.length === 0) return { ok: false, errors: ["Nothing to change."] };
    if (patch.inequality !== undefined && (patch.f !== undefined || patch.g !== undefined)) return { ok: false, errors: ["Give either an inequality or f and g, not both."] };
    if (item.kind === "region" && item.shape === "inequality" && patch.g !== undefined && patch.f === undefined) {
      return { ok: false, errors: [`${id} is an inequality region; give f as well to turn it into the region between f and g.`] };
    }
    const updated = patchItem(item, patch);
    const items = this.#scene.items.map((i) => (i.id === id ? updated : i));
    const next = { ...this.#scene, items };
    // Changing a parameter's name must not leave other items unreadable; any other item must itself be readable.
    // Changing a solid or surface must not leave a section of it undrawable either.
    const problems = updated.kind === "parameter" ? newProblems(this.#scene, next) : [...itemProblems(updated, sceneParams(next), next.items), ...newProblems(this.#scene, next).filter((p) => !p.startsWith(`${id}:`))];
    if (problems.length > 0) return { ok: false, errors: problems };
    return this.#commit(next, `Updated ${describeItem(updated, sceneParams(next), next)}.`, id);
  }

  removeItem(id: string): EditResult {
    if (!this.#has(id)) return { ok: false, errors: [this.#unknownId(id)] };
    const next = removeItem(this.#scene, id);
    // Removing a parameter that expressions use would break them.
    const problems = newProblems(this.#scene, next);
    if (problems.length > 0) return { ok: false, errors: problems.map((p) => `${p} Remove or change those items first.`) };
    return this.#commit(next, `Removed ${id}.`, id);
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

/** Problems of `after` that `before` did not have. */
function newProblems(before: Scene, after: Scene): string[] {
  const old = new Set(sceneProblems(before));
  return sceneProblems(after).filter((p) => !old.has(p));
}

function describeView(scene: Scene): string {
  if (scene.dimension === "2d") {
    const v = scene.view;
    return `x from ${v.xMin} to ${v.xMax}, y from ${v.yMin} to ${v.yMax}`;
  }
  const b = scene.box;
  const c = scene.camera;
  return `x from ${b.xMin} to ${b.xMax}, y from ${b.yMin} to ${b.yMax}, z from ${b.zMin} to ${b.zMax}; camera azimuth ${c.azimuth}°, elevation ${c.elevation}°, zoom ${c.zoom}`;
}

/** Settings that a graph of `dimension` does not have, as an error, or null. */
function wrongSettings(patch: ViewPatch, dimension: Dimension): string | null {
  const only3d = (["zMin", "zMax", "azimuth", "elevation", "zoom"] as const).filter((k) => patch[k] !== undefined);
  if (dimension === "2d" && only3d.length > 0) return `${only3d.join(", ")} belong to 3D graphs; this graph is 2D (start a 3D one with new_graph and dimension "3d").`;
  return null;
}

/** The scene with the view settings of `patch`: x and y ranges go to the view (2D) or the box (3D). */
function applyView(scene: Scene, patch: ViewPatch): Scene {
  const { xMin, xMax, yMin, yMax, zMin, zMax, azimuth, elevation, zoom, ...rest } = patch;
  const ranges = defined({ xMin, xMax, yMin, yMax });
  if (scene.dimension === "2d") return { ...scene, ...defined(rest), view: { ...scene.view, ...ranges } };
  return {
    ...scene,
    ...defined(rest),
    box: { ...scene.box, ...ranges, ...defined({ zMin, zMax }) },
    camera: { ...scene.camera, ...defined({ azimuth, elevation, zoom }) },
  };
}

/** The fields of `o` that are not undefined. */
function defined<T extends object>(o: T): Partial<T> {
  return Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as Partial<T>;
}
