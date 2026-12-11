/**
 * The shading list: one row per shaded region, plus an "Add shading" button.
 *
 * A row has show/hide, colour, the kind of region and its fields, the
 * shading style and tone, and a remove button:
 *
 * - "Between graphs": y = f and y = g (empty g = the x-axis), as in "the
 *   area under x^2".
 * - "Inequality": `y > 2x + 1`, `x^2 < y < x + 2`.
 *
 * Either can be limited to x from … to …, as in "from 0 to 2".
 *
 * Errors show inline under the fields, with the faulty part marked. The
 * list itself comes from item-list.ts.
 */
import { newRegion, setRegionShape, type Item, type ItemPatch, type RegionItem, type Scene, type ShadingStyle } from "@bluegraph/core";
import { fillErrorLine, firstError, parameterKey } from "./error-line.js";
import { blurOnEnter, el, errorLine, expressionInput, mountItemList, prefixedField } from "./item-list.js";
import type { SceneStore } from "./store.js";
import { formatRangeValue, parseRangeValue } from "./view-ranges.js";

const SHAPES: { value: RegionItem["shape"]; label: string }[] = [
  { value: "between", label: "Between graphs" },
  { value: "inequality", label: "Inequality" },
];

const STYLES: { value: ShadingStyle; label: string }[] = [
  { value: "hatch", label: "Hatching" },
  { value: "crosshatch", label: "Cross-hatching" },
  { value: "smudge", label: "Smudged" },
];

type TextField = "f" | "g" | "inequality";

interface Body {
  readonly main: HTMLElement;
  readonly focus: HTMLElement;
  readonly shape: HTMLSelectElement;
  readonly between: HTMLElement;
  readonly inequalityGroup: HTMLElement;
  readonly text: Record<TextField, HTMLInputElement>;
  readonly min: HTMLInputElement;
  readonly max: HTMLInputElement;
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
    addClass: "fn-add rg-add",
    addText: "+ Add shading",
    noun: "shading",
    items: (scene) => scene.items.filter((i: Item): i is RegionItem => i.kind === "region"),
    create: (scene) => newRegion(scene),
    build: (doc, id, edit) => buildBody(doc, id, edit, (shape) => store.update((s) => setRegionShape(s, id, shape))),
    update: updateBody,
  });
}

function buildBody(doc: Document, id: string, edit: (patch: ItemPatch) => void, setShape: (shape: RegionItem["shape"]) => void): Body {
  const shape = select(doc, "rg-shape", SHAPES);
  shape.addEventListener("change", () => setShape(shape.value as RegionItem["shape"]));

  const text = {
    f: expressionInput(doc, "e.g. x^2", (value) => edit({ f: value })),
    g: expressionInput(doc, "0 (the x-axis)", (value) => edit({ g: value })),
    inequality: expressionInput(doc, "e.g. y > 2x + 1", (value) => edit({ inequality: value })),
  };

  // x from … to …: applied when committed; empty means no limit.
  const rangeInput = (end: "min" | "max") => {
    const input = el(doc, "input", "range-input rg-range-input");
    input.type = "text";
    input.inputMode = "decimal";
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
    const read = (input: HTMLInputElement) => (input.value.trim() === "" ? undefined : parseRangeValue(input.value));
    const lo = read(min);
    const hi = read(max);
    const unreadable = lo === null || hi === null;
    const reversed = lo != null && hi != null && !(lo < hi);
    min.setAttribute("aria-invalid", String(lo === null || reversed));
    max.setAttribute("aria-invalid", String(hi === null || reversed));
    const problem = unreadable ? "Type a number, or leave the field empty." : reversed ? "“from” must be less than “to”." : null;
    rangeError.textContent = problem ?? "";
    rangeError.hidden = problem === null;
    if (lo === null || hi === null || reversed) return;
    edit({ domain: lo === undefined && hi === undefined ? null : { ...(lo !== undefined ? { min: lo } : {}), ...(hi !== undefined ? { max: hi } : {}) } });
  };
  const range = el(doc, "div", "rg-range");
  const from = el(doc, "span", "range-dash");
  from.textContent = "x from";
  const to = el(doc, "span", "range-dash");
  to.textContent = "to";
  range.append(from, min, to, max);

  const between = el(doc, "div", "rg-group");
  between.append(prefixedField(doc, "y =", text.f), prefixedField(doc, "and y =", text.g));
  const inequalityGroup = el(doc, "div", "rg-group");
  inequalityGroup.append(prefixedField(doc, "", text.inequality));

  const error = errorLine(doc, `rg-error-${id}`);
  for (const input of Object.values(text)) input.setAttribute("aria-describedby", error.id);

  const style = select(doc, "rg-style", STYLES);
  style.addEventListener("change", () => edit({ style: style.value as ShadingStyle }));
  const tone = el(doc, "input", "rg-tone");
  tone.type = "range";
  tone.min = "0";
  tone.max = "1";
  tone.step = "0.05";
  tone.addEventListener("input", () => edit({ tone: Number(tone.value) }));
  const toneLabel = el(doc, "label", "rg-tone-label");
  toneLabel.append("Tone", tone);
  const look = el(doc, "div", "rg-look");
  look.append(style, toneLabel);

  const main = el(doc, "div", "fn-main rg-main");
  main.append(shape, between, inequalityGroup, error, range, rangeError, look);
  return { main, focus: text.f, shape, between, inequalityGroup, text, min, max, error, style, tone, checked: null };
}

function updateBody(body: Body, item: RegionItem, n: number, li: HTMLLIElement, scene: Scene): void {
  const doc = li.ownerDocument;
  body.shape.value = item.shape;
  body.shape.setAttribute("aria-label", `Kind of shading ${n}`);
  body.between.hidden = item.shape !== "between";
  body.inequalityGroup.hidden = item.shape !== "inequality";

  const texts: Record<TextField, string> =
    item.shape === "between" ? { f: item.f, g: item.g, inequality: "" } : { f: "", g: "", inequality: item.inequality };
  for (const key of ["f", "g", "inequality"] as const) {
    if (body.text[key].value !== texts[key]) body.text[key].value = texts[key];
  }
  body.text.f.setAttribute("aria-label", `Shading ${n}: first graph`);
  body.text.g.setAttribute("aria-label", `Shading ${n}: second graph`);
  body.text.inequality.setAttribute("aria-label", `Shading ${n}: inequality`);

  // The x-range follows the scene unless the user is typing in it.
  const domain = item.domain;
  for (const [input, value] of [
    [body.min, domain?.min],
    [body.max, domain?.max],
  ] as const) {
    if (doc.activeElement !== input && input.getAttribute("aria-invalid") !== "true") input.value = value === undefined ? "" : formatRangeValue(value, Math.abs(value) || 1);
  }
  body.min.setAttribute("aria-label", `Shading ${n}: x from`);
  body.max.setAttribute("aria-label", `Shading ${n}: x to`);

  body.style.value = item.style;
  body.style.setAttribute("aria-label", `Style of shading ${n}`);
  if (Number(body.tone.value) !== item.tone) body.tone.value = String(item.tone);
  body.tone.setAttribute("aria-label", `Tone of shading ${n}`);

  const key = JSON.stringify([item.shape, texts, parameterKey(scene)]);
  if (body.checked !== key) {
    body.checked = key;
    const problem = firstError(item, scene);
    li.classList.toggle("has-error", problem !== null);
    for (const k of ["f", "g", "inequality"] as const) body.text[k].setAttribute("aria-invalid", String(problem?.field === k));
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
