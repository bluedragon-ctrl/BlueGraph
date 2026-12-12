/**
 * The box fields of a 3D graph (x, y and z from … to …), "Equal scales" and
 * "Reset camera".
 * Like the 2D view fields: a field is applied when it is committed (Enter or
 * leaving it), and a value that cannot be used is explained below the
 * fields while the field goes back to the current box.
 */
import { DEFAULT_CAMERA, type Box } from "@bluegraph/core";
import { equalBox, isUsableBox, setBox, setCamera } from "./scene-edit.js";
import type { SceneStore } from "./store.js";
import { formatRangeValue, parseRangeValue } from "./view-ranges.js";

type Key = keyof Box;
const AXES = ["x", "y", "z"] as const;

export function mountBoxRanges(container: HTMLElement, store: SceneStore): () => void {
  const doc = container.ownerDocument;
  const section = doc.createElement("section");
  section.className = "view-ranges box-ranges";
  section.setAttribute("aria-label", "Box");

  const inputs = {} as Record<Key, HTMLInputElement>;
  const grid = doc.createElement("div");
  grid.className = "range-grid";
  for (const axis of AXES) {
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
      input.setAttribute("aria-label", `${axis} ${end === "Min" ? "from" : "to"}`);
      input.setAttribute("autocomplete", "off");
      input.addEventListener("change", () => commit(key));
      input.addEventListener("keydown", (e) => {
        if (e.key === "Enter") input.blur();
        if (e.key === "Escape") {
          show(store.scene.box, true);
          input.blur();
        }
      });
      input.addEventListener("blur", () => show(store.scene.box, true));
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

  const heading = doc.createElement("h2");
  heading.className = "panel-heading";
  heading.textContent = "View";

  const message = doc.createElement("p");
  message.className = "range-error";
  message.hidden = true;
  message.setAttribute("aria-live", "polite");

  const buttons = doc.createElement("div");
  buttons.className = "range-buttons";
  const reset = doc.createElement("button");
  reset.type = "button";
  reset.textContent = "Reset camera";
  reset.title = "Look at the box from the starting angle again";
  reset.addEventListener("click", () => store.update((s) => setCamera(s, { ...DEFAULT_CAMERA })));
  const equal = doc.createElement("button");
  equal.type = "button";
  equal.textContent = "Equal scales";
  equal.title = "Make the three axes equally long, so shapes are not stretched";
  equal.addEventListener("click", () => {
    setMessage(null);
    store.update((s) => setBox(s, equalBox(s.box)));
  });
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
    const next: Box = { ...store.scene.box, [key]: value };
    const axis = key[0] as (typeof AXES)[number];
    if (!(next[`${axis}Min`] < next[`${axis}Max`])) {
      setMessage(`The ${axis} range must go from a smaller to a larger number.`, key);
      return;
    }
    if (!isUsableBox(next)) {
      setMessage("This range is too small or too large.", key);
      return;
    }
    setMessage(null);
    store.update((s) => setBox(s, next));
  }

  /** Writes the box into the fields; the focused field is left alone unless `all`. */
  function show(box: Box, all = false): void {
    for (const key of Object.keys(inputs) as Key[]) {
      const input = inputs[key];
      if (!all && doc.activeElement === input) continue;
      const axis = key[0] as (typeof AXES)[number];
      input.value = formatRangeValue(box[key], box[`${axis}Max`] - box[`${axis}Min`]);
    }
  }

  show(store.scene.box, true);
  const unsubscribe = store.subscribe((scene, previous) => {
    if (scene.box !== previous.box) {
      setMessage(null);
      show(scene.box);
    }
  });
  return () => {
    unsubscribe();
    section.remove();
  };
}
