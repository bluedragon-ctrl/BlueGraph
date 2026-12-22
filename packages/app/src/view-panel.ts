/**
 * The "View" panel, folded away like "Analyze graphs": the ranges of the graph
 * and equal scales (view-ranges.ts in 2D, box-ranges.ts in 3D). The look is in
 * the toolbar on the graph (graph-toolbar.ts), paper and grid in the settings
 * menu (settings-menu.ts).
 */
import { el } from "./item-list.js";

export interface ViewPanel {
  /** Where the 2D view ranges go. */
  readonly flat: HTMLElement;
  /** Where the 3D box ranges go. */
  readonly space: HTMLElement;
  destroy(): void;
}

export function mountViewPanel(container: HTMLElement): ViewPanel {
  const doc = container.ownerDocument;
  const details = el(doc, "details", "view-panel");
  const summary = doc.createElement("summary");
  summary.textContent = "View";
  const body = el(doc, "div", "view-body");
  const flat = doc.createElement("div");
  const space = doc.createElement("div");
  body.append(flat, space);
  details.append(summary, body);
  container.append(details);
  return { flat, space, destroy: () => details.remove() };
}
