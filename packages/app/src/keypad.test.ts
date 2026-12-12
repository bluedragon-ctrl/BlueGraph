// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { KEYPAD_ROWS, mountKeypad, typeKey, type KeypadKey } from "./keypad.js";

const key = (label: string): KeypadKey => KEYPAD_ROWS.flat().find((k) => k.label === label)!;

let container: HTMLElement;
let unmount: () => void;
let typed: string[];

function field(className = "fn-expr"): HTMLInputElement {
  const input = document.createElement("input");
  input.className = className;
  input.addEventListener("input", () => typed.push(input.value));
  container.append(input);
  return input;
}

const pad = () => container.querySelector<HTMLElement>(".keypad")!;
const button = (label: string) => [...pad().querySelectorAll<HTMLButtonElement>(".keypad-key")].find((b) => b.textContent === label)!;

beforeEach(() => {
  typed = [];
  container = document.createElement("div");
  document.body.append(container);
  unmount = mountKeypad(container);
});

afterEach(() => {
  unmount();
  container.remove();
});

describe("typeKey", () => {
  it("types a symbol at the caret and fires input", () => {
    const input = field();
    input.value = "2x + 1";
    input.setSelectionRange(2, 2);
    typeKey(input, key("x²"));
    expect(input.value).toBe("2x^2 + 1");
    expect(input.selectionStart).toBe(4);
    expect(typed).toEqual(["2x^2 + 1"]);
  });

  it("replaces the selection with a symbol", () => {
    const input = field();
    input.value = "x * 2";
    input.setSelectionRange(2, 3);
    typeKey(input, key("÷"));
    expect(input.value).toBe("x / 2");
  });

  it("types a constant by its name", () => {
    const input = field();
    input.value = "2";
    input.setSelectionRange(1, 1);
    typeKey(input, key("π"));
    expect(input.value).toBe("2π");
  });

  it("puts the caret inside an empty function", () => {
    const input = field();
    input.value = "1 + ";
    input.setSelectionRange(4, 4);
    typeKey(input, key("√"));
    expect(input.value).toBe("1 + sqrt()");
    expect(input.selectionStart).toBe(9);
  });

  it("wraps the selection in a function", () => {
    const input = field();
    input.value = "x + 1";
    input.setSelectionRange(0, 5);
    typeKey(input, key("sin"));
    expect(input.value).toBe("sin(x + 1)");
    expect(input.selectionStart).toBe(10);
  });
});

describe("mountKeypad", () => {
  it("shows while an expression field has the focus", () => {
    const input = field();
    const text = field("fn-expr an-text");
    expect(pad().hidden).toBe(true);
    input.focus();
    expect(pad().hidden).toBe(false);
    text.focus();
    expect(pad().hidden).toBe(true);
    input.focus();
    input.blur();
    expect(pad().hidden).toBe(true);
  });

  it("types into the focused field without taking the focus", () => {
    const first = field();
    const second = field();
    second.focus();
    const bar = button("|");
    expect(bar.tabIndex).toBe(-1);
    const down = new MouseEvent("mousedown", { bubbles: true, cancelable: true });
    bar.dispatchEvent(down);
    expect(down.defaultPrevented).toBe(true);
    bar.click();
    expect(second.value).toBe("|");
    expect(first.value).toBe("");
    expect(document.activeElement).toBe(second);
  });

  it("has a key for every symbol it promises", () => {
    for (const label of ["(", ")", "|", "^", "π", "e", "√", "ln", "log"]) expect(button(label)).toBeDefined();
  });
});
