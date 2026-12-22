/**
 * What an empty graph says: "Type a function, or pick an example". Both parts
 * are buttons that take the student there. It goes as soon as there is
 * something to draw, or a field to type in; sliders alone draw nothing.
 */
import type { Dimension } from "@bluegraph/core";
import { el } from "./item-list.js";
import type { SceneStore } from "./store.js";

export interface StartHintOptions {
  /** Adds a function (3D: a surface) and gives its field the focus. */
  onType(dimension: Dimension): void;
  onExamples(): void;
}

/** Shows the hint in `container` (the graph area). Returns a function that removes it. */
export function mountStartHint(container: HTMLElement, store: SceneStore, options: StartHintOptions): () => void {
  const doc = container.ownerDocument;
  const root = el(doc, "p", "start-hint");
  const button = (text: string, onClick: () => void) => {
    const b = el(doc, "button", "start-hint-button");
    b.type = "button";
    b.textContent = text;
    b.addEventListener("click", onClick);
    return b;
  };
  const type = button("", () => options.onType(store.scene.dimension));
  root.append(type, ", or ", button("pick an example", () => options.onExamples()));
  container.append(root);

  const show = () => {
    root.hidden = store.scene.items.some((i) => i.kind !== "parameter");
    type.textContent = store.scene.dimension === "3d" ? "Type a surface" : "Type a function";
  };
  show();
  const unsubscribe = store.subscribe(show);
  return () => {
    unsubscribe();
    root.remove();
  };
}
