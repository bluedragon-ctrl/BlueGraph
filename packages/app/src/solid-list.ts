/**
 * The solid list of 3D graphs: one row per solid with its shape, the sizes
 * that count for that shape, where its base stands, and whether its corners
 * get letters. A row is a row list as in item-list.ts; sizes are numbers (a
 * decimal point or comma), checked as they are typed.
 */
import { SOLID_SHAPES, newSolid, solidSpec, type Item, type ItemPatch, type Scene, type SolidItem, type SolidShape } from "@bluegraph/core";
import { cleanStyleField } from "./clean-style.js";
import { blurOnEnter, el, fieldGroup, mountItemList, NOT_A_NUMBER } from "./item-list.js";
import { solidSummary } from "./summaries.js";
import type { SceneStore } from "./store.js";
import { formatRangeValue, parseRangeValue } from "./view-ranges.js";

type SizeKey = "side" | "width" | "depth" | "height" | "radius" | "sides";
type PlaceKey = "x" | "y" | "z";

/** The sizes that matter for each shape, in the order they are shown. */
export const SIZE_FIELDS: Record<SolidShape, readonly SizeKey[]> = {
  cube: ["side"],
  cuboid: ["width", "depth", "height"],
  prism: ["sides", "side", "height"],
  pyramid: ["sides", "side", "height"],
  cylinder: ["radius", "height"],
  cone: ["radius", "height"],
  sphere: ["radius"],
};

/** Order of the size fields in a row. */
const SIZE_ORDER: readonly SizeKey[] = ["sides", "side", "width", "depth", "radius", "height"];

const SIZE_LABELS: Record<SizeKey, string> = { side: "edge", width: "width", depth: "depth", height: "height", radius: "radius", sides: "corners" };

/** Whether `value` is acceptable for the size field `key` (positive; corners a whole number from 3 to 12). */
export function sizeProblem(key: SizeKey, value: number): string | null {
  if (key === "sides") return Number.isInteger(value) && value >= 3 && value <= 12 ? null : "A base has 3 to 12 corners.";
  return value > 0 ? null : `The ${SIZE_LABELS[key]} must be greater than 0.`;
}

export function numberInput(doc: Document, label: string, onValue: (value: number) => string | null): HTMLInputElement {
  const input = el(doc, "input", "range-input an-coord");
  input.type = "text";
  input.inputMode = "decimal";
  input.setAttribute("autocomplete", "off");
  input.setAttribute("aria-label", label);
  input.addEventListener("change", () => {
    const n = parseRangeValue(input.value);
    const problem = n === null ? NOT_A_NUMBER : onValue(n);
    input.setAttribute("aria-invalid", String(problem !== null));
    input.title = problem ?? "";
  });
  blurOnEnter(input);
  return input;
}

export function field(doc: Document, name: string, input: HTMLInputElement): HTMLElement {
  const box = el(doc, "label", "so-field");
  const text = el(doc, "span", "range-dash");
  text.textContent = name;
  box.append(text, input);
  return box;
}

function solidBody(doc: Document, edit: (patch: ItemPatch) => void) {
  const shape = el(doc, "select", "so-shape");
  for (const s of SOLID_SHAPES) {
    const option = el(doc, "option", "");
    option.value = s;
    option.textContent = s;
    shape.append(option);
  }
  shape.addEventListener("change", () => edit({ shape: shape.value as SolidShape }));

  const sizes = {} as Record<SizeKey, { input: HTMLInputElement; box: HTMLElement }>;
  const sizeRow = el(doc, "div", "an-at so-sizes");
  for (const key of SIZE_ORDER) {
    const input = numberInput(doc, "", (n) => {
      const problem = sizeProblem(key, n);
      if (!problem) edit({ [key]: n });
      return problem;
    });
    const box = field(doc, SIZE_LABELS[key], input);
    sizes[key] = { input, box };
    sizeRow.append(box);
  }

  const place = {} as Record<PlaceKey, HTMLInputElement>;
  const placeRow = el(doc, "div", "an-at so-place");
  for (const key of ["x", "y", "z"] as const) {
    place[key] = numberInput(doc, "", (n) => {
      edit({ [key]: n });
      return null;
    });
    placeRow.append(field(doc, key, place[key]));
  }

  const labels = el(doc, "input", "so-labels");
  labels.type = "checkbox";
  labels.addEventListener("change", () => edit({ labels: labels.checked }));
  const labelsBox = el(doc, "label", "so-field");
  const labelsText = el(doc, "span", "range-dash");
  labelsText.textContent = "Label corners";
  labelsBox.append(labels, labelsText);

  const main = el(doc, "div", "fn-main an-main");
  const style = cleanStyleField(doc, (clean) => edit({ clean }));
  main.append(fieldGroup(doc, "Shape", shape, labelsBox), fieldGroup(doc, "Size", sizeRow), fieldGroup(doc, "Base at", placeRow), style.box);
  return { main, focus: shape, shape, sizes, place, labels, style };
}

export function show(input: HTMLInputElement, value: number, span: number): void {
  if (input.ownerDocument.activeElement === input || input.getAttribute("aria-invalid") === "true") return;
  input.value = formatRangeValue(value, span);
}

export function mountSolidList(container: HTMLElement, store: SceneStore): () => void {
  return mountItemList<SolidItem, ReturnType<typeof solidBody>>(container, store, {
    sectionClass: "solids",
    label: "Solids",
    listClass: "an-list",
    rowClass: "fn an so",
    add: { group: "Objects", label: "Solid", example: "cube, cone, sphere" },
    noun: "solid",
    fold: { title: "Solid", summary: solidSummary },
    items: (scene: Scene) => scene.items.filter((i: Item): i is SolidItem => i.kind === "solid"),
    create: (scene) => newSolid(scene, { shape: "cube" }),
    build: (doc, _id, edit) => solidBody(doc, edit),
    update(body, item, n) {
      body.shape.value = item.shape;
      body.style.select.value = item.clean ?? "shaded";
      body.style.select.setAttribute("aria-label", `Solid ${n}: style`);
      body.shape.setAttribute("aria-label", `Solid ${n}: shape`);
      const spec = solidSpec(item);
      const used = SIZE_FIELDS[item.shape];
      for (const key of SIZE_ORDER) {
        const { input, box } = body.sizes[key];
        box.hidden = !used.includes(key);
        input.setAttribute("aria-label", `Solid ${n}: ${SIZE_LABELS[key]}`);
        show(input, spec[key], 1);
      }
      const span = Math.abs(item.x) || Math.abs(item.y) || Math.abs(item.z) || 1;
      for (const key of ["x", "y", "z"] as const) {
        body.place[key].setAttribute("aria-label", `Solid ${n}: ${key}`);
        show(body.place[key], item[key], span);
      }
      body.labels.checked = item.labels;
      body.labels.setAttribute("aria-label", `Solid ${n}: label corners`);
      body.labels.parentElement!.hidden = item.shape === "sphere" || item.shape === "cylinder";
    },
  });
}
