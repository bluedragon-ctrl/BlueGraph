/**
 * The view range fields (x from … to …, y from … to …) and the "Equal scale"
 * and "Reset view" buttons. A field is applied when it is committed (Enter or
 * leaving it); while the graph is dragged the fields follow the view. A value
 * that cannot be used is explained below the fields and the field goes back
 * to the current view.
 */
import { DEFAULT_VIEW, type View } from "@bluegraph/core";
import { isUsableView, setView } from "./scene-edit.js";
import type { SceneStore } from "./store.js";

type Key = keyof View;

export interface ViewRangeOptions {
  /** Makes the view's scale equal on both axes (needs the canvas size, so the graph does it). */
  onEqualScale(view: View): void;
}

const LABELS: Record<Key, string> = { xMin: "x from", xMax: "x to", yMin: "y from", yMax: "y to" };

/** Shows a range end with as many decimals as the range's size calls for (about 4 significant digits). */
export function formatRangeValue(value: number, span: number): string {
  const decimals = Math.min(10, Math.max(0, 3 - Math.floor(Math.log10(Math.abs(span) || 1))));
  const text = value.toFixed(decimals);
  const trimmed = decimals > 0 ? text.replace(/\.?0+$/, "") : text;
  return trimmed === "-0" ? "0" : trimmed;
}

/** Reads a number typed by a student: decimal point or comma, optional spaces. */
export function parseRangeValue(text: string): number | null {
  const cleaned = text.trim().replace(",", ".").replace(/−/g, "-");
  if (!/^[-+]?(\d+\.?\d*|\.\d+)(e[-+]?\d+)?$/i.test(cleaned)) return null;
  const value = Number(cleaned);
  return Number.isFinite(value) ? value : null;
}

export function mountViewRanges(container: HTMLElement, store: SceneStore, options: ViewRangeOptions): () => void {
  const doc = container.ownerDocument;
  const section = doc.createElement("section");
  section.className = "view-ranges";
  section.setAttribute("aria-label", "View");

  const heading = doc.createElement("h2");
  heading.className = "panel-heading";
  heading.textContent = "View";

  const inputs = {} as Record<Key, HTMLInputElement>;
  const grid = doc.createElement("div");
  grid.className = "range-grid";
  for (const axis of ["x", "y"] as const) {
    const row = doc.createElement("div");
    row.className = "range-row";
    const name = doc.createElement("span");
    name.className = "range-axis";
    name.textContent = axis;
    row.append(name);
    for (const end of ["Min", "Max"] as const) {
      const key = `${axis}${end}` as Key;
      const input = doc.createElement("input");
      input.type = "text";
      input.inputMode = "decimal";
      input.className = "range-input";
      input.setAttribute("aria-label", LABELS[key]);
      input.setAttribute("autocomplete", "off");
      input.addEventListener("change", () => commit(key));
      input.addEventListener("keydown", (e) => {
        if (e.key === "Enter") input.blur();
        if (e.key === "Escape") {
          show(store.scene.view, true);
          input.blur();
        }
      });
      input.addEventListener("blur", () => show(store.scene.view, true));
      inputs[key] = input;
      if (end === "Max") {
        const dash = doc.createElement("span");
        dash.className = "range-dash";
        dash.textContent = "to";
        dash.setAttribute("aria-hidden", "true");
        row.append(dash);
      }
      row.append(input);
    }
    grid.append(row);
  }

  const message = doc.createElement("p");
  message.className = "range-error";
  message.hidden = true;
  message.setAttribute("aria-live", "polite");

  const buttons = doc.createElement("div");
  buttons.className = "range-buttons";
  const equal = doc.createElement("button");
  equal.type = "button";
  equal.textContent = "Equal scale";
  equal.title = "Make one unit equally long on both axes";
  equal.addEventListener("click", () => options.onEqualScale(store.scene.view));
  const reset = doc.createElement("button");
  reset.type = "button";
  reset.textContent = "Reset view";
  reset.addEventListener("click", () => options.onEqualScale(DEFAULT_VIEW));
  buttons.append(equal, reset);

  section.append(heading, grid, message, buttons);
  container.append(section);

  function setMessage(text: string | null, key?: Key): void {
    message.hidden = text === null;
    message.textContent = text ?? "";
    for (const k of Object.keys(inputs) as Key[]) inputs[k].setAttribute("aria-invalid", String(text !== null && k === key));
  }

  function commit(key: Key): void {
    const value = parseRangeValue(inputs[key].value);
    if (value === null) {
      setMessage(`"${inputs[key].value}" is not a number.`, key);
      return;
    }
    const next: View = { ...store.scene.view, [key]: value };
    const axis = key[0] as "x" | "y";
    if (!(next[`${axis}Min`] < next[`${axis}Max`])) {
      setMessage(`The ${axis} range must go from a smaller to a larger number.`, key);
      return;
    }
    if (!isUsableView(next)) {
      setMessage("This range is too small or too large.", key);
      return;
    }
    setMessage(null);
    store.update((s) => setView(s, next));
  }

  /** Writes the view into the fields; the focused field is left alone unless `all`. */
  function show(view: View, all = false): void {
    for (const key of Object.keys(inputs) as Key[]) {
      const input = inputs[key];
      if (!all && doc.activeElement === input) continue;
      const span = key[0] === "x" ? view.xMax - view.xMin : view.yMax - view.yMin;
      input.value = formatRangeValue(view[key], span);
    }
  }

  show(store.scene.view, true);
  const unsubscribe = store.subscribe((scene, previous) => {
    if (scene.view !== previous.view) {
      setMessage(null);
      show(scene.view);
    }
  });
  return () => {
    unsubscribe();
    section.remove();
  };
}
