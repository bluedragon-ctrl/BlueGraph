// @vitest-environment happy-dom
import { parseScene, type Scene, type SceneInput, type TangentItem } from "@bluegraph/core";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { mountTangentList } from "./annotation-lists.js";
import { SceneStore } from "./store.js";
import { chooseAdd } from "./add-menu.test-helper.js";

function scene(items: SceneInput["items"]): Scene {
  const parsed = parseScene({ items });
  if (!parsed.ok) throw new Error(parsed.errors.join("\n"));
  return parsed.scene;
}

let container: HTMLElement;
let store: SceneStore;
let unmount: () => void;

const tangents = () => store.scene.items.filter((i): i is TangentItem => i.kind === "tangent");
const byLabel = <T extends HTMLElement>(label: string) => container.querySelector<T>(`[aria-label="${label}"]`)!;
const errorLine = () => container.querySelector<HTMLElement>(".fn-error")!;

function type(input: HTMLInputElement, value: string): void {
  input.value = value;
  input.dispatchEvent(new Event("input", { bubbles: true }));
}

function choose(select: HTMLSelectElement, value: string): void {
  select.value = value;
  select.dispatchEvent(new Event("change", { bubbles: true }));
}

beforeEach(() => {
  container = document.createElement("div");
  document.body.append(container);
});

afterEach(() => {
  unmount();
  container.remove();
});

describe("tangent list", () => {
  it("adds a tangent of the last function, picked from the list, at a place that may be a parameter", () => {
    store = new SceneStore(
      scene([
        { id: "a", kind: "parameter", name: "a", value: 1 },
        { id: "f1", kind: "function", expr: "x^2" },
        { id: "f2", kind: "function", expr: "sin(x)" },
      ]),
    );
    unmount = mountTangentList(container, store);
    chooseAdd(container, "tangent");
    expect(tangents()[0]).toMatchObject({ fId: "f2", f: "", at: "0" });
    const graph = byLabel<HTMLSelectElement>("Tangent 1: function");
    expect(graph.value).toBe("id:f2");
    expect([...graph.options].map((o) => o.textContent)).toEqual(["f1: y = x^2", "f2: y = sin(x)", "expression…"]);
    choose(graph, "id:f1");
    type(byLabel<HTMLInputElement>("Tangent 1: at x"), "a");
    expect(tangents()[0]).toMatchObject({ fId: "f1", at: "a" });
    expect(errorLine().hidden).toBe(true);
    // An unknown name is an error on the place.
    type(byLabel<HTMLInputElement>("Tangent 1: at x"), "b");
    expect(errorLine().hidden).toBe(false);
    expect(byLabel("Tangent 1: at x").getAttribute("aria-invalid")).toBe("true");
  });

  it("switches to a typed expression starting from the function", () => {
    store = new SceneStore(scene([{ id: "f1", kind: "function", expr: "x^3" }, { id: "t1", kind: "tangent", fId: "f1", at: "1" }]));
    unmount = mountTangentList(container, store);
    choose(byLabel<HTMLSelectElement>("Tangent 1: function"), "expr");
    expect(tangents()[0]).toMatchObject({ f: "x^3" });
    expect(tangents()[0]).not.toHaveProperty("fId");
    const input = byLabel<HTMLInputElement>("Tangent 1: expression");
    expect(input.value).toBe("x^3");
    type(input, "x^3 + 1");
    expect(tangents()[0]).toMatchObject({ f: "x^3 + 1" });
  });
});
