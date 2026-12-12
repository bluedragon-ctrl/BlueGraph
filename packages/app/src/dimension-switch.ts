/**
 * The 2D / 3D switch. A scene is either 2D or 3D, so switching replaces the
 * scene: the switch remembers the last scene of each dimension, so going
 * back to 2D brings the 2D graph back. A dimension not seen yet starts from
 * `fresh` (the app's example).
 *
 * When the scene's dimension changes elsewhere (Claude through the live view),
 * the switch follows it, and still remembers the graph that was left.
 */
import type { Dimension, Scene } from "@bluegraph/core";
import type { SceneStore } from "./store.js";

export interface DimensionSwitchOptions {
  /** The scene to start a dimension with the first time. */
  fresh(dimension: Dimension): Scene;
}

/** Remembers the last scene of each dimension. */
export class DimensionMemory {
  readonly #scenes = new Map<Dimension, Scene>();

  constructor(private readonly fresh: (dimension: Dimension) => Scene) {}

  /** Keeps `scene` as the last one of its dimension. */
  remember(scene: Scene): void {
    this.#scenes.set(scene.dimension, scene);
  }

  /** The scene to show after switching from `current` to `target` (the same scene if it already is `target`). */
  switchTo(current: Scene, target: Dimension): Scene {
    if (current.dimension === target) return current;
    this.remember(current);
    const next = this.#scenes.get(target) ?? this.fresh(target);
    // Pencil randomness stays the same across the switch.
    return next.seed === current.seed ? next : { ...next, seed: current.seed };
  }
}

const OPTIONS: { value: Dimension; label: string; title: string }[] = [
  { value: "2d", label: "2D", title: "Graphs in the plane" },
  { value: "3d", label: "3D", title: "Surfaces in space" },
];

export function mountDimensionSwitch(container: HTMLElement, store: SceneStore, options: DimensionSwitchOptions): () => void {
  const doc = container.ownerDocument;
  const memory = new DimensionMemory(options.fresh);
  const group = doc.createElement("div");
  group.className = "look-switch dimension-switch";
  group.setAttribute("role", "radiogroup");
  group.setAttribute("aria-label", "Dimension");
  const buttons = OPTIONS.map(({ value, label, title }) => {
    const button = doc.createElement("button");
    button.type = "button";
    button.textContent = label;
    button.title = title;
    button.setAttribute("role", "radio");
    button.dataset.dimension = value;
    button.addEventListener("click", () => store.set(memory.switchTo(store.scene, value)));
    group.append(button);
    return button;
  });
  container.append(group);

  function show(dimension: Dimension): void {
    for (const b of buttons) b.setAttribute("aria-checked", String(b.dataset.dimension === dimension));
  }
  show(store.scene.dimension);
  const unsubscribe = store.subscribe((scene, previous) => {
    if (scene.dimension === previous.dimension) return;
    // Also when a teaching graph or the live view changed the dimension.
    memory.remember(previous);
    show(scene.dimension);
  });
  return () => {
    unsubscribe();
    group.remove();
  };
}
