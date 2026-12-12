/**
 * A small keypad for expression fields: brackets and symbols that are hard to
 * find on some keyboards (`|`, `^`, `<`), the constants pi and e, and the
 * common functions. It shows while an expression field has the focus and types
 * into that field; its buttons never take the focus themselves.
 */
import { el } from "./item-list.js";

export interface KeypadKey {
  /** What the button shows. */
  label: string;
  /** What it types. For a function, its name: the key types `name()` around the selection. */
  text: string;
  /** Accessible name and tooltip. */
  title: string;
  /** A function: put the selection (or the caret) inside `name( … )`. */
  fn?: boolean;
}

const sym = (label: string, title: string, text = label): KeypadKey => ({ label, text, title });
const fn = (name: string, title: string, label = name): KeypadKey => ({ label, text: name, title, fn: true });

/** The keys, in rows. */
export const KEYPAD_ROWS: readonly (readonly KeypadKey[])[] = [
  [
    sym("(", "Opening parenthesis"),
    sym(")", "Closing parenthesis"),
    sym("|", "Absolute value bar, as in |x|"),
    sym("^", "Power, as in x^3"),
    sym("x²", "Squared", "^2"),
    sym("×", "Times", "*"),
    sym("÷", "Divided by", "/"),
    sym(",", "Comma, between arguments as in log(x, 2)"),
  ],
  [
    sym("=", "Equals"),
    sym("<", "Less than"),
    sym(">", "Greater than"),
    sym("≤", "Less than or equal to"),
    sym("≥", "Greater than or equal to"),
    sym("π", "Pi"),
    sym("e", "Euler's number e"),
    fn("sqrt", "Square root", "√"),
  ],
  [fn("sin", "Sine"), fn("cos", "Cosine"), fn("tan", "Tangent"), fn("cot", "Cotangent"), fn("ln", "Natural logarithm"), fn("log", "Logarithm, base 10 (log(x, b) for base b)")],
  [fn("arcsin", "Arcsine"), fn("arccos", "Arccosine"), fn("arctan", "Arctangent"), fn("cbrt", "Cube root", "∛"), fn("exp", "Exponential, e to the power"), fn("abs", "Absolute value")],
];

/** The fields the keypad types into. */
const FIELD = "input.fn-expr:not(.an-text)";

/**
 * Types `key` into `input` at its selection, as a student would, and fires an
 * `input` event. A function key wraps the selection: `x + 1` selected and √
 * gives `sqrt(x + 1)` with the caret after it; with nothing selected the caret
 * lands inside `sqrt()`.
 */
export function typeKey(input: HTMLInputElement, key: KeypadKey): void {
  const value = input.value;
  const start = input.selectionStart ?? value.length;
  const end = input.selectionEnd ?? start;
  const selected = value.slice(start, end);
  let text = key.text;
  let caret = start + text.length;
  if (key.fn) {
    text = `${key.text}(${selected})`;
    caret = selected ? start + text.length : start + key.text.length + 1;
  }
  input.value = value.slice(0, start) + text + value.slice(end);
  input.setSelectionRange(caret, caret);
  input.dispatchEvent(new Event("input", { bubbles: true }));
}

/**
 * Adds the keypad to the end of `container` (the panel). It follows the focus
 * among the expression fields inside `container`. Returns a function that removes it.
 */
export function mountKeypad(container: HTMLElement): () => void {
  const doc = container.ownerDocument;
  const pad = el(doc, "div", "keypad");
  pad.setAttribute("role", "toolbar");
  pad.setAttribute("aria-label", "Symbols and functions");
  pad.hidden = true;

  let field: HTMLInputElement | null = null;

  for (const row of KEYPAD_ROWS) {
    const line = el(doc, "div", "keypad-row");
    for (const key of row) {
      const button = el(doc, "button", key.fn ? "keypad-key is-fn" : "keypad-key");
      button.type = "button";
      button.textContent = key.label;
      button.title = key.title;
      button.setAttribute("aria-label", key.title);
      // Typing goes to the field: the buttons are left out of the tab order and never take the focus.
      button.tabIndex = -1;
      button.addEventListener("mousedown", (e) => e.preventDefault());
      button.addEventListener("click", () => {
        if (!field?.isConnected) return hide();
        if (doc.activeElement !== field) field.focus();
        typeKey(field, key);
      });
      line.append(button);
    }
    pad.append(line);
  }
  container.append(pad);

  function hide(): void {
    field = null;
    pad.hidden = true;
  }

  const onFocusIn = (e: FocusEvent) => {
    const target = e.target;
    if (target instanceof HTMLInputElement && target.matches(FIELD)) {
      field = target;
      pad.hidden = false;
    } else if (!pad.contains(target as Node)) {
      hide();
    }
  };
  const onFocusOut = (e: FocusEvent) => {
    const next = e.relatedTarget as Node | null;
    if (next && pad.contains(next)) return;
    if (next instanceof HTMLInputElement && next.matches(FIELD) && container.contains(next)) return;
    hide();
  };
  container.addEventListener("focusin", onFocusIn);
  container.addEventListener("focusout", onFocusOut);

  return () => {
    container.removeEventListener("focusin", onFocusIn);
    container.removeEventListener("focusout", onFocusOut);
    pad.remove();
  };
}
