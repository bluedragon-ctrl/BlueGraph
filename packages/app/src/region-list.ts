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
 * Like the function list it only edits the scene through the store, redraws
 * from the store's scene and keeps rows by item id, so typing is never
 * interrupted. Errors show inline under the fields, with the faulty part
 * marked.
 */
import { compileFunction, parseInequality, type ExpressionError, type RegionField, type RegionItem, type Scene, type ShadingStyle } from "@bluegraph/core";
import { fillErrorLine } from "./error-line.js";
import { addRegion, removeItem, setRegionShape, updateItem, type RegionPatch } from "./scene-edit.js";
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

interface Row {
  readonly li: HTMLLIElement;
  readonly visible: HTMLInputElement;
  readonly color: HTMLInputElement;
  readonly shape: HTMLSelectElement;
  readonly between: HTMLElement;
  readonly inequalityGroup: HTMLElement;
  readonly text: Record<TextField, HTMLInputElement>;
  readonly min: HTMLInputElement;
  readonly max: HTMLInputElement;
  readonly rangeError: HTMLElement;
  readonly error: HTMLElement;
  readonly style: HTMLSelectElement;
  readonly tone: HTMLInputElement;
  readonly remove: HTMLButtonElement;
  /** The texts the error line was computed for. */
  checked: string | null;
}

/** The first error in a region's texts, with the field it is in. An empty field is not an error yet. */
export function regionError(item: RegionItem): { field: RegionField; error: ExpressionError } | null {
  if (item.shape === "inequality") {
    if (item.inequality.trim() === "") return null;
    const r = parseInequality(item.inequality);
    return r.ok ? null : { field: "inequality", error: r.error };
  }
  for (const field of ["f", "g"] as const) {
    const text = item[field];
    if (text.trim() === "") continue;
    const r = compileFunction(text);
    if (!r.ok) return { field, error: r.error };
  }
  return null;
}

/** Builds the list into `container` and keeps it in sync with `store`. Returns a function that detaches it. */
export function mountRegionList(container: HTMLElement, store: SceneStore): () => void {
  const doc = container.ownerDocument;
  const section = el(doc, "section", "regions");
  section.setAttribute("aria-label", "Shading");
  const list = el(doc, "ul", "rg-list");
  const add = el(doc, "button", "fn-add rg-add");
  add.type = "button";
  add.textContent = "+ Add shading";
  add.addEventListener("click", () => {
    const result = addRegion(store.scene);
    store.set(result.scene);
    rows.get(result.id)?.text.f.focus();
  });
  section.append(list, add);
  container.append(section);

  const rows = new Map<string, Row>();

  function createRow(id: string): Row {
    const li = el(doc, "li", "fn rg");
    li.dataset.id = id;
    const edit = (patch: RegionPatch) => store.update((s) => updateItem(s, id, patch));

    const visible = el(doc, "input", "fn-visible");
    visible.type = "checkbox";
    visible.addEventListener("change", () => edit({ visible: visible.checked }));

    const color = el(doc, "input", "fn-color");
    color.type = "color";
    color.addEventListener("input", () => edit({ color: color.value }));

    const shape = select(doc, "rg-shape", SHAPES);
    shape.addEventListener("change", () => store.update((s) => setRegionShape(s, id, shape.value as RegionItem["shape"])));

    const textInput = (field: TextField, placeholder: string) => {
      const input = el(doc, "input", "fn-expr");
      input.type = "text";
      input.placeholder = placeholder;
      for (const [k, v] of Object.entries({ autocomplete: "off", autocapitalize: "off", autocorrect: "off", spellcheck: "false", enterkeyhint: "done" })) {
        input.setAttribute(k, v);
      }
      input.addEventListener("input", () => edit({ [field]: input.value }));
      input.addEventListener("keydown", (e) => {
        if (e.key === "Enter") input.blur();
      });
      return input;
    };
    const field = (prefix: string, input: HTMLInputElement) => {
      const box = el(doc, "div", "fn-field");
      const label = el(doc, "span", "fn-prefix");
      label.textContent = prefix;
      label.setAttribute("aria-hidden", "true");
      box.append(label, input);
      return box;
    };
    const text = {
      f: textInput("f", "e.g. x^2"),
      g: textInput("g", "0 (the x-axis)"),
      inequality: textInput("inequality", "e.g. y > 2x + 1"),
    };

    // x from … to …: applied when committed; empty means no limit.
    const rangeInput = (end: "min" | "max") => {
      const input = el(doc, "input", "range-input rg-range-input");
      input.type = "text";
      input.inputMode = "decimal";
      input.placeholder = end === "min" ? "−∞" : "∞";
      input.setAttribute("autocomplete", "off");
      input.addEventListener("change", () => commitRange());
      input.addEventListener("keydown", (e) => {
        if (e.key === "Enter") input.blur();
      });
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
    between.append(field("y =", text.f), field("and y =", text.g));
    const inequalityGroup = el(doc, "div", "rg-group");
    inequalityGroup.append(field("", text.inequality));

    const error = el(doc, "p", "fn-error");
    error.id = `rg-error-${id}`;
    error.hidden = true;
    error.setAttribute("aria-live", "polite");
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

    const remove = el(doc, "button", "fn-remove");
    remove.type = "button";
    remove.textContent = "×";
    remove.addEventListener("click", () => {
      const regions = () => store.scene.items.filter((i) => i.kind === "region");
      const index = regions().findIndex((i) => i.id === id);
      store.update((s) => removeItem(s, id));
      const next = regions()[Math.min(index, regions().length - 1)];
      (next ? rows.get(next.id)?.remove : add)?.focus();
    });

    li.append(visible, color, main, remove);
    return { li, visible, color, shape, between, inequalityGroup, text, min, max, rangeError, error, style, tone, remove, checked: null };
  }

  function updateRow(row: Row, item: RegionItem, index: number): void {
    const n = index + 1;
    const doc = row.li.ownerDocument;
    row.li.style.setProperty("--fn-color", item.color);
    row.li.classList.toggle("is-hidden", !item.visible);
    row.visible.checked = item.visible;
    row.visible.setAttribute("aria-label", `Show shading ${n}`);
    if (row.color.value.toLowerCase() !== item.color.toLowerCase()) row.color.value = item.color;
    row.color.setAttribute("aria-label", `Colour of shading ${n}`);
    row.shape.value = item.shape;
    row.shape.setAttribute("aria-label", `Kind of shading ${n}`);
    row.between.hidden = item.shape !== "between";
    row.inequalityGroup.hidden = item.shape !== "inequality";

    const texts: Record<TextField, string> =
      item.shape === "between" ? { f: item.f, g: item.g, inequality: "" } : { f: "", g: "", inequality: item.inequality };
    for (const key of ["f", "g", "inequality"] as const) {
      if (row.text[key].value !== texts[key]) row.text[key].value = texts[key];
    }
    row.text.f.setAttribute("aria-label", `Shading ${n}: first graph`);
    row.text.g.setAttribute("aria-label", `Shading ${n}: second graph`);
    row.text.inequality.setAttribute("aria-label", `Shading ${n}: inequality`);

    // The x-range follows the scene unless the user is typing in it.
    const domain = item.domain;
    for (const [input, value] of [
      [row.min, domain?.min],
      [row.max, domain?.max],
    ] as const) {
      if (doc.activeElement !== input && input.getAttribute("aria-invalid") !== "true") input.value = value === undefined ? "" : formatRangeValue(value, Math.abs(value) || 1);
    }
    row.min.setAttribute("aria-label", `Shading ${n}: x from`);
    row.max.setAttribute("aria-label", `Shading ${n}: x to`);

    row.style.value = item.style;
    row.style.setAttribute("aria-label", `Style of shading ${n}`);
    if (Number(row.tone.value) !== item.tone) row.tone.value = String(item.tone);
    row.tone.setAttribute("aria-label", `Tone of shading ${n}`);
    row.remove.setAttribute("aria-label", `Remove shading ${n}`);

    const key = JSON.stringify([item.shape, texts]);
    if (row.checked !== key) {
      row.checked = key;
      const problem = regionError(item);
      row.li.classList.toggle("has-error", problem !== null);
      for (const k of ["f", "g", "inequality"] as const) row.text[k].setAttribute("aria-invalid", String(problem?.field === k));
      fillErrorLine(row.error, problem ? texts[problem.field] : "", problem?.error ?? null);
    }
  }

  function render(scene: Scene): void {
    const regions = scene.items.filter((i): i is RegionItem => i.kind === "region");
    const ids = new Set(regions.map((i) => i.id));
    for (const [id, row] of rows) {
      if (!ids.has(id)) {
        row.li.remove();
        rows.delete(id);
      }
    }
    regions.forEach((item, index) => {
      let row = rows.get(item.id);
      if (!row) {
        row = createRow(item.id);
        rows.set(item.id, row);
      }
      updateRow(row, item, index);
      if (list.children[index] !== row.li) list.insertBefore(row.li, list.children[index] ?? null);
    });
    section.classList.toggle("is-empty", regions.length === 0);
  }

  render(store.scene);
  const unsubscribe = store.subscribe((scene) => render(scene));
  return () => {
    unsubscribe();
    section.remove();
  };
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

function el<K extends keyof HTMLElementTagNameMap>(doc: Document, tag: K, className: string): HTMLElementTagNameMap[K] {
  const node = doc.createElement(tag);
  node.className = className;
  return node;
}
