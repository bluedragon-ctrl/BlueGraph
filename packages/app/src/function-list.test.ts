// @vitest-environment happy-dom
import { PENCIL_COLORS, parseScene, updateItem, type FunctionItem, type Scene } from "@bluegraph/core";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { mountAddMenu } from "./add-menu.js";
import { mountFunctionList } from "./function-list.js";
import { SceneStore } from "./store.js";
import { chooseAdd } from "./add-menu.test-helper.js";

function scene(items: { id: string; expr: string; color?: string; visible?: boolean }[]): Scene {
  const parsed = parseScene({ items: items.map((i) => ({ kind: "function", ...i })) });
  if (!parsed.ok) throw new Error(parsed.errors.join("\n"));
  return parsed.scene;
}

let container: HTMLElement;
let store: SceneStore;
let unmount: () => void;

function mount(s: Scene): void {
  store = new SceneStore(s);
  unmount = mountFunctionList(container, store);
  mountAddMenu(container);
}

const rows = () => [...container.querySelectorAll<HTMLLIElement>("li.fn")];
const exprInputs = () => rows().map((r) => r.querySelector<HTMLInputElement>(".fn-expr")!);
const items = () => store.scene.items as FunctionItem[];
const addButton = () => container.querySelector<HTMLButtonElement>(".add-button")!;
const byLabel = <T extends HTMLElement>(label: string) => container.querySelector<T>(`[aria-label="${label}"]`)!;

function type(input: HTMLInputElement, value: string): void {
  input.value = value;
  input.dispatchEvent(new Event("input", { bubbles: true }));
}

beforeEach(() => {
  container = document.createElement("div");
  document.body.append(container);
});

afterEach(() => {
  unmount();
  container.remove();
});

describe("function list", () => {
  it("shows one row per function, in scene order", () => {
    mount(scene([{ id: "a", expr: "x^2", color: "#c0392b" }, { id: "b", expr: "sin(x)", visible: false }]));
    expect(rows().map((r) => r.dataset.id)).toEqual(["a", "b"]);
    expect(exprInputs().map((i) => i.value)).toEqual(["x^2", "sin(x)"]);
    expect(byLabel<HTMLInputElement>("Colour of function 1").value).toBe("#c0392b");
    expect(byLabel<HTMLInputElement>("Show function 1").checked).toBe(true);
    expect(byLabel<HTMLInputElement>("Show function 2").checked).toBe(false);
    expect(rows()[1]!.classList.contains("is-hidden")).toBe(true);
  });

  it("adds an empty function with the next colour and focuses it", () => {
    mount(scene([{ id: "f1", expr: "x", color: PENCIL_COLORS[0]! }]));
    chooseAdd(container, "function");
    expect(items().map((i) => [i.id, i.expr, i.color])).toEqual([
      ["f1", "x", PENCIL_COLORS[0]],
      ["f2", "", PENCIL_COLORS[1]],
    ]);
    expect(rows()).toHaveLength(2);
    expect(document.activeElement).toBe(exprInputs()[1]);
    // An empty field is not an error yet.
    expect(rows()[1]!.querySelector<HTMLElement>(".fn-error")!.hidden).toBe(true);
  });

  it("edits the expression in the scene while typing, keeping the same input", () => {
    mount(scene([{ id: "a", expr: "x" }]));
    const input = exprInputs()[0]!;
    input.focus();
    type(input, "x^2 - 1");
    expect(items()[0]!.expr).toBe("x^2 - 1");
    expect(exprInputs()[0]).toBe(input);
    expect(document.activeElement).toBe(input);
  });

  it("shows expression errors inline with the faulty part marked", () => {
    mount(scene([{ id: "a", expr: "x" }]));
    const row = rows()[0]!;
    const error = row.querySelector<HTMLElement>(".fn-error")!;
    expect(error.hidden).toBe(true);

    type(exprInputs()[0]!, "foo(x) + 1");
    expect(error.hidden).toBe(false);
    expect(row.classList.contains("has-error")).toBe(true);
    expect(exprInputs()[0]!.getAttribute("aria-invalid")).toBe("true");
    expect(error.querySelector(".fn-error-message")!.textContent).toBe('Unknown function "foo".');
    expect(error.querySelector("mark")!.textContent).toBe("foo");
    expect(error.querySelector("code")!.textContent).toBe("foo(x) + 1");

    // A missing piece at the end gets a caret.
    type(exprInputs()[0]!, "x^2 +");
    expect(error.querySelector(".fn-error-message")!.textContent).toBe("The expression is incomplete.");
    expect(error.querySelector(".fn-error-caret")).not.toBeNull();

    type(exprInputs()[0]!, "x^2 + 1");
    expect(error.hidden).toBe(true);
    expect(row.classList.contains("has-error")).toBe(false);
    expect(exprInputs()[0]!.getAttribute("aria-invalid")).toBe("false");
  });

  it("shows errors of hidden functions too", () => {
    mount(scene([{ id: "a", expr: "sin(", visible: false }]));
    expect(rows()[0]!.querySelector<HTMLElement>(".fn-error")!.hidden).toBe(false);
  });

  it("changes the colour", () => {
    mount(scene([{ id: "a", expr: "x" }]));
    const color = byLabel<HTMLInputElement>("Colour of function 1");
    color.value = "#7d3c98";
    color.dispatchEvent(new Event("input", { bubbles: true }));
    expect(items()[0]!.color).toBe("#7d3c98");
    expect(rows()[0]!.style.getPropertyValue("--fn-color")).toBe("#7d3c98");
  });

  it("shows and hides a function", () => {
    mount(scene([{ id: "a", expr: "x" }]));
    const show = byLabel<HTMLInputElement>("Show function 1");
    show.click();
    expect(items()[0]!.visible).toBe(false);
    expect(rows()[0]!.classList.contains("is-hidden")).toBe(true);
    show.click();
    expect(items()[0]!.visible).toBe(true);
  });

  it("removes a function and moves the focus to the next row", () => {
    mount(scene([{ id: "a", expr: "x" }, { id: "b", expr: "2x" }, { id: "c", expr: "3x" }]));
    byLabel<HTMLButtonElement>("Remove function 2").click();
    expect(items().map((i) => i.id)).toEqual(["a", "c"]);
    expect(rows().map((r) => r.dataset.id)).toEqual(["a", "c"]);
    expect(document.activeElement).toBe(byLabel("Remove function 2"));
    // Labels are renumbered.
    expect(exprInputs()[1]!.getAttribute("aria-label")).toBe("Function 2");
  });

  it("moves the focus to the add button when the last function is removed", () => {
    mount(scene([{ id: "a", expr: "x" }]));
    byLabel<HTMLButtonElement>("Remove function 1").click();
    expect(items()).toEqual([]);
    expect(rows()).toHaveLength(0);
    expect(document.activeElement).toBe(addButton());
  });

  it("follows changes made to the scene elsewhere without replacing rows", () => {
    mount(scene([{ id: "a", expr: "x" }, { id: "b", expr: "1/x" }]));
    const [rowA, rowB] = rows();
    store.update((s) => updateItem(s, "b", { expr: "tan(x)", color: "#2e8b57" }));
    store.set({ ...store.scene, items: [...store.scene.items].reverse() });
    expect(rows()).toEqual([rowB, rowA]);
    expect(exprInputs()[0]!.value).toBe("tan(x)");
    expect(byLabel<HTMLInputElement>("Colour of function 1").value).toBe("#2e8b57");

    store.set(scene([{ id: "z", expr: "ln(x" }]));
    expect(rows().map((r) => r.dataset.id)).toEqual(["z"]);
    expect(rows()[0]!.querySelector(".fn-error-message")!.textContent).toMatch(/parenthesis/);
  });

  it("keeps every edit a valid scene", () => {
    mount(scene([]));
    chooseAdd(container, "function");
    type(exprInputs()[0]!, "y = 2x + 1");
    chooseAdd(container, "function");
    byLabel<HTMLInputElement>("Show function 2").click();
    byLabel<HTMLButtonElement>("Remove function 1").click();
    const parsed = parseScene(store.scene);
    expect(parsed.ok).toBe(true);
    expect(items()).toEqual([{ id: "f2", kind: "function", expr: "", color: PENCIL_COLORS[1], visible: false }]);
  });

  it("shows each function's name and renames it when the field is left", () => {
    mount(scene([{ id: "f1", expr: "x^2" }, { id: "f2", expr: "x" }]));
    const name = byLabel<HTMLInputElement>("Name of function 1");
    expect(name.value).toBe("f1");
    name.value = "parabola";
    name.dispatchEvent(new Event("change"));
    expect(items().map((i) => i.id)).toEqual(["parabola", "f2"]);
    expect(byLabel<HTMLInputElement>("Name of function 1").value).toBe("parabola");
  });

  it("puts back a name that is taken or invalid", () => {
    mount(scene([{ id: "f1", expr: "x^2" }, { id: "f2", expr: "x" }]));
    const name = byLabel<HTMLInputElement>("Name of function 1");
    for (const bad of ["f2", "", "2 cats"]) {
      name.value = bad;
      name.dispatchEvent(new Event("input"));
      expect(name.validationMessage).not.toBe("");
      name.dispatchEvent(new Event("change"));
      expect(name.value).toBe("f1");
      expect(items().map((i) => i.id)).toEqual(["f1", "f2"]);
    }
  });

  it("detaches cleanly", () => {
    mount(scene([{ id: "a", expr: "x" }]));
    unmount();
    expect(container.querySelector(".item-list")).toBeNull();
    expect(container.querySelector('[data-add="function"]')).toBeNull();
    store.set(scene([{ id: "b", expr: "x" }]));
    expect(rows()).toHaveLength(0);
    unmount = () => {};
  });
});
