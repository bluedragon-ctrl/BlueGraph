/**
 * What the graph shows while the student types: an item whose expression has
 * an error (a missing parenthesis halfway through typing) keeps its last
 * error-free version on the graph, faded, instead of disappearing. Shadings
 * and tangents that follow that function by id keep following the faded one.
 *
 * Only the graph uses this; the scene in the store (and what Claude sees) is
 * always what was typed. An item with an empty field is not faded: there is
 * no error to look at yet, so it simply shows nothing.
 */
import { itemErrors, sceneParams, type Item, type Scene } from "@bluegraph/core";

/** How far a faded item's colour goes towards white (0 = not at all, 1 = white). */
const FADE = 0.6;

/**
 * Returns a function that turns each scene into the scene to draw. It
 * remembers the last error-free version of every item, so call it with every
 * scene the store goes through.
 */
export function createShownScene(): (scene: Scene) => Scene {
  const lastValid = new Map<string, Item>();
  let lastItems: Scene["items"] | null = null;
  let shownItems: Scene["items"] = [];

  return (scene) => {
    // Panning and zooming change only the view: nothing to check again.
    if (scene.items !== lastItems) {
      lastItems = scene.items;
      shownItems = showItems(scene, lastValid);
    }
    return shownItems === scene.items ? scene : { ...scene, items: shownItems };
  };
}

function showItems(scene: Scene, lastValid: Map<string, Item>): Scene["items"] {
  const params = sceneParams(scene);
  const items = [...scene.items];
  let replaced = false;
  for (let i = 0; i < items.length; i++) {
    const item = items[i]!;
    if (item.kind === "parameter") continue;
    // Checked against the items shown so far, so a shading of a faded function is fine.
    const errors = itemErrors(item, params, items);
    if (errors.length === 0) {
      lastValid.set(item.id, item);
      continue;
    }
    const before = lastValid.get(item.id);
    if (!before || before.kind !== item.kind || errors.every((e) => e.source.trim() === "")) continue;
    items[i] = { ...before, visible: item.visible, color: fadeColor(item.color) } as Item;
    replaced = true;
  }
  const ids = new Set(items.map((i) => i.id));
  for (const id of lastValid.keys()) if (!ids.has(id)) lastValid.delete(id);
  return replaced ? items : scene.items;
}

/** `#rrggbb` mixed with white; other colour forms are left as they are. */
export function fadeColor(color: string): string {
  const m = /^#([0-9a-f]{6})$/i.exec(color);
  if (!m) return color;
  const n = parseInt(m[1]!, 16);
  const mix = (c: number) => Math.round(c + (255 - c) * FADE);
  const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map(mix);
  return `#${((r! << 16) | (g! << 8) | b!).toString(16).padStart(6, "0")}`;
}
