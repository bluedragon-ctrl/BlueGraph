/**
 * The function list: one row per function with show/hide, colour, the
 * expression and a remove button, plus an "Add function" button. Rows show
 * expression errors inline, with the faulty part of the text marked.
 * The list itself comes from item-list.ts.
 */
import { newFunction, type FunctionItem, type Item } from "@bluegraph/core";
import { fillErrorLine, firstError, parameterKey } from "./error-line.js";
import { el, errorLine, expressionInput, mountItemList, prefixedField } from "./item-list.js";
import type { SceneStore } from "./store.js";

export interface FunctionListOptions {
  /** Placeholder of an empty expression field. */
  placeholder?: string;
}

/** Builds the list into `container` and keeps it in sync with `store`. Returns a function that detaches it. */
export function mountFunctionList(container: HTMLElement, store: SceneStore, options: FunctionListOptions = {}): () => void {
  return mountItemList(container, store, {
    sectionClass: "functions",
    label: "Functions",
    listClass: "fn-list",
    rowClass: "fn",
    addClass: "fn-add",
    addText: "+ Add function",
    noun: "function",
    items: (scene) => scene.items.filter((i: Item): i is FunctionItem => i.kind === "function"),
    create: (scene) => newFunction(scene),
    build(doc, id, edit) {
      const expr = expressionInput(doc, options.placeholder ?? "e.g. x^2 - 1", (value) => edit({ expr: value }));
      const error = errorLine(doc, `fn-error-${id}`);
      expr.setAttribute("aria-describedby", error.id);
      const main = el(doc, "div", "fn-main");
      main.append(prefixedField(doc, "y =", expr), error);
      // `checked`: the expression the error line was computed for.
      return { main, focus: expr, expr, error, checked: null as string | null };
    },
    update(body, item, n, li, scene) {
      if (body.expr.value !== item.expr) body.expr.value = item.expr;
      body.expr.setAttribute("aria-label", `Function ${n}`);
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
