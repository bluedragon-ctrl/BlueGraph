/**
 * Undo and redo: the two buttons in the panel's top row, the keyboard
 * shortcuts (Ctrl+Z, Ctrl+Shift+Z, Ctrl+Y; ⌘ on a Mac), and the pointer, which
 * tells the store when a drag starts and ends, so one drag is one step.
 */
import { el } from "./item-list.js";
import type { SceneStore } from "./store.js";

const ICONS = {
  undo: "M9 14 4 9l5-5M4 9h10a6 6 0 0 1 0 12h-3",
  redo: "m15 14 5-5-5-5M20 9H10a6 6 0 0 0 0 12h3",
};

/** Text fields; Ctrl+Z in one with text that is not in the scene yet is left to the browser. */
const isTextField = (e: unknown): e is HTMLInputElement => e instanceof HTMLInputElement && e.type === "text";

export function mountHistoryControls(container: HTMLElement, store: SceneStore): () => void {
  const doc = container.ownerDocument;
  const root = el(doc, "div", "history");
  root.setAttribute("role", "group");
  root.setAttribute("aria-label", "History");

  const button = (kind: "undo" | "redo", label: string, shortcut: string) => {
    const b = el(doc, "button", `history-button history-${kind}`);
    b.type = "button";
    b.title = `${label} (${shortcut})`;
    b.setAttribute("aria-label", label);
    b.innerHTML = `<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${ICONS[kind]}"/></svg>`;
    b.addEventListener("click", () => travel(kind));
    root.append(b);
    return b;
  };
  const undo = button("undo", "Undo", "Ctrl+Z");
  const redo = button("redo", "Redo", "Ctrl+Shift+Z");
  container.append(root);

  /** The text field whose text is not in the scene yet (range fields are applied when they are left). */
  let uncommitted: EventTarget | null = null;

  function travel(kind: "undo" | "redo"): void {
    // Fields do not follow the scene while they have the focus, so it is taken away for a moment.
    const active = doc.activeElement;
    const field = isTextField(active) ? active : null;
    field?.blur();
    store[kind]();
    if (field?.isConnected) field.focus();
  }

  const onKeyDown = (e: KeyboardEvent) => {
    if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
    const key = e.key.toLowerCase();
    const kind = key === "z" ? (e.shiftKey ? "redo" : "undo") : key === "y" && !e.shiftKey ? "redo" : null;
    if (!kind || (uncommitted !== null && uncommitted === doc.activeElement)) return;
    e.preventDefault();
    travel(kind);
  };

  let before = store.scene;
  const onInputStart = () => (before = store.scene);
  const onInputEnd = (e: Event) => {
    if (isTextField(e.target)) uncommitted = store.scene === before ? e.target : null;
  };
  const onCommit = () => (uncommitted = null);

  const onPointerDown = (e: PointerEvent) => {
    // The keypad types: its keys belong to the same step as the letters around them.
    if (e.isPrimary && !(e.target as Element | null)?.closest?.(".keypad")) store.hold(true);
  };
  const onPointerEnd = (e: PointerEvent) => {
    if (e.isPrimary) store.hold(false);
  };

  const win = doc.defaultView!;
  doc.addEventListener("keydown", onKeyDown);
  // Before and after the field's own handler, which may edit the scene.
  win.addEventListener("input", onInputStart, true);
  win.addEventListener("input", onInputEnd);
  win.addEventListener("change", onCommit, true);
  win.addEventListener("focusout", onCommit);
  win.addEventListener("pointerdown", onPointerDown, true);
  win.addEventListener("pointerup", onPointerEnd);
  win.addEventListener("pointercancel", onPointerEnd);

  const show = () => {
    undo.disabled = !store.canUndo;
    redo.disabled = !store.canRedo;
  };
  show();
  const unsubscribe = store.subscribe(show);

  return () => {
    unsubscribe();
    doc.removeEventListener("keydown", onKeyDown);
    win.removeEventListener("input", onInputStart, true);
    win.removeEventListener("input", onInputEnd);
    win.removeEventListener("change", onCommit, true);
    win.removeEventListener("focusout", onCommit);
    win.removeEventListener("pointerdown", onPointerDown, true);
    win.removeEventListener("pointerup", onPointerEnd);
    win.removeEventListener("pointercancel", onPointerEnd);
    root.remove();
  };
}
