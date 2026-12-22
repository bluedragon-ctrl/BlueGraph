/**
 * The section lists of 3D graphs, one per kind of section (rows as in
 * item-list.ts):
 *
 * - cuts through solids: the solid to cut, and the plane as an equation or through
 *   three points (switching keeps the plane), with the section's shape and
 *   area;
 * - slices: the surface, x, y or z = the values (a list such as -2, 0, 2),
 *   and whether the cutting planes are shown;
 * - conic sections: the curve to cut (which sets the plane's tilt), the tilt
 *   and the distance of the plane from the apex, the size of the cone and
 *   where its apex is, with the name of the curve.
 */
import {
  CONIC_CURVES,
  conicCurve,
  conicTilt,
  conicType,
  resolveConic,
  cutGeometry,
  cutTargetMesh,
  formatValue,
  newSection,
  planeEquation,
  planeFromEquation,
  planeThroughPoints,
  polygonName,
  sceneParams,
  type Box,
  type ConicCurve,
  type ConicSection,
  type CutSection,
  type CutTarget,
  type Item,
  type ItemPatch,
  type Params,
  type Point3,
  type Scene,
  type SectionItem,
  type SliceAxis,
  type SliceSection,
} from "@bluegraph/core";
import { setValue } from "./annotation-lists.js";
import { fillErrorLine, firstError } from "./error-line.js";
import { el, errorLine, expressionInput, fieldGroup, mountItemList, prefixedField } from "./item-list.js";
import { field, numberInput, show } from "./solid-list.js";
import { conicSummary, cutSummary, sliceSummary } from "./summaries.js";
import type { SceneStore } from "./store.js";

/** What a section's errors depend on: the item, the parameter names and the items it could be of. */
function checkKey(item: Item, scene: Scene): string {
  const others = scene.items.flatMap((i) => (i.kind === "parameter" ? [i.name] : i.kind === "surface" ? [`${i.id}:${i.kind}:${i.expr}`] : [`${i.id}:${i.kind}`]));
  return JSON.stringify([item, others]);
}

interface Checked {
  error: HTMLElement;
  checked: string | null;
  fields: Record<string, HTMLElement>;
}

/** `values` adds what the errors depend on besides the names, such as a tilt that left its range with its slider. */
function checkSection(body: Checked, li: HTMLLIElement, item: SectionItem, scene: Scene, values = ""): void {
  const key = checkKey(item, scene) + values;
  if (body.checked === key) return;
  body.checked = key;
  const problem = firstError(item, scene);
  li.classList.toggle("has-error", problem !== null);
  for (const [name, input] of Object.entries(body.fields)) input.setAttribute("aria-invalid", String(problem?.field === name));
  fillErrorLine(body.error, problem?.source ?? "", problem?.error ?? null);
}

/** A select of the items a section can be of; an id that is not there (any more) stays as an option, marked missing. */
function fillTargets(select: HTMLSelectElement, scene: Scene, kinds: readonly string[], current: string): void {
  const names: Record<string, string> = { solid: "", revolution: "solid of revolution", surface: "surface" };
  const options = scene.items.filter((i) => kinds.includes(i.kind)).map((i) => ({ value: i.id, text: `${i.id} (${i.kind === "solid" ? i.shape : names[i.kind]})` }));
  if (!options.some((o) => o.value === current)) options.unshift({ value: current, text: current === "" ? "choose…" : `${current} (missing)` });
  const key = JSON.stringify(options);
  if (select.dataset.key !== key) {
    select.dataset.key = key;
    select.replaceChildren(
      ...options.map((o) => {
        const option = select.ownerDocument.createElement("option");
        option.value = o.value;
        option.textContent = o.text;
        return option;
      }),
    );
  }
  select.value = current;
}

function targetSelect(doc: Document, edit: (patch: ItemPatch) => void): HTMLSelectElement {
  const select = el(doc, "select", "so-shape");
  select.addEventListener("change", () => edit({ of: select.value }));
  return select;
}

function checkbox(doc: Document, className: string, text: string, onChange: (checked: boolean) => void): { input: HTMLInputElement; box: HTMLElement } {
  const input = el(doc, "input", className);
  input.type = "checkbox";
  input.addEventListener("change", () => onChange(input.checked));
  const box = el(doc, "label", "so-field");
  const span = el(doc, "span", "range-dash");
  span.textContent = text;
  box.append(input, span);
  return { input, box };
}

/** Three points on a plane, as simple as they come: where it meets the axes, then steps along the axes it is parallel to (to switch a cut from an equation to points). */
export function pointsOn(equation: string, params: Record<string, number>): Point3[] | null {
  const r = planeFromEquation(equation, params);
  if (!r.ok) return null;
  const { normal, offset } = r.value;
  const round = (p: number[]): Point3 => p.map((v) => Math.round(v * 1000) / 1000 + 0) as unknown as Point3;
  const axes = [0, 1, 2] as const;
  const unit = (k: number) => axes.map((i) => (i === k ? 1 : 0));
  const tilted = axes.filter((k) => Math.abs(normal[k]) > 1e-9);
  const candidates: number[][] = [];
  if (Math.abs(offset) > 1e-9) for (const k of tilted) candidates.push(unit(k).map((v) => (v * offset) / normal[k]));
  const base = candidates[0] ?? [0, 0, 0];
  if (candidates.length === 0) candidates.push(base);
  for (const k of axes) if (!tilted.includes(k)) candidates.push(base.map((v, i) => v + (i === k ? 1 : 0)));
  for (const k of tilted) for (const j of tilted) if (j !== k) candidates.push(base.map((v, i) => v + (i === k ? 1 : 0) - (i === j ? normal[k] / normal[j] : 0)));
  // The first three that fix the plane.
  for (let a = 0; a < candidates.length; a++) {
    for (let b = a + 1; b < candidates.length; b++) {
      for (let c = b + 1; c < candidates.length; c++) {
        const points = [candidates[a]!, candidates[b]!, candidates[c]!].map(round);
        if (planeThroughPoints(points).ok) return points;
      }
    }
  }
  return null;
}

// --- cuts through solids ---------------------------------------------------------------------

/** The section of a cut as its row shows it: "hexagon, A ≈ 5.196", or a dash. */
export function cutText(item: CutSection, scene: Scene): string {
  const target = scene.items.find((i) => i.id === item.of);
  if (!target || (target.kind !== "solid" && target.kind !== "revolution")) return "";
  const params = sceneParams(scene);
  // Orbiting changes only the camera: the text is reused (an exact area takes some milliseconds).
  const key = JSON.stringify([item, target, scene.box, params]);
  const known = cutTexts.get(key);
  if (known !== undefined) return known;
  const text = cutTextOf(item, target, scene.box, params);
  if (cutTexts.size >= CUT_TEXT_CACHE) cutTexts.delete(cutTexts.keys().next().value!);
  cutTexts.set(key, text);
  return text;
}

const cutTexts = new Map<string, string>();
const CUT_TEXT_CACHE = 32;

function cutTextOf(item: CutSection, target: CutTarget, box: Box, params: Params): string {
  const mesh = cutTargetMesh(target, box, params);
  const g = mesh ? cutGeometry(item, target, mesh, params, box) : null;
  if (!g || !g.ok) return "";
  if (g.cut.loops.length === 0) return "misses the solid";
  const shape = g.cut.corners !== null ? `${polygonName(g.cut.corners)}, ` : "";
  return `${shape}A ≈ ${formatValue(g.cut.area)}`;
}

export function mountCutList(container: HTMLElement, store: SceneStore): () => void {
  return mountItemList<CutSection, ReturnType<typeof body>>(container, store, {
    sectionClass: "cuts",
    label: "Cuts through solids",
    listClass: "an-list",
    rowClass: "fn an sc",
    add: { group: "Sections", label: "Cut through a solid", example: "x + y + z = 1" },
    noun: "cut",
    fold: { title: "Cut", summary: cutSummary },
    items: (scene) => scene.items.filter((i: Item): i is CutSection => i.kind === "section" && i.shape === "cut"),
    create: (scene) => newSection(scene, { shape: "cut" }) as CutSection,
    build: (doc, id, edit) => body(doc, id, edit),
    update(b, item, n, li, scene) {
      fillTargets(b.of, scene, ["solid", "revolution"], item.of);
      b.of.setAttribute("aria-label", `Cut ${n}: solid`);
      b.mode.value = item.points ? "points" : "equation";
      b.mode.setAttribute("aria-label", `Cut ${n}: plane given by`);
      b.equationBox.hidden = item.points !== undefined;
      b.pointsBox.hidden = item.points === undefined;
      setValue(b.equation, item.equation ?? "");
      b.equation.setAttribute("aria-label", `Cut ${n}: plane`);
      b.current = item;
      b.points.forEach((row, i) =>
        row.forEach((input, k) => {
          input.setAttribute("aria-label", `Cut ${n}: point ${i + 1} ${"xyz"[k]}`);
          if (item.points) show(input, item.points[i]![k]!, 1);
        }),
      );
      const key = JSON.stringify([item, scene.box, scene.items.filter((i) => i.id === item.of), sceneParams(scene)]);
      if (b.infoKey !== key) {
        b.infoKey = key;
        b.info.textContent = cutText(item, scene);
      }
      b.scene = scene;
      checkSection(b, li, item, scene);
    },
  });

  function body(doc: Document, id: string, edit: (patch: ItemPatch) => void) {
    const error = errorLine(doc, `sc-error-${id}`);
    const of = targetSelect(doc, edit);
    const mode = el(doc, "select", "so-shape");
    for (const [value, text] of [["equation", "by equation"], ["points", "through 3 points"]] as const) {
      const option = el(doc, "option", "");
      option.value = value;
      option.textContent = text;
      mode.append(option);
    }
    const equation = expressionInput(doc, "e.g. x + y + z = 3", (v) => edit({ equation: v }));
    equation.setAttribute("aria-describedby", error.id);
    const equationBox = prefixedField(doc, "", equation);
    const pointsBox = el(doc, "div", "sc-points");
    const points = [0, 1, 2].map((i) => {
      const row = el(doc, "div", "an-at so-place");
      const label = el(doc, "span", "range-dash");
      label.textContent = `P${i + 1}`;
      row.append(label);
      const inputs = [0, 1, 2].map((k) => {
        const input = numberInput(doc, "", (value) => {
          const current = state.current?.points;
          if (!current) return null;
          const next = current.map((p) => [...p] as Point3);
          next[i]![k] = value;
          edit({ points: next });
          return null;
        });
        // Three numbers in a row: (x, y, z), named by their placeholders and labels.
        input.placeholder = "xyz"[k]!;
        row.append(input);
        return input;
      });
      pointsBox.append(row);
      return inputs;
    });
    mode.addEventListener("change", () => {
      const item = state.current;
      if (!item || !state.scene) return;
      const params = sceneParams(state.scene);
      if (mode.value === "points") {
        edit({ points: pointsOn(item.equation ?? "", params) ?? [[0, 0, 0], [1, 0, 0], [0, 1, 0]] });
      } else {
        const plane = item.points ? planeThroughPoints(item.points) : null;
        edit({ equation: plane?.ok ? planeEquation(plane.value) : "z = 0" });
      }
    });
    const info = el(doc, "p", "rv-volume");
    info.setAttribute("aria-live", "polite");
    const main = el(doc, "div", "fn-main an-main");
    main.append(fieldGroup(doc, "Solid", of), fieldGroup(doc, "Plane", mode, equationBox, pointsBox));
    const state = {
      main,
      notes: [info, error],
      focus: of as HTMLElement,
      of,
      mode,
      equation,
      equationBox,
      pointsBox,
      points,
      info,
      infoKey: null as string | null,
      error,
      fields: { of, equation, points: pointsBox } as Record<string, HTMLElement>,
      checked: null as string | null,
      current: null as CutSection | null,
      scene: null as Scene | null,
    };
    return state;
  }
}

// --- slices --------------------------------------------------------------------------

export function mountSliceList(container: HTMLElement, store: SceneStore): () => void {
  return mountItemList<SliceSection, ReturnType<typeof body>>(container, store, {
    sectionClass: "slices",
    label: "Slices of surfaces",
    listClass: "an-list",
    rowClass: "fn an sl",
    add: { group: "Sections", label: "Slice of a surface", example: "z = 0, 1, 2" },
    noun: "slice",
    fold: { title: "Slice", summary: sliceSummary },
    items: (scene) => scene.items.filter((i: Item): i is SliceSection => i.kind === "section" && i.shape === "slice"),
    create: (scene) => newSection(scene, { shape: "slice" }) as SliceSection,
    build: (doc, id, edit) => body(doc, id, edit),
    update(b, item, n, li, scene) {
      fillTargets(b.of, scene, ["surface"], item.of);
      b.of.setAttribute("aria-label", `Slice ${n}: surface`);
      b.axis.value = item.axis;
      b.axis.setAttribute("aria-label", `Slice ${n}: plane`);
      setValue(b.at, item.at);
      b.at.setAttribute("aria-label", `Slice ${n}: values`);
      b.plane.checked = item.plane;
      b.plane.setAttribute("aria-label", `Slice ${n}: show the planes`);
      checkSection(b, li, item, scene);
    },
  });

  function body(doc: Document, id: string, edit: (patch: ItemPatch) => void) {
    const error = errorLine(doc, `sl-error-${id}`);
    const of = targetSelect(doc, edit);
    const axis = el(doc, "select", "so-shape");
    for (const [value, text] of [["x", "x ="], ["y", "y ="], ["z", "z = (contour lines)"]] as const) {
      const option = el(doc, "option", "");
      option.value = value;
      option.textContent = text;
      axis.append(option);
    }
    axis.addEventListener("change", () => edit({ axis: axis.value as SliceAxis }));
    const at = expressionInput(doc, "e.g. -2, 0, 2", (v) => edit({ at: v }));
    at.setAttribute("aria-describedby", error.id);
    const plane = checkbox(doc, "sl-plane", "show planes", (checked) => edit({ plane: checked }));
    const where = el(doc, "div", "an-at");
    where.append(axis, prefixedField(doc, "", at));
    const main = el(doc, "div", "fn-main an-main");
    main.append(fieldGroup(doc, "Surface", of), fieldGroup(doc, "Planes", where, plane.box));
    return { main, notes: [error], focus: of as HTMLElement, of, axis, at, plane: plane.input, error, fields: { of, at } as Record<string, HTMLElement>, checked: null as string | null };
  }
}

// --- conic sections ---------------------------------------------------------------------

const CURVES = CONIC_CURVES;

export function mountConicList(container: HTMLElement, store: SceneStore): () => void {
  return mountItemList<ConicSection, ReturnType<typeof body>>(container, store, {
    sectionClass: "conics",
    label: "Conic sections",
    listClass: "an-list",
    rowClass: "fn an cs",
    add: { group: "Sections", label: "Conic section", example: "ellipse, parabola" },
    noun: "conic section",
    fold: { title: "Conic section", summary: conicSummary },
    items: (scene) => scene.items.filter((i: Item): i is ConicSection => i.kind === "section" && i.shape === "conic"),
    create: (scene) => newSection(scene, { shape: "conic", curve: "ellipse" }) as ConicSection,
    build: (doc, id, edit) => body(doc, id, edit),
    update(b, item, n, li, scene) {
      b.current = item;
      const resolved = resolveConic(item, sceneParams(scene));
      // The preset that gives this tilt, if any (none for an expression, which changes with its slider).
      b.curve.value = (resolved.ok && typeof item.tilt === "number" ? conicCurve(resolved.conic) : null) ?? "";
      b.curve.setAttribute("aria-label", `Conic section ${n}: curve`);
      b.type.textContent = resolved.ok ? conicType(resolved.conic) : "";
      // Before the fields are filled: a field marked invalid is not rewritten.
      checkSection(b, li, item, scene, resolved.ok ? "" : JSON.stringify(resolved.errors));
      for (const key of ["tilt", "distance", "height", "radius", "x", "y", "z"] as const) {
        const input = b.numbers[key];
        input.setAttribute("aria-label", `Conic section ${n}: ${key}`);
        const value = item[key];
        if (typeof value === "string") setValue(input, value);
        else show(input, value, key === "tilt" ? 90 : 1);
      }
      b.plane.checked = item.plane;
      b.plane.setAttribute("aria-label", `Conic section ${n}: show the plane`);
      b.inset.checked = item.inset;
      b.inset.setAttribute("aria-label", `Conic section ${n}: show the curve in 2D`);
    },
  });

  function body(doc: Document, id: string, edit: (patch: ItemPatch) => void) {
    const error = errorLine(doc, `cs-error-${id}`);
    const state = { current: null as ConicSection | null };
    const curve = el(doc, "select", "so-shape");
    const custom = el(doc, "option", "");
    custom.value = "";
    custom.textContent = "custom tilt";
    curve.append(custom);
    for (const c of CURVES) {
      const option = el(doc, "option", "");
      option.value = c;
      option.textContent = c;
      curve.append(option);
    }
    curve.addEventListener("change", () => {
      const item = state.current;
      if (item && curve.value !== "") edit({ tilt: conicTilt(item, curve.value as ConicCurve) });
    });
    const type = el(doc, "p", "rv-volume");
    type.setAttribute("aria-live", "polite");
    const numbers = {} as Record<"tilt" | "distance" | "height" | "radius" | "x" | "y" | "z", HTMLInputElement>;
    const number = (key: keyof typeof numbers, check: (v: number) => string | null) => {
      numbers[key] = numberInput(doc, "", (v) => {
        const problem = check(v);
        if (!problem) edit({ [key]: v });
        return problem;
      });
      return field(doc, key === "tilt" ? "tilt °" : key, numbers[key]);
    };
    const positive = (v: number) => (v > 0 ? null : "Must be greater than 0.");
    // The plane's numbers may use parameters.
    const expression = (key: "tilt" | "distance") => {
      const input = expressionInput(doc, "number or a", (v) => edit({ [key]: v }));
      input.setAttribute("aria-describedby", error.id);
      numbers[key] = input;
      return prefixedField(doc, key === "tilt" ? "tilt °" : key, input);
    };
    const planeBox = checkbox(doc, "cs-plane", "show plane", (checked) => edit({ plane: checked }));
    const insetBox = checkbox(doc, "cs-inset", "2D curve", (checked) => edit({ inset: checked }));
    const main = el(doc, "div", "fn-main an-main");
    main.append(
      fieldGroup(doc, "Curve", curve, insetBox.box),
      fieldGroup(doc, "Plane", expression("tilt"), expression("distance"), planeBox.box),
      fieldGroup(doc, "Cone", number("height", positive), number("radius", positive)),
      fieldGroup(doc, "Apex", number("x", () => null), number("y", () => null), number("z", () => null)),
    );
    const fields = { tilt: numbers.tilt, distance: numbers.distance } as Record<string, HTMLElement>;
    return Object.assign(state, { main, notes: [type, error], focus: curve as HTMLElement, curve, type, numbers, plane: planeBox.input, inset: insetBox.input, error, fields, checked: null as string | null });
  }
}
