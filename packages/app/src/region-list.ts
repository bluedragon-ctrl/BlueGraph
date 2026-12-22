/**
 * The shading list: one row per shaded region, added from the "+ Add" menu.
 *
 * Its fields are the kind of region and its graphs, the x-range, and the
 * shading style and darkness (its tone):
 *
 * - "Area between": each graph is one of the scene's functions (picked
 *   from a list, so the shading follows it), a typed expression, or (the
 *   second one) the x-axis, as in "the area under f1".
 * - "Inequality": `y > 2x + 1`, `x^2 < y < x + 2`.
 *
 * Either can be limited to x from … to …, as in "from 0 to 2"; the ends may
 * use parameters ("from 0 to a").
 *
 * Errors show inline under the fields, with the faulty part marked. The
 * list itself comes from item-list.ts.
 */
import { newRegion, setRegionShape, type Item, type ItemPatch, type RegionItem, type Scene, type ShadingStyle } from "@bluegraph/core";
import { fillErrorLine, firstError } from "./error-line.js";
import { fillGraphPicker, graphPicker, graphsKey, type GraphPicker, type GraphSlot } from "./graph-picker.js";
import { blurOnEnter, el, errorLine, expressionInput, mountItemList, prefixedField } from "./item-list.js";
import { regionSummary } from "./summaries.js";
import type { SceneStore } from "./store.js";
import { formatRangeValue, parseRangeValue } from "./view-ranges.js";

const SHAPES: { value: RegionItem["shape"]; label: string }[] = [
  { value: "between", label: "Area between" },
  { value: "inequality", label: "Inequality" },
];

const STYLES: { value: ShadingStyle; label: string }[] = [
  { value: "hatch", label: "Hatching" },
  { value: "crosshatch", label: "Cross-hatching" },
  { value: "smudge", label: "Smudged" },
];

interface Body {
  readonly main: HTMLElement;
  readonly notes: readonly HTMLElement[];
  readonly focus: HTMLElement;
  readonly shape: HTMLSelectElement;
  readonly between: HTMLElement;
  readonly inequalityGroup: HTMLElement;
  readonly graphs: Record<GraphSlot, GraphPicker>;
  readonly inequality: HTMLInputElement;
  readonly min: HTMLInputElement;
  readonly max: HTMLInputElement;
  readonly rangeError: HTMLElement;
  readonly error: HTMLElement;
  readonly style: HTMLSelectElement;
  readonly tone: HTMLInputElement;
  /** The texts the error line was computed for. */
  checked: string | null;
}

/** Builds the list into `container` and keeps it in sync with `store`. Returns a function that detaches it. */
export function mountRegionList(container: HTMLElement, store: SceneStore): () => void {
  return mountItemList<RegionItem, Body>(container, store, {
    sectionClass: "regions",
    label: "Shading",
    listClass: "rg-list",
    rowClass: "fn rg",
    add: { group: "Annotations", label: "Shading", example: "area under a curve" },
    noun: "shading",
    fold: { title: "Shading", summary: regionSummary },
    items: (scene) => scene.items.filter((i: Item): i is RegionItem => i.kind === "region"),
    create: (scene) => newRegion(scene),
    build: (doc, id, edit) => buildBody(doc, id, edit, (shape) => store.update((s) => setRegionShape(s, id, shape)), store),
    update: updateBody,
  });
}

function buildBody(doc: Document, id: string, edit: (patch: ItemPatch) => void, setShape: (shape: RegionItem["shape"]) => void, store: SceneStore): Body {
  const shape = select(doc, "rg-shape", SHAPES);
  shape.addEventListener("change", () => setShape(shape.value as RegionItem["shape"]));

  const current = (slot: GraphSlot) => () => {
    const item = store.scene.items.find((i): i is RegionItem => i.id === id && i.kind === "region");
    if (!item || item.shape !== "between") return { id: undefined, expr: "" };
    return slot === "f" ? { id: item.fId, expr: item.f } : { id: item.gId, expr: item.g };
  };
  const scene = () => store.scene;
  const graphs = {
    f: graphPicker(doc, { slot: "f", prefix: "", placeholder: "e.g. x^2", scene, current: current("f"), edit }),
    g: graphPicker(doc, { slot: "g", prefix: "and", placeholder: "0 (the x-axis)", axis: true, scene, current: current("g"), edit }),
  };
  const inequality = expressionInput(doc, "e.g. y > 2x + 1", (value) => edit({ inequality: value }));

  // x from … to …: a number or an expression in the parameters, applied when committed; empty means no limit.
  const rangeInput = (end: "min" | "max") => {
    const input = el(doc, "input", "range-input rg-range-input");
    input.type = "text";
    input.placeholder = end === "min" ? "−∞" : "∞";
    input.setAttribute("autocomplete", "off");
    input.addEventListener("change", () => commitRange());
    blurOnEnter(input);
    return input;
  };
  const min = rangeInput("min");
  const max = rangeInput("max");
  const rangeError = el(doc, "p", "range-error");
  rangeError.hidden = true;
  const commitRange = () => {
    // A number is kept as a number; anything else is an expression (its errors show in the error line).
    const read = (input: HTMLInputElement) => (input.value.trim() === "" ? undefined : (parseRangeValue(input.value) ?? input.value.trim()));
    const lo = read(min);
    const hi = read(max);
    const reversed = typeof lo === "number" && typeof hi === "number" && !(lo < hi);
    min.setAttribute("aria-invalid", String(reversed));
    max.setAttribute("aria-invalid", String(reversed));
    rangeError.textContent = reversed ? "“from” must be less than “to”." : "";
    rangeError.hidden = !reversed;
    if (reversed) return;
    edit({ domain: lo === undefined && hi === undefined ? null : { ...(lo !== undefined ? { min: lo } : {}), ...(hi !== undefined ? { max: hi } : {}) } });
  };
  // On one line: x from … to …
  const range = el(doc, "div", "rg-range");
  const from = el(doc, "span", "range-dash");
  from.textContent = "x from";
  const to = el(doc, "span", "range-dash");
  to.textContent = "to";
  range.append(from, min, to, max);

  const between = el(doc, "div", "rg-group");
  between.append(graphs.f.box, graphs.g.box);
  const inequalityGroup = el(doc, "div", "rg-group");
  inequalityGroup.append(prefixedField(doc, "", inequality));

  const error = errorLine(doc, `rg-error-${id}`);
  for (const input of [graphs.f.select, graphs.f.input, graphs.g.select, graphs.g.input, inequality, min, max]) input.setAttribute("aria-describedby", error.id);

  const style = select(doc, "rg-style", STYLES);
  style.addEventListener("change", () => edit({ style: style.value as ShadingStyle }));
  const tone = el(doc, "input", "rg-tone");
  tone.type = "range";
  tone.min = "0";
  tone.max = "1";
  tone.step = "0.05";
  tone.addEventListener("input", () => edit({ tone: Number(tone.value) }));
  const toneLabel = el(doc, "label", "rg-tone-label");
  toneLabel.append("Darkness", tone);
  const look = el(doc, "div", "rg-look");
  look.append(style, toneLabel);

  const main = el(doc, "div", "fn-main rg-main");
  main.append(shape, between, inequalityGroup, range, look);
  return { main, notes: [error, rangeError], focus: graphs.f.select, shape, between, inequalityGroup, graphs, inequality, min, max, rangeError, error, style, tone, checked: null };
}

function updateBody(body: Body, item: RegionItem, n: number, li: HTMLLIElement, scene: Scene): void {
  const doc = li.ownerDocument;
  body.shape.value = item.shape;
  body.shape.setAttribute("aria-label", `Kind of shading ${n}`);
  body.between.hidden = item.shape !== "between";
  body.inequalityGroup.hidden = item.shape !== "inequality";

  if (item.shape === "between") {
    fillGraphPicker(body.graphs.f, scene, item.fId, item.f);
    fillGraphPicker(body.graphs.g, scene, item.gId, item.g, true);
  } else if (body.inequality.value !== item.inequality) body.inequality.value = item.inequality;
  body.graphs.f.select.setAttribute("aria-label", `Shading ${n}: first graph`);
  body.graphs.f.input.setAttribute("aria-label", `Shading ${n}: first graph, expression`);
  body.graphs.g.select.setAttribute("aria-label", `Shading ${n}: second graph`);
  body.graphs.g.input.setAttribute("aria-label", `Shading ${n}: second graph, expression`);
  body.inequality.setAttribute("aria-label", `Shading ${n}: inequality`);

  // The x-range follows the scene unless the user is typing in it.
  const domain = item.domain;
  for (const [input, value] of [
    [body.min, domain?.min],
    [body.max, domain?.max],
  ] as const) {
    const text = value === undefined ? "" : typeof value === "number" ? formatRangeValue(value, Math.abs(value) || 1) : value;
    if (doc.activeElement !== input && (input.getAttribute("aria-invalid") !== "true" || typeof value === "string")) input.value = text;
  }
  body.min.setAttribute("aria-label", `Shading ${n}: x from`);
  body.max.setAttribute("aria-label", `Shading ${n}: x to`);

  body.style.value = item.style;
  body.style.setAttribute("aria-label", `Style of shading ${n}`);
  if (Number(body.tone.value) !== item.tone) body.tone.value = String(item.tone);
  body.tone.setAttribute("aria-label", `Darkness of shading ${n}`);

  const key = JSON.stringify([item, graphsKey(scene)]);
  if (body.checked !== key) {
    body.checked = key;
    const problem = firstError(item, scene);
    li.classList.toggle("has-error", problem !== null);
    const fields: [string, HTMLElement][] = [
      ["f", body.graphs.f.input],
      ["fId", body.graphs.f.select],
      ["g", body.graphs.g.input],
      ["gId", body.graphs.g.select],
      ["inequality", body.inequality],
    ];
    for (const [k, input] of fields) input.setAttribute("aria-invalid", String(problem?.field === k));
    // The ends of the x-range: their own check ("from" < "to") is done when they are committed.
    for (const [k, input] of [["min", body.min], ["max", body.max]] as const) {
      if (problem?.field === k) input.setAttribute("aria-invalid", "true");
      else if (body.rangeError.hidden) input.setAttribute("aria-invalid", "false");
    }
    fillErrorLine(body.error, problem?.source ?? "", problem?.error ?? null);
  }
}

function select(doc: Document, className: string, options: { value: string; label: string }[]): HTMLSelectElement {
  const s = el(doc, "select", `look-paper ${className}`);
  for (const { value, label } of options) {
    const option = doc.createElement("option");
    option.value = value;
    option.textContent = label;
    s.append(option);
  }
  return s;
}
