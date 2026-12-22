/**
 * Lists for the other curve kinds: implicit (`x^2 + y^2 = 25`), parametric
 * (x(t), y(t)) and polar (r(theta)). Rows work as in annotation-lists.ts;
 * the range of t (theta) is given as expressions, so `2*pi` can be typed.
 */
import { newImplicit, newParametric, newPolar, type ImplicitItem, type Item, type ParametricItem, type PolarItem } from "@bluegraph/core";
import { checkRow, setValue } from "./annotation-lists.js";
import { el, errorLine, expressionInput, mountItemList, prefixedField } from "./item-list.js";
import { parametricSummary, polarSummary } from "./summaries.js";
import type { SceneStore } from "./store.js";

type Edit = (patch: Record<string, string>) => void;

function rangeFields(doc: Document, variable: string, edit: Edit, error: HTMLElement) {
  const tMin = expressionInput(doc, "0", (v) => edit({ tMin: v }));
  const tMax = expressionInput(doc, "2*pi", (v) => edit({ tMax: v }));
  for (const i of [tMin, tMax]) i.setAttribute("aria-describedby", error.id);
  const row = el(doc, "div", "an-at");
  row.append(prefixedField(doc, `${variable} from`, tMin), prefixedField(doc, "to", tMax));
  return { tMin, tMax, row };
}

export function mountImplicitList(container: HTMLElement, store: SceneStore): () => void {
  return mountItemList<ImplicitItem, ReturnType<typeof body>>(container, store, {
    sectionClass: "implicits",
    label: "Equations",
    listClass: "an-list",
    rowClass: "fn an",
    add: { group: "Graphs", label: "Equation", example: "x² + y² = 25" },
    noun: "equation",
    items: (scene) => scene.items.filter((i: Item): i is ImplicitItem => i.kind === "implicit"),
    create: (scene) => newImplicit(scene),
    build: (doc, id, edit) => body(doc, id, edit),
    update(b, item, n, li, scene) {
      setValue(b.equation, item.equation);
      b.equation.setAttribute("aria-label", `Equation ${n}`);
      checkRow(b, li, item, scene);
    },
  });

  function body(doc: Document, id: string, edit: Edit) {
    const equation = expressionInput(doc, "e.g. x^2 + y^2 = 25", (v) => edit({ equation: v }));
    const error = errorLine(doc, `cv-error-${id}`);
    equation.setAttribute("aria-describedby", error.id);
    const main = el(doc, "div", "fn-main an-main");
    main.append(prefixedField(doc, "", equation), error);
    return { main, focus: equation, equation, error, fields: { equation } as Record<string, HTMLInputElement>, checked: null as string | null };
  }
}

export function mountParametricList(container: HTMLElement, store: SceneStore): () => void {
  return mountItemList<ParametricItem, ReturnType<typeof body>>(container, store, {
    sectionClass: "parametrics",
    label: "Parametric curves",
    listClass: "an-list",
    rowClass: "fn an",
    add: { group: "Graphs", label: "Parametric", example: "x(t), y(t)" },
    noun: "parametric curve",
    fold: { title: "Parametric", summary: parametricSummary },
    items: (scene) => scene.items.filter((i: Item): i is ParametricItem => i.kind === "parametric"),
    create: (scene) => newParametric(scene),
    build: (doc, id, edit) => body(doc, id, edit),
    update(b, item, n, li, scene) {
      for (const k of ["x", "y", "tMin", "tMax"] as const) setValue(b[k], item[k]);
      b.x.setAttribute("aria-label", `Parametric curve ${n}: x`);
      b.y.setAttribute("aria-label", `Parametric curve ${n}: y`);
      b.tMin.setAttribute("aria-label", `Parametric curve ${n}: t from`);
      b.tMax.setAttribute("aria-label", `Parametric curve ${n}: t to`);
      checkRow(b, li, item, scene);
    },
  });

  function body(doc: Document, id: string, edit: Edit) {
    const error = errorLine(doc, `cv-error-${id}`);
    const x = expressionInput(doc, "e.g. 3cos(t)", (v) => edit({ x: v }));
    const y = expressionInput(doc, "e.g. 3sin(t)", (v) => edit({ y: v }));
    for (const i of [x, y]) i.setAttribute("aria-describedby", error.id);
    const { tMin, tMax, row } = rangeFields(doc, "t", edit, error);
    const main = el(doc, "div", "fn-main an-main");
    main.append(prefixedField(doc, "x(t) =", x), prefixedField(doc, "y(t) =", y), row);
    return { main, notes: [error], focus: x, x, y, tMin, tMax, error, fields: { x, y, tMin, tMax } as Record<string, HTMLInputElement>, checked: null as string | null };
  }
}

export function mountPolarList(container: HTMLElement, store: SceneStore): () => void {
  return mountItemList<PolarItem, ReturnType<typeof body>>(container, store, {
    sectionClass: "polars",
    label: "Polar curves",
    listClass: "an-list",
    rowClass: "fn an",
    add: { group: "Graphs", label: "Polar", example: "r = f(θ)" },
    noun: "polar curve",
    fold: { title: "Polar", summary: polarSummary },
    items: (scene) => scene.items.filter((i: Item): i is PolarItem => i.kind === "polar"),
    create: (scene) => newPolar(scene),
    build: (doc, id, edit) => body(doc, id, edit),
    update(b, item, n, li, scene) {
      for (const k of ["r", "tMin", "tMax"] as const) setValue(b[k], item[k]);
      b.r.setAttribute("aria-label", `Polar curve ${n}: r`);
      b.tMin.setAttribute("aria-label", `Polar curve ${n}: theta from`);
      b.tMax.setAttribute("aria-label", `Polar curve ${n}: theta to`);
      checkRow(b, li, item, scene);
    },
  });

  function body(doc: Document, id: string, edit: Edit) {
    const error = errorLine(doc, `cv-error-${id}`);
    const r = expressionInput(doc, "e.g. 3cos(theta)", (v) => edit({ r: v }));
    r.setAttribute("aria-describedby", error.id);
    const { tMin, tMax, row } = rangeFields(doc, "θ", edit, error);
    const main = el(doc, "div", "fn-main an-main");
    main.append(prefixedField(doc, "r =", r), row);
    return { main, notes: [error], focus: r, r, tMin, tMax, error, fields: { r, tMin, tMax } as Record<string, HTMLInputElement>, checked: null as string | null };
  }
}
