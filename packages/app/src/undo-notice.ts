/**
 * The message over the graph after something was removed or replaced ("Function
 * 2 removed."), with an "Undo" button that brings it back. It shows for a
 * while, or until the student edits something else; moving or turning the graph
 * keeps it, and its button then takes that back too.
 */
import type { Scene } from "@bluegraph/core";
import { el } from "./item-list.js";
import type { SceneStore, Step } from "./store.js";

/** How long the message shows (ms). */
export const NOTICE_MS = 10_000;

export function mountUndoNotice(container: HTMLElement, store: SceneStore): () => void {
  const doc = container.ownerDocument;
  const root = el(doc, "div", "undo-notice");
  root.hidden = true;
  const text = el(doc, "span", "undo-notice-text");
  text.setAttribute("role", "status");
  const undo = el(doc, "button", "undo-notice-button");
  undo.type = "button";
  undo.textContent = "Undo";
  root.append(text, undo);
  container.append(root);

  let step: Step | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;

  function hide(): void {
    clearTimeout(timer);
    step = null;
    root.hidden = true;
    text.textContent = "";
  }
  function wait(): void {
    clearTimeout(timer);
    if (step) timer = setTimeout(hide, NOTICE_MS);
  }
  undo.addEventListener("click", () => {
    if (step) store.undoTo(step);
    hide();
  });
  // Not taken away from under the pointer or the keyboard.
  for (const type of ["pointerenter", "focusin"]) root.addEventListener(type, () => clearTimeout(timer));
  for (const type of ["pointerleave", "focusout"]) root.addEventListener(type, wait);

  const unsubscribe = store.subscribe((scene, previous, change) => {
    if (change.notice && change.step) {
      step = change.step;
      root.hidden = false;
      text.textContent = change.notice;
      wait();
    } else if (step && !change.join && !(change.origin === "edit" && onlyMoved(previous, scene))) hide();
  });
  return () => {
    clearTimeout(timer);
    unsubscribe();
    root.remove();
  };
}

/** Whether only the view or the camera changed. */
function onlyMoved(previous: Scene, scene: Scene): boolean {
  return (Object.keys(scene) as (keyof Scene)[]).every((k) => k === "view" || k === "camera" || scene[k] === previous[k]);
}
