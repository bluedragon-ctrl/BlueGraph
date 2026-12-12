/**
 * The "View" panel, folded away like "Analyze graphs": the ranges of the graph
 * (view-ranges.ts in 2D, box-ranges.ts in 3D), pencil or clean drawing and the
 * grid switch.
 *
 * The grid is part of the scene; the look is a viewing choice of this browser.
 */
import type { Look } from "./graph.js";
import { el } from "./item-list.js";
import { setGrid } from "./scene-edit.js";
import type { SceneStore } from "./store.js";

export interface ViewPanelOptions {
  look: Look;
  onLookChange(look: Look): void;
}

export interface ViewPanel {
  /** Where the 2D view ranges go. */
  readonly flat: HTMLElement;
  /** Where the 3D box ranges go. */
  readonly space: HTMLElement;
  destroy(): void;
}

const LOOKS: { value: Look; label: string }[] = [
  { value: "pencil", label: "Pencil" },
  { value: "clean", label: "Clean" },
];

export function mountViewPanel(container: HTMLElement, store: SceneStore, options: ViewPanelOptions): ViewPanel {
  const doc = container.ownerDocument;
  const details = el(doc, "details", "view-panel");
  const summary = doc.createElement("summary");
  summary.textContent = "View";
  const body = el(doc, "div", "view-body");
  const flat = doc.createElement("div");
  const space = doc.createElement("div");

  // Pencil / Clean as a two-way switch.
  const looks = el(doc, "div", "look-switch");
  looks.setAttribute("role", "radiogroup");
  looks.setAttribute("aria-label", "Drawing");
  let current = options.look;
  const lookButtons = LOOKS.map(({ value, label }) => {
    const button = doc.createElement("button");
    button.type = "button";
    button.textContent = label;
    button.setAttribute("role", "radio");
    button.dataset.look = value;
    button.addEventListener("click", () => {
      if (value === current) return;
      current = value;
      showLook();
      options.onLookChange(value);
    });
    looks.append(button);
    return button;
  });
  function showLook(): void {
    for (const b of lookButtons) b.setAttribute("aria-checked", String(b.dataset.look === current));
  }

  const gridLabel = el(doc, "label", "look-row");
  const grid = el(doc, "input", "look-grid");
  grid.type = "checkbox";
  grid.addEventListener("change", () => store.update((s) => setGrid(s, grid.checked)));
  gridLabel.append(grid, "Grid");

  body.append(flat, space, looks, gridLabel);
  details.append(summary, body);
  container.append(details);

  showLook();
  grid.checked = store.scene.grid;
  const unsubscribe = store.subscribe((scene, previous) => {
    if (scene.grid !== previous.grid) grid.checked = scene.grid;
  });
  return {
    flat,
    space,
    destroy() {
      unsubscribe();
      details.remove();
    },
  };
}
