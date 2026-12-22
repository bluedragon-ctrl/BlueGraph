/**
 * A choice of graph for a tangent or a shading: one of the functions of the
 * scene (by id, so it follows the function when it changes), a typed
 * expression, or (for the second graph of a shading) the x-axis.
 *
 * A select lists the choices; the expression field shows only when
 * "expression" is chosen. Switching from a function to "expression" starts
 * the field with that function's expression, so it can be changed from there.
 */
import { formatDomain, type FunctionItem, type ItemPatch, type Scene } from "@bluegraph/core";
import { el, expressionInput, prefixedField } from "./item-list.js";

/** Which fields of the item the picker edits: f and fId, or g and gId. */
export type GraphSlot = "f" | "g";

export interface GraphPicker {
  readonly box: HTMLElement;
  readonly select: HTMLSelectElement;
  readonly input: HTMLInputElement;
  readonly field: HTMLElement;
}

const EXPRESSION = "expr";
const AXIS = "axis";
const ID = "id:";

export interface GraphPickerOptions {
  slot: GraphSlot;
  /** Text before the select, e.g. "tangent of"; "" for none. */
  prefix: string;
  placeholder: string;
  /** Offer "the x-axis" (y = 0). */
  axis?: boolean;
  /** The scene now, to copy a function's expression when switching to "expression". */
  scene: () => Scene;
  /** The id and expression the item has now. */
  current: () => { id: string | undefined; expr: string };
  edit: (patch: ItemPatch) => void;
}

/** Builds a picker; fill it with `fillGraphPicker` on every update. */
export function graphPicker(doc: Document, options: GraphPickerOptions): GraphPicker {
  const { slot, edit } = options;
  const idKey = slot === "f" ? "fId" : "gId";
  const select = el(doc, "select", "so-shape gp-select");
  const input = expressionInput(doc, options.placeholder, (value) => edit({ [slot]: value }));
  const field = prefixedField(doc, "y =", input);
  field.classList.add("gp-field");
  select.addEventListener("change", () => {
    const value = select.value;
    if (value.startsWith(ID)) edit({ [idKey]: value.slice(ID.length) });
    else if (value === AXIS) edit({ [slot]: "0" });
    else {
      // Start from the function that was chosen, so the student can change it.
      const { id, expr } = options.current();
      const from = id === undefined ? expr : (functionWithId(options.scene(), id)?.expr ?? "");
      edit({ [slot]: options.axis && from.trim() === "0" ? "" : from });
      input.focus();
    }
  });
  const box = el(doc, "div", "gp");
  const top = el(doc, "div", "gp-top");
  if (options.prefix) {
    const label = el(doc, "span", "range-dash gp-prefix");
    label.textContent = options.prefix;
    top.append(label);
  }
  top.append(select);
  box.append(top, field);
  return { box, select, input, field };
}

function functionWithId(scene: Pick<Scene, "items">, id: string): FunctionItem | undefined {
  return scene.items.find((i): i is FunctionItem => i.kind === "function" && i.id === id);
}

/** What a function is called in the select: "f1: y = x^2 (0 ≤ x ≤ 2)". */
export function functionChoiceText(item: FunctionItem): string {
  const expr = item.expr.trim() === "" ? "(empty)" : item.expr;
  return `${item.id}: y = ${expr}${item.domain ? ` (${formatDomain(item.domain)})` : ""}`;
}

/** Shows the scene's functions and the item's choice; an id that is not there (any more) stays as an option, marked missing. */
export function fillGraphPicker(picker: GraphPicker, scene: Pick<Scene, "items">, id: string | undefined, expr: string, axis = false): void {
  const doc = picker.select.ownerDocument;
  const options: { value: string; text: string }[] = scene.items
    .filter((i): i is FunctionItem => i.kind === "function")
    .map((i) => ({ value: ID + i.id, text: functionChoiceText(i) }));
  if (id !== undefined && !options.some((o) => o.value === ID + id)) options.unshift({ value: ID + id, text: id === "" ? "choose…" : `${id} (missing)` });
  if (axis) options.unshift({ value: AXIS, text: "the x-axis (y = 0)" });
  options.push({ value: EXPRESSION, text: "expression…" });
  const key = JSON.stringify(options);
  if (picker.select.dataset.key !== key) {
    picker.select.dataset.key = key;
    picker.select.replaceChildren(
      ...options.map((o) => {
        const option = doc.createElement("option");
        option.value = o.value;
        option.textContent = o.text;
        return option;
      }),
    );
  }
  const mode = id !== undefined ? ID + id : axis && expr.trim() === "0" ? AXIS : EXPRESSION;
  picker.select.value = mode;
  picker.field.hidden = mode !== EXPRESSION;
  const shown = mode === EXPRESSION ? expr : "";
  if (picker.input.value !== shown && (doc.activeElement !== picker.input || picker.input.value.trim() !== shown.trim())) picker.input.value = shown;
}

/** What errors of tangents and shadings depend on besides the item: the parameter names and the functions. */
export function graphsKey(scene: Pick<Scene, "items">): string {
  return JSON.stringify(scene.items.flatMap((i): unknown[] => (i.kind === "parameter" ? [i.name] : i.kind === "function" ? [[i.id, i.expr, i.domain ?? null]] : [])));
}
