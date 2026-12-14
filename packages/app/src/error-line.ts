/**
 * The inline error line under an expression field: the message, then the
 * text with the faulty part marked (or a caret where something is missing),
 * and, when a one-letter name is not defined, a button that adds its slider.
 */
import { itemErrors, sceneParams, type ExpressionError, type FieldError, type Item, type Scene } from "@bluegraph/core";

/** The first error to show for an item of `scene` (it may use the scene's parameters), or null. An empty field is not an error yet. */
export function firstError(item: Item, scene: Pick<Scene, "items">): FieldError | null {
  return itemErrors(item, sceneParams(scene), scene.items).find((e) => e.source.trim() !== "") ?? null;
}

/** The parameter names of `scene`, as a key: expressions are read again when it changes (the values do not matter for errors). */
export function parameterKey(scene: Pick<Scene, "items">): string {
  return scene.items.flatMap((i) => (i.kind === "parameter" ? [i.name] : [])).join(",");
}

/** Fills `p` with `error` for `text`, or empties and hides it. */
export function fillErrorLine(p: HTMLElement, text: string, error: ExpressionError | null): void {
  p.replaceChildren();
  p.hidden = error === null;
  if (!error) return;
  const doc = p.ownerDocument;
  const message = doc.createElement("span");
  message.className = "fn-error-message";
  message.textContent = error.message;
  const start = Math.max(0, Math.min(error.start, text.length));
  const end = Math.max(start, Math.min(error.end, text.length));
  const code = doc.createElement("code");
  code.className = "fn-error-source";
  const mark = doc.createElement("mark");
  mark.className = end > start ? "fn-error-range" : "fn-error-caret";
  // A zero-width error (for example "incomplete" at the end) gets a caret mark.
  mark.textContent = end > start ? text.slice(start, end) : "​";
  code.append(text.slice(0, start), mark, text.slice(end));
  p.append(message, code);
  // A letter that is not a parameter yet: one click adds its slider (see missing-parameter.ts).
  if (error.missing !== undefined) {
    const add = doc.createElement("button");
    add.type = "button";
    add.className = "fn-error-add";
    add.dataset.parameter = error.missing;
    // Where the fix goes: the marked text and its place in the field.
    if (error.fix !== undefined) {
      add.dataset.fix = error.fix;
      add.dataset.start = String(start);
      add.dataset.token = text.slice(start, end);
    }
    add.textContent = `+ Add slider ${error.missing}`;
    p.append(add);
  }
}
