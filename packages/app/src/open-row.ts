/**
 * Which row of the panel is open and shows its fields; all others are folded.
 * One for all lists, sliders included. It is a viewing choice: never part of
 * the scene, so it is no undo step and is not sent to the MCP server.
 *
 * What the student adds with "+ Add" opens by itself (the lists do that).
 * Items that appear in another way (undo, redo, an example, Claude's edits,
 * the "+ Add slider" button of an error line) stay folded, and the open row
 * stays open as long as its item is there. Another graph (an example, 2D / 3D)
 * starts folded.
 */
import type { SceneStore } from "./store.js";

export class OpenRow {
  #id: string | null = null;
  readonly #listeners = new Set<() => void>();

  constructor(private readonly store: SceneStore) {
    // Made before the lists that use it subscribe, so they already draw the new state.
    store.subscribe((scene, previous) => {
      if (this.#id === null) return;
      const kind = (s: typeof scene) => s.items.find((i) => i.id === this.#id)?.kind;
      if (scene.dimension !== previous.dimension || kind(scene) === undefined || kind(scene) !== kind(previous)) this.open(null);
    });
  }

  /** The id of the item whose row is open, or null. */
  get id(): string | null {
    return this.#id;
  }

  /** Opens the row of item `id` and folds the one that was open; null folds all. */
  open(id: string | null): void {
    if (id !== null && !this.store.scene.items.some((i) => i.id === id)) id = null;
    if (id === this.#id) return;
    this.#id = id;
    for (const listener of this.#listeners) listener();
  }

  /** The student opens (or folds) row `li`: as `open`, and the row stays where it is on the screen. */
  openAt(li: HTMLElement, id: string | null): void {
    if (id === this.#id) return;
    const panel = li.closest<HTMLElement>(".panel");
    const before = li.getBoundingClientRect().top;
    this.open(id);
    if (panel) panel.scrollTop += li.getBoundingClientRect().top - before;
    if (id !== null) li.scrollIntoView?.({ block: "nearest" });
  }

  subscribe(listener: () => void): () => void {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }
}

const rows = new WeakMap<SceneStore, OpenRow>();

/** The open row of the lists that show `store`. */
export function openRowOf(store: SceneStore): OpenRow {
  let row = rows.get(store);
  if (!row) {
    row = new OpenRow(store);
    rows.set(store, row);
  }
  return row;
}
