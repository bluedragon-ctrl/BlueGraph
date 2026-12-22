/**
 * The small toolbar on the graph: "Reset view", "Watch it being drawn" (pencil
 * look only), the Pencil / Clean switch and "Save PNG".
 *
 * All of it is about this browser's picture, not about the items: the look is a
 * viewing choice, and resetting moves the view (2D) or the camera (3D). Where
 * the graph is narrow (phones) the buttons show only their icons (styles.css);
 * their names stay as tooltips and for screen readers.
 */
import type { Look } from "./graph.js";
import { el } from "./item-list.js";

export interface GraphToolbarOptions {
  look: Look;
  onLookChange(look: Look): void;
  /** Shows the starting view (2D) or looks from the starting angle (3D) again. */
  onReset(): void;
  /** Draws the pencil picture again, stroke by stroke. */
  onReplay(): void;
  /** Saves the picture; the button is disabled until the promise settles. */
  onExport(): Promise<void>;
}

const LOOKS: { value: Look; label: string }[] = [
  { value: "pencil", label: "Pencil" },
  { value: "clean", label: "Clean" },
];

const ICONS = {
  reset: "M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5M12 9v6M9 12h6",
  replay: "M7 5v14l11-7z",
  save: "M12 4v11M7 11l5 5 5-5M5 20h14",
};

/** Builds the toolbar into `container` (the graph area). Returns a function that removes it. */
export function mountGraphToolbar(container: HTMLElement, options: GraphToolbarOptions): () => void {
  const doc = container.ownerDocument;
  const root = el(doc, "div", "graph-toolbar");
  root.setAttribute("role", "group");
  root.setAttribute("aria-label", "Picture");

  const button = (kind: keyof typeof ICONS, label: string, onClick: () => void) => {
    const b = el(doc, "button", `graph-tool graph-${kind}`);
    b.type = "button";
    b.title = label;
    b.setAttribute("aria-label", label);
    b.innerHTML = `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${ICONS[kind]}"/></svg>`;
    const text = el(doc, "span", "graph-tool-text");
    text.textContent = label;
    b.append(text);
    b.addEventListener("click", onClick);
    return b;
  };

  const reset = button("reset", "Reset view", () => options.onReset());
  const replay = button("replay", "Watch it being drawn", () => options.onReplay());
  const save = button("save", "Save PNG", () => {
    save.disabled = true;
    void options.onExport().finally(() => (save.disabled = false));
  });

  // Pencil / Clean as a two-way switch.
  const looks = el(doc, "div", "look-switch");
  looks.setAttribute("role", "radiogroup");
  looks.setAttribute("aria-label", "Drawing");
  let current = options.look;
  const lookButtons = LOOKS.map(({ value, label }) => {
    const b = el(doc, "button", "");
    b.type = "button";
    b.textContent = label;
    b.setAttribute("role", "radio");
    b.dataset.look = value;
    b.addEventListener("click", () => {
      if (value === current) return;
      current = value;
      showLook();
      options.onLookChange(value);
    });
    looks.append(b);
    return b;
  });
  function showLook(): void {
    for (const b of lookButtons) b.setAttribute("aria-checked", String(b.dataset.look === current));
    replay.hidden = current !== "pencil";
  }
  showLook();

  // The button that comes and goes is last, so the others stay under the pointer.
  root.append(reset, looks, save, replay);
  container.append(root);
  return () => root.remove();
}
