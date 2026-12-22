/**
 * The "+ Add slider k" buttons of error lines (error-line.ts): one click
 * handler for the whole panel adds the parameter the expression is missing,
 * writes the multiplication the student meant ("ksin(x)" → "k*sin(x)"), and
 * gives the keyboard focus back to the field the error was about (in a folded
 * row, which it opens).
 */
import { addItem, newParameter, sceneParams } from "@bluegraph/core";
import { openRowOf } from "./open-row.js";
import type { SceneStore } from "./store.js";

/** Handles the buttons inside `container`. Returns a function that detaches it. */
export function mountMissingParameters(container: HTMLElement, store: SceneStore): () => void {
  const onClick = (event: Event) => {
    const button = (event.target as Element | null)?.closest<HTMLButtonElement>("button.fn-error-add");
    const name = button?.dataset.parameter;
    if (!button || !name) return;
    // The field the error line describes; found before the store change hides the line.
    const line = button.closest<HTMLElement>(".fn-error");
    const { fix, token } = button.dataset;
    const start = Number(button.dataset.start ?? 0);
    // A row may have several fields for one error line: take the text field the error is about.
    const fields = line?.id
      ? [...container.querySelectorAll<HTMLElement>("[aria-describedby]")].filter((e) => e.getAttribute("aria-describedby")!.split(/\s+/).includes(line.id))
      : [];
    const texts = fields.filter((e): e is HTMLInputElement => e instanceof HTMLInputElement && e.type === "text");
    const field =
      (token !== undefined ? texts.find((e) => e.value.slice(start, start + token.length) === token) : undefined) ??
      texts.find((e) => e.value.includes(name)) ??
      fields[0];
    const id = field?.closest<HTMLElement>("li[data-id]")?.dataset.id;
    if (id !== undefined) openRowOf(store).open(id);
    // The slider and the corrected text are one step for undo.
    store.step(() => {
      if (!(name in sceneParams(store.scene))) store.update((s) => addItem(s, newParameter(s, { name })));
      if (fix !== undefined && token !== undefined && field instanceof HTMLInputElement && field.value.slice(start, start + token.length) === token) {
        field.value = field.value.slice(0, start) + fix + field.value.slice(start + token.length);
        field.dispatchEvent(new Event("input", { bubbles: true }));
        field.focus();
        field.setSelectionRange(start + fix.length, start + fix.length);
        return;
      }
      field?.focus();
    });
  };
  container.addEventListener("click", onClick);
  return () => container.removeEventListener("click", onClick);
}
