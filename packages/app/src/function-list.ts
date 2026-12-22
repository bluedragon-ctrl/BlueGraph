/**
 * The function list (y = f(x), 2D) and the surface list (z = f(x, y), 3D):
 * one row per item with show/hide, colour, the expression and a remove
 * button. Rows show expression errors inline, with
 * the faulty part of the text marked. The expression always shows; an open row
 * adds the colour and a surface's style. A function also shows its name (its id),
 * the name shadings and tangents list it under; the student may change it.
 * The list itself comes from item-list.ts.
 */
import { itemIdProblem, newFunction, newSurface, renameItem, type FunctionItem, type Item, type Scene, type SurfaceItem } from "@bluegraph/core";
import { cleanStyleField } from "./clean-style.js";
import { fillErrorLine, firstError, parameterKey } from "./error-line.js";
import { el, errorLine, expressionInput, mountItemList, prefixedField } from "./item-list.js";
import { openRowOf } from "./open-row.js";
import type { SceneStore } from "./store.js";

export interface FunctionListOptions {
  /** Placeholder of an empty expression field. */
  placeholder?: string;
}

interface ExpressionListConfig<T extends FunctionItem | SurfaceItem> {
  kind: T["kind"];
  sectionClass: string;
  label: string;
  add: { group: string; label: string; example: string };
  noun: string;
  prefix: string;
  placeholder: string;
  /** Show the item's name (its id) above the expression, editable. */
  named: boolean;
  create(scene: Scene): T;
}

function mountExpressionList<T extends FunctionItem | SurfaceItem>(container: HTMLElement, store: SceneStore, config: ExpressionListConfig<T>): () => void {
  const capital = config.noun[0]!.toUpperCase() + config.noun.slice(1);
  return mountItemList(container, store, {
    sectionClass: config.sectionClass,
    label: config.label,
    listClass: "fn-list",
    rowClass: "fn",
    add: config.add,
    noun: config.noun,
    items: (scene) => scene.items.filter((i: Item): i is T => i.kind === config.kind),
    create: config.create,
    build(doc, id, edit) {
      const expr = expressionInput(doc, config.placeholder, (value) => edit({ expr: value }));
      const error = errorLine(doc, `fn-error-${id}`);
      expr.setAttribute("aria-describedby", error.id);
      const main = el(doc, "div", "fn-main");
      const name = config.named ? nameInput(doc, container, store, id) : null;
      if (name) main.append(name);
      main.append(prefixedField(doc, config.prefix, expr), error);
      // Only surfaces have styles; a function is just a line.
      const style = config.kind === "surface" ? cleanStyleField(doc, (clean) => edit({ clean })) : null;
      style?.box.classList.add("open-only");
      if (style) main.append(style.box);
      // `checked`: the expression the error line was computed for.
      return { main, focus: expr, expr, name, error, style, checked: null as string | null };
    },
    update(body, item, n, li, scene) {
      if (body.expr.value !== item.expr) body.expr.value = item.expr;
      body.expr.setAttribute("aria-label", `${capital} ${n}`);
      if (body.name) {
        if (body.name.ownerDocument.activeElement !== body.name) body.name.value = item.id;
        body.name.setAttribute("aria-label", `Name of ${config.noun} ${n}`);
      }
      if (body.style && item.kind === "surface") {
        body.style.select.value = item.clean ?? "shaded";
        body.style.select.setAttribute("aria-label", `Style of ${config.noun} ${n}`);
      }
      const key = `${item.expr}\n${parameterKey(scene)}`;
      if (body.checked === key) return;
      body.checked = key;
      const problem = firstError(item, scene);
      li.classList.toggle("has-error", problem !== null);
      body.expr.setAttribute("aria-invalid", String(problem !== null));
      fillErrorLine(body.error, item.expr, problem?.error ?? null);
    },
  });
}

/** Builds the function list into `container` and keeps it in sync with `store`. Returns a function that detaches it. */
export function mountFunctionList(container: HTMLElement, store: SceneStore, options: FunctionListOptions = {}): () => void {
  return mountExpressionList<FunctionItem>(container, store, {
    kind: "function",
    sectionClass: "functions",
    label: "Functions",
    add: { group: "Graphs", label: "Function", example: "y = f(x)" },
    noun: "function",
    prefix: "y =",
    placeholder: options.placeholder ?? "e.g. x^2 - 1",
    named: true,
    create: (scene) => newFunction(scene),
  });
}

/** Builds the surface list of 3D graphs into `container`. Returns a function that detaches it. */
export function mountSurfaceList(container: HTMLElement, store: SceneStore, options: FunctionListOptions = {}): () => void {
  return mountExpressionList<SurfaceItem>(container, store, {
    kind: "surface",
    sectionClass: "surfaces",
    label: "Surfaces",
    add: { group: "Objects", label: "Surface", example: "z = f(x, y)" },
    noun: "surface",
    prefix: "z =",
    placeholder: options.placeholder ?? "e.g. x^2 - y^2",
    named: false,
    create: (scene) => newSurface(scene),
  });
}

/**
 * The name of item `id`, as a small field above the expression. A valid new
 * name renames the item (and what refers to it) when the field is left; an
 * invalid one is explained and put back.
 */
function nameInput(d: Document, container: HTMLElement, store: SceneStore, id: string): HTMLInputElement {
  const input = el(d, "input", "fn-name");
  input.type = "text";
  input.value = id;
  input.title = "Name: shadings and tangents list the graph under it";
  for (const [k, v] of Object.entries({ autocomplete: "off", autocapitalize: "off", autocorrect: "off", spellcheck: "false", enterkeyhint: "done" })) {
    input.setAttribute(k, v);
  }
  input.addEventListener("input", () => {
    input.setCustomValidity(itemIdProblem(store.scene, id, input.value.trim()) ?? "");
    input.reportValidity();
  });
  input.addEventListener("keydown", (e) => {
    if (e.key === "Enter") input.blur();
    if (e.key === "Escape") {
      input.value = id;
      input.blur();
    }
  });
  input.addEventListener("change", () => {
    const next = input.value.trim();
    input.setCustomValidity("");
    if (itemIdProblem(store.scene, id, next) !== null) {
      input.value = id;
      return;
    }
    const openRow = openRowOf(store);
    const open = openRow.id === id;
    store.update((s) => renameItem(s, id, next));
    if (open) openRow.open(next);
    // The row is built again for the new id; keep the keyboard in it if the focus was lost.
    setTimeout(() => {
      if (d.activeElement === d.body || d.activeElement === null) {
        container.querySelector<HTMLElement>(`li.fn[data-id="${next}"] .fn-expr`)?.focus();
      }
    });
  });
  return input;
}
