/**
 * The buttons below the panel's lists: "Watch it being drawn" (pencil look
 * only) and "Save PNG". The look and the grid are in the "View" panel
 * (view-panel.ts), the other drawing settings in the settings menu
 * (settings-menu.ts).
 */
import type { Look } from "./graph.js";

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

export function mountLookControls(container: HTMLElement, options: LookControlsOptions): LookControls {
  const doc = container.ownerDocument;
  const section = doc.createElement("section");
  section.className = "look";
  section.setAttribute("aria-label", "Look");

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
  return {
    setLook,
    destroy() {
      section.remove();
    },
  };
}
