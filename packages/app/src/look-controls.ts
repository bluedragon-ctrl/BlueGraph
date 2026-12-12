/**
 * The "Look" section: the grid switch, "Watch it being drawn" (pencil look
 * only) and "Save PNG". The other drawing settings are in the settings menu
 * (settings-menu.ts).
 *
 * The grid is part of the scene; it works in 2D and 3D alike.
 */
import type { Look } from "./graph.js";
import { setGrid } from "./scene-edit.js";
import type { SceneStore } from "./store.js";

export interface LookControlsOptions {
  look: Look;
  /** Saves the picture; the button is disabled until the promise settles. */
  onExport(): Promise<void>;
  /** Draws the pencil picture again, stroke by stroke. */
  onReplay?(): void;
}

export interface LookControls {
  setLook(look: Look): void;
  destroy(): void;
}

export function mountLookControls(container: HTMLElement, store: SceneStore, options: LookControlsOptions): LookControls {
  const doc = container.ownerDocument;
  const section = doc.createElement("section");
  section.className = "look";
  section.setAttribute("aria-label", "Look");

  const gridLabel = doc.createElement("label");
  gridLabel.className = "look-row";
  const grid = doc.createElement("input");
  grid.type = "checkbox";
  grid.className = "look-grid";
  grid.addEventListener("change", () => store.update((s) => setGrid(s, grid.checked)));
  gridLabel.append(grid, "Grid");
  section.append(gridLabel);

  let replay: HTMLButtonElement | null = null;
  if (options.onReplay) {
    replay = doc.createElement("button");
    replay.type = "button";
    replay.className = "look-replay";
    replay.textContent = "Watch it being drawn";
    replay.addEventListener("click", () => options.onReplay!());
    section.append(replay);
  }
  const setLook = (look: Look) => {
    if (replay) replay.hidden = look !== "pencil";
  };

  const save = doc.createElement("button");
  save.type = "button";
  save.className = "look-save";
  save.textContent = "Save PNG";
  save.addEventListener("click", () => {
    save.disabled = true;
    save.textContent = "Saving…";
    options.onExport().finally(() => {
      save.disabled = false;
      save.textContent = "Save PNG";
    });
  });

  section.append(save);
  container.append(section);

  setLook(options.look);
  grid.checked = store.scene.grid;
  const unsubscribe = store.subscribe((scene, previous) => {
    if (scene.grid !== previous.grid) grid.checked = scene.grid;
  });
  return {
    setLook,
    destroy() {
      unsubscribe();
      section.remove();
    },
  };
}
