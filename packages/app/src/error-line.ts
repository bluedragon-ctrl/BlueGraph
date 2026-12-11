/**
 * The inline error line under an expression field: the message, then the
 * text with the faulty part marked (or a caret where something is missing).
 */
import { itemErrors, type ExpressionError, type FieldError, type Item } from "@bluegraph/core";

/** The first error to show for an item, or null. An empty field is not an error yet. */
export function firstError(item: Item): FieldError | null {
  return itemErrors(item).find((e) => e.source.trim() !== "") ?? null;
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
}
