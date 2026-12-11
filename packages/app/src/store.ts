/**
 * Holds the current scene, the single source of truth of the app. The UI
 * replaces it through `set` or `update`; everything that shows the scene
 * (function list, range fields, canvas) subscribes and redraws from it.
 */
import type { Scene } from "@bluegraph/core";

export type SceneListener = (scene: Scene, previous: Scene) => void;

export class SceneStore {
  #scene: Scene;
  readonly #listeners = new Set<SceneListener>();

  constructor(scene: Scene) {
    this.#scene = scene;
  }

  get scene(): Scene {
    return this.#scene;
  }

  /** Replaces the scene and notifies the listeners (unless it is the same object). */
  set(scene: Scene): void {
    if (scene === this.#scene) return;
    const previous = this.#scene;
    this.#scene = scene;
    for (const listener of this.#listeners) listener(scene, previous);
  }

  /** Applies a pure edit to the current scene. */
  update(edit: (scene: Scene) => Scene): void {
    this.set(edit(this.#scene));
  }

  /** Calls `listener` after every change; returns a function that unsubscribes. */
  subscribe(listener: SceneListener): () => void {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }
}
