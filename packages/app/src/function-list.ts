/**
 * The function list: one row per function with show/hide, colour, the
 * expression and a remove button, plus an "Add function" button. Rows show
 * expression errors inline, with the faulty part of the text marked.
 *
 * The list only edits the scene through the store and redraws from the
 * store's scene, so changes made elsewhere (later: by Claude) show up too.
 * Rows are kept by item id, so typing is never interrupted by a redraw.
 */
import { compileFunction, type ExpressionError, type FunctionItem, type Scene } from "@bluegraph/core";
import { addFunction, removeItem, updateItem } from "./scene-edit.js";
import type { SceneStore } from "./store.js";

interface Row {
  readonly li: HTMLLIElement;
  readonly visible: HTMLInputElement;
  readonly color: HTMLInputElement;
  readonly expr: HTMLInputElement;
  readonly error: HTMLElement;
  readonly remove: HTMLButtonElement;
  /** The expression the error message was computed for. */
  checkedExpr: string | null;
}

export interface FunctionListOptions {
  /** Placeholder of an empty expression field. */
  placeholder?: string;
}

/** Builds the list into `container` and keeps it in sync with `store`. Returns a function that detaches it. */
export function mountFunctionList(container: HTMLElement, store: SceneStore, options: FunctionListOptions = {}): () => void {
  const doc = container.ownerDocument;
  const section = el(doc, "section", "functions");
  section.setAttribute("aria-label", "Functions");
  const list = el(doc, "ul", "fn-list");
  const add = el(doc, "button", "fn-add");
  add.type = "button";
  add.textContent = "+ Add function";
  add.addEventListener("click", () => {
    const result = addFunction(store.scene);
    store.set(result.scene);
    rows.get(result.id)?.expr.focus();
  });
  section.append(list, add);
  container.append(section);

  const rows = new Map<string, Row>();

  function createRow(id: string): Row {
    const li = el(doc, "li", "fn");
    li.dataset.id = id;

    const visible = el(doc, "input", "fn-visible");
    visible.type = "checkbox";
    visible.addEventListener("change", () => store.update((s) => updateItem(s, id, { visible: visible.checked })));

    const color = el(doc, "input", "fn-color");
    color.type = "color";
    color.addEventListener("input", () => store.update((s) => updateItem(s, id, { color: color.value })));

    const prefix = el(doc, "span", "fn-prefix");
    prefix.textContent = "y =";
    prefix.setAttribute("aria-hidden", "true");
    const expr = el(doc, "input", "fn-expr");
    expr.type = "text";
    expr.placeholder = options.placeholder ?? "e.g. x^2 - 1";
    for (const [k, v] of Object.entries({ autocomplete: "off", autocapitalize: "off", autocorrect: "off", spellcheck: "false", enterkeyhint: "done" })) {
      expr.setAttribute(k, v);
    }
    expr.addEventListener("input", () => store.update((s) => updateItem(s, id, { expr: expr.value })));
    expr.addEventListener("keydown", (e) => {
      if (e.key === "Enter") expr.blur();
    });
    const field = el(doc, "div", "fn-field");
    field.append(prefix, expr);

    const error = el(doc, "p", "fn-error");
    error.id = `fn-error-${id}`;
    error.hidden = true;
    error.setAttribute("aria-live", "polite");
    expr.setAttribute("aria-describedby", error.id);

    const main = el(doc, "div", "fn-main");
    main.append(field, error);

    const remove = el(doc, "button", "fn-remove");
    remove.type = "button";
    remove.textContent = "×";
    remove.addEventListener("click", () => {
      const index = store.scene.items.findIndex((i) => i.id === id);
      store.update((s) => removeItem(s, id));
      // Keep the keyboard focus in the list.
      const items = store.scene.items;
      const next = items[Math.min(index, items.length - 1)];
      (next ? rows.get(next.id)?.remove : add)?.focus();
    });

    li.append(visible, color, main, remove);
    return { li, visible, color, expr, error, remove, checkedExpr: null };
  }

  function updateRow(row: Row, item: FunctionItem, index: number): void {
    const n = index + 1;
    row.li.style.setProperty("--fn-color", item.color);
    row.li.classList.toggle("is-hidden", !item.visible);
    row.visible.checked = item.visible;
    row.visible.setAttribute("aria-label", `Show function ${n}`);
    if (row.color.value.toLowerCase() !== item.color.toLowerCase()) row.color.value = item.color;
    row.color.setAttribute("aria-label", `Colour of function ${n}`);
    if (row.expr.value !== item.expr) row.expr.value = item.expr;
    row.expr.setAttribute("aria-label", `Function ${n}`);
    row.remove.setAttribute("aria-label", `Remove function ${n}`);
    if (row.checkedExpr !== item.expr) {
      row.checkedExpr = item.expr;
      showError(row, item.expr, expressionError(item.expr));
    }
  }

  function render(scene: Scene): void {
    const functions = scene.items.filter((i): i is FunctionItem => i.kind === "function");
    const ids = new Set(functions.map((i) => i.id));
    for (const [id, row] of rows) {
      if (!ids.has(id)) {
        row.li.remove();
        rows.delete(id);
      }
    }
    functions.forEach((item, index) => {
      let row = rows.get(item.id);
      if (!row) {
        row = createRow(item.id);
        rows.set(item.id, row);
      }
      updateRow(row, item, index);
      // Keep the DOM order equal to the scene order (moves only what is out of place).
      if (list.children[index] !== row.li) list.insertBefore(row.li, list.children[index] ?? null);
    });
    section.classList.toggle("is-empty", functions.length === 0);
  }

  render(store.scene);
  const unsubscribe = store.subscribe((scene) => render(scene));
  return () => {
    unsubscribe();
    section.remove();
  };
}

/** The error to show for an expression, or null. An empty field is not an error yet. */
export function expressionError(expr: string): ExpressionError | null {
  if (expr.trim() === "") return null;
  const result = compileFunction(expr);
  return result.ok ? null : result.error;
}

/** Fills the error line: the message, then the text with the faulty part marked. */
function showError(row: Row, expr: string, error: ExpressionError | null): void {
  const { error: p, expr: input } = row;
  row.li.classList.toggle("has-error", error !== null);
  input.setAttribute("aria-invalid", String(error !== null));
  p.replaceChildren();
  p.hidden = error === null;
  if (!error) return;
  const doc = p.ownerDocument;
  const message = el(doc, "span", "fn-error-message");
  message.textContent = error.message;
  const start = Math.max(0, Math.min(error.start, expr.length));
  const end = Math.max(start, Math.min(error.end, expr.length));
  const code = el(doc, "code", "fn-error-source");
  const mark = el(doc, "mark", end > start ? "fn-error-range" : "fn-error-caret");
  // A zero-width error (for example "incomplete" at the end) gets a caret mark.
  mark.textContent = end > start ? expr.slice(start, end) : "​";
  code.append(expr.slice(0, start), mark, expr.slice(end));
  p.append(message, code);
}

function el<K extends keyof HTMLElementTagNameMap>(doc: Document, tag: K, className: string): HTMLElementTagNameMap[K] {
  const node = doc.createElement(tag);
  node.className = className;
  return node;
}
