/**
 * Lists for the annotations: points, tangents and handwritten labels. Each is
 * a row list as in item-list.ts. Coordinates of points and the place of a
 * tangent are expressions, so they may use parameters; errors show inline.
 * A tangent touches one of the scene's functions (picked from a list) or a
 * typed expression.
 */
import { newLabel, newPoint, newTangent, type Item, type ItemPatch, type LabelItem, type PointItem, type Scene, type TangentItem } from "@bluegraph/core";
import { fillErrorLine, firstError } from "./error-line.js";
import { fillGraphPicker, graphPicker, graphsKey } from "./graph-picker.js";
import { blurOnEnter, el, errorLine, expressionInput, mountItemList, NOT_A_NUMBER, prefixedField } from "./item-list.js";
import { labelSummary, pointSummary, tangentSummary } from "./summaries.js";
import type { SceneStore } from "./store.js";
import { formatRangeValue, parseRangeValue } from "./view-ranges.js";

export function textInput(doc: Document, placeholder: string, onInput: (value: string) => void): HTMLInputElement {
  const input = el(doc, "input", "fn-expr an-text");
  input.type = "text";
  input.placeholder = placeholder;
  input.setAttribute("autocomplete", "off");
  input.addEventListener("input", () => onInput(input.value));
  blurOnEnter(input);
  return input;
}

export function setValue(input: HTMLInputElement, value: string): void {
  if (input.value !== value && input.ownerDocument.activeElement !== input) input.value = value;
  else if (input.value !== value && input.value.trim() !== value.trim()) input.value = value;
}

/** Shows or clears the error line of a row; `key` skips the work when nothing relevant changed. */
export function checkRow(body: { error: HTMLElement; checked: string | null; fields: Record<string, HTMLElement> }, li: HTMLLIElement, item: Item, scene: Scene): void {
  const key = JSON.stringify([item, graphsKey(scene)]);
  if (body.checked === key) return;
  body.checked = key;
  const problem = firstError(item, scene);
  li.classList.toggle("has-error", problem !== null);
  for (const [name, input] of Object.entries(body.fields)) input.setAttribute("aria-invalid", String(problem?.field === name));
  fillErrorLine(body.error, problem?.source ?? "", problem?.error ?? null);
}

export function mountPointList(container: HTMLElement, store: SceneStore): () => void {
  return mountItemList<PointItem, ReturnType<typeof pointBody>>(container, store, {
    sectionClass: "points",
    label: "Points",
    listClass: "an-list",
    rowClass: "fn an",
    add: { group: "Annotations", label: "Point", example: "(2, 4)" },
    noun: "point",
    fold: { title: "Point", summary: pointSummary },
    items: (scene) => scene.items.filter((i: Item): i is PointItem => i.kind === "point"),
    create: (scene) => newPoint(scene),
    build: (doc, id, edit) => pointBody(doc, id, edit),
    update(body, item, n, li, scene) {
      setValue(body.x, item.x);
      setValue(body.y, item.y);
      setValue(body.label, item.label ?? "");
      body.x.setAttribute("aria-label", `Point ${n}: x`);
      body.y.setAttribute("aria-label", `Point ${n}: y`);
      body.label.setAttribute("aria-label", `Point ${n}: label`);
      checkRow(body, li, item, scene);
    },
  });
}

function pointBody(doc: Document, id: string, edit: (patch: { x?: string; y?: string; label?: string | null }) => void) {
  const x = expressionInput(doc, "e.g. 2 or a + 1", (v) => edit({ x: v }));
  const y = expressionInput(doc, "e.g. 4", (v) => edit({ y: v }));
  const label = textInput(doc, "label (optional)", (v) => edit({ label: v === "" ? null : v }));
  const error = errorLine(doc, `an-error-${id}`);
  for (const i of [x, y]) i.setAttribute("aria-describedby", error.id);
  const main = el(doc, "div", "fn-main an-main");
  main.append(prefixedField(doc, "x =", x), prefixedField(doc, "y =", y), label);
  return { main, notes: [error], focus: x, x, y, label, error, fields: { x, y } as Record<string, HTMLInputElement>, checked: null as string | null };
}

export function mountTangentList(container: HTMLElement, store: SceneStore): () => void {
  return mountItemList<TangentItem, ReturnType<typeof tangentBody>>(container, store, {
    sectionClass: "tangents",
    label: "Tangents",
    listClass: "an-list",
    rowClass: "fn an",
    add: { group: "Annotations", label: "Tangent", example: "touches a curve at x = 1" },
    noun: "tangent",
    fold: { title: "Tangent", summary: tangentSummary },
    items: (scene) => scene.items.filter((i: Item): i is TangentItem => i.kind === "tangent"),
    create: (scene) => newTangent(scene),
    build: (doc, id, edit) => tangentBody(doc, id, edit, store),
    update(body, item, n, li, scene) {
      fillGraphPicker(body.graph, scene, item.fId, item.f);
      setValue(body.at, item.at);
      body.graph.select.setAttribute("aria-label", `Tangent ${n}: function`);
      body.graph.input.setAttribute("aria-label", `Tangent ${n}: expression`);
      body.at.setAttribute("aria-label", `Tangent ${n}: at x`);
      checkRow(body, li, item, scene);
    },
  });
}

function tangentBody(doc: Document, id: string, edit: (patch: ItemPatch) => void, store: SceneStore) {
  const graph = graphPicker(doc, {
    slot: "f",
    prefix: "tangent of",
    placeholder: "e.g. x^2",
    scene: () => store.scene,
    current: () => {
      const item = store.scene.items.find((i): i is TangentItem => i.id === id && i.kind === "tangent");
      return { id: item?.fId, expr: item?.f ?? "" };
    },
    edit,
  });
  const at = expressionInput(doc, "e.g. 1 or a", (v) => edit({ at: v }));
  const error = errorLine(doc, `an-error-${id}`);
  for (const i of [graph.select, graph.input, at]) i.setAttribute("aria-describedby", error.id);
  const main = el(doc, "div", "fn-main an-main");
  main.append(graph.box, prefixedField(doc, "at x =", at));
  return { main, notes: [error], focus: graph.select as HTMLElement, graph, at, error, fields: { f: graph.input, fId: graph.select, at } as Record<string, HTMLElement>, checked: null as string | null };
}

export function mountLabelList(container: HTMLElement, store: SceneStore): () => void {
  return mountItemList<LabelItem, ReturnType<typeof labelBody>>(container, store, {
    sectionClass: "labels",
    label: "Labels",
    listClass: "an-list",
    rowClass: "fn an",
    add: { group: "Annotations", label: "Label", example: "handwritten text" },
    noun: "label",
    fold: { title: "Label", summary: labelSummary },
    items: (scene) => scene.items.filter((i: Item): i is LabelItem => i.kind === "label"),
    create: (scene) => newLabel(scene, { text: "Label" }),
    build: (doc, id, edit) => labelBody(doc, edit),
    update(body, item, n) {
      setValue(body.text, item.text);
      body.text.setAttribute("aria-label", `Label ${n}: text`);
      const span = Math.abs(item.x) || 1;
      for (const [input, v, name] of [
        [body.x, item.x, "x"],
        [body.y, item.y, "y"],
      ] as const) {
        if (doc(input).activeElement !== input && input.getAttribute("aria-invalid") !== "true") input.value = formatRangeValue(v, span);
        input.setAttribute("aria-label", `Label ${n}: ${name}`);
      }
    },
  });
}

const doc = (n: Node): Document => n.ownerDocument!;

function labelBody(d: Document, edit: (patch: { text?: string; x?: number; y?: number }) => void) {
  const text = textInput(d, "text, e.g. y = x^2", (v) => edit({ text: v }));
  const coord = (key: "x" | "y") => {
    const input = el(d, "input", "range-input an-coord");
    input.type = "text";
    input.inputMode = "decimal";
    input.setAttribute("autocomplete", "off");
    input.addEventListener("change", () => {
      const n = parseRangeValue(input.value);
      input.setAttribute("aria-invalid", String(n === null));
      input.title = n === null ? NOT_A_NUMBER : "";
      if (n !== null) edit({ [key]: n });
    });
    blurOnEnter(input);
    return input;
  };
  const x = coord("x");
  const y = coord("y");
  const at = el(d, "div", "an-at");
  const a = el(d, "span", "range-dash");
  a.textContent = "at x";
  const b = el(d, "span", "range-dash");
  b.textContent = "y";
  at.append(a, x, b, y);
  const main = el(d, "div", "fn-main an-main");
  main.append(text, at);
  return { main, focus: text, text, x, y };
}
