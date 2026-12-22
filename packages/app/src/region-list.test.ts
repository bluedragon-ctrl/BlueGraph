// @vitest-environment happy-dom
import { parseScene, updateItem, type RegionItem, type Scene, type SceneInput } from "@bluegraph/core";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { mountAddMenu } from "./add-menu.js";
import { mountRegionList } from "./region-list.js";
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

function mount(s: Scene): void {
  store = new SceneStore(s);
  unmount = mountRegionList(container, store);
  mountAddMenu(container);
}

const rows = () => [...container.querySelectorAll<HTMLLIElement>("li.rg")];
const regions = () => store.scene.items.filter((i): i is RegionItem => i.kind === "region");
const addButton = () => container.querySelector<HTMLButtonElement>(".add-button")!;
const byLabel = <T extends HTMLElement>(label: string) => container.querySelector<T>(`[aria-label="${label}"]`)!;
const errorLine = (row = 0) => rows()[row]!.querySelector<HTMLElement>(".fn-error")!;

function type(input: HTMLInputElement, value: string): void {
  input.value = value;
  input.dispatchEvent(new Event("input", { bubbles: true }));
}

function commit(input: HTMLInputElement, value: string): void {
  input.value = value;
  input.dispatchEvent(new Event("change", { bubbles: true }));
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

const PARABOLA = { id: "p", kind: "function", expr: "x^2", color: "#2e8b57" } as const;

describe("shading list", () => {
  it("shows only regions, with their fields", () => {
    mount(
      scene([
        PARABOLA,
        { id: "a", kind: "region", shape: "between", f: "x^2", domain: { min: 0, max: 2 }, style: "crosshatch", tone: 0.8 },
        { id: "b", kind: "region", shape: "inequality", inequality: "y > 2x + 1", visible: false },
      ]),
    );
    expect(rows().map((r) => r.dataset.id)).toEqual(["a", "b"]);
    expect(byLabel<HTMLSelectElement>("Kind of shading 1").value).toBe("between");
    expect(byLabel<HTMLSelectElement>("Shading 1: first graph").value).toBe("expr");
    expect(byLabel<HTMLInputElement>("Shading 1: first graph, expression").value).toBe("x^2");
    expect(byLabel<HTMLSelectElement>("Shading 1: second graph").value).toBe("axis");
    expect(byLabel<HTMLInputElement>("Shading 1: second graph, expression").closest<HTMLElement>(".gp-field")!.hidden).toBe(true);
    expect(byLabel<HTMLInputElement>("Shading 1: x from").value).toBe("0");
    expect(byLabel<HTMLInputElement>("Shading 1: x to").value).toBe("2");
    expect(byLabel<HTMLSelectElement>("Style of shading 1").value).toBe("crosshatch");
    expect(byLabel<HTMLInputElement>("Darkness of shading 1").value).toBe("0.8");
    // The second row shows the inequality field only.
    expect(byLabel<HTMLInputElement>("Shading 2: inequality").value).toBe("y > 2x + 1");
    const groups = rows()[1]!.querySelectorAll<HTMLElement>(".rg-group");
    expect([...groups].map((g) => g.hidden)).toEqual([true, false]);
    expect(byLabel<HTMLInputElement>("Show shading 2").checked).toBe(false);
    expect(rows()[1]!.classList.contains("is-hidden")).toBe(true);
  });

  it("adds shading under the last function and focuses it", () => {
    mount(scene([PARABOLA]));
    chooseAdd(container, "shading");
    expect(regions()).toHaveLength(1);
    expect(regions()[0]).toMatchObject({ id: "r1", shape: "between", fId: "p", g: "0", color: "#2e8b57" });
    expect(byLabel<HTMLSelectElement>("Shading 1: first graph").value).toBe("id:p");
    expect(document.activeElement).toBe(byLabel("Shading 1: first graph"));
  });

  it("edits the graphs, the style and the darkness", () => {
    mount(scene([{ id: "a", kind: "region", shape: "between", f: "x" }]));
    const f = byLabel<HTMLInputElement>("Shading 1: first graph, expression");
    f.focus();
    type(f, "x^2");
    choose(byLabel<HTMLSelectElement>("Shading 1: second graph"), "expr");
    type(byLabel<HTMLInputElement>("Shading 1: second graph, expression"), "x + 2");
    choose(byLabel<HTMLSelectElement>("Style of shading 1"), "smudge");
    type(byLabel<HTMLInputElement>("Darkness of shading 1"), "0.3");
    expect(regions()[0]).toMatchObject({ f: "x^2", g: "x + 2", style: "smudge", tone: 0.3 });
    expect(byLabel("Shading 1: first graph, expression")).toBe(f);
  });

  it("shades between functions picked from the list, and follows them", () => {
    mount(scene([PARABOLA, { id: "q", kind: "function", expr: "x + 2" }, { id: "a", kind: "region", shape: "between", f: "x" }]));
    const first = byLabel<HTMLSelectElement>("Shading 1: first graph");
    expect([...first.options].map((o) => o.textContent)).toEqual(["p: y = x^2", "q: y = x + 2", "expression…"]);
    const second = byLabel<HTMLSelectElement>("Shading 1: second graph");
    expect([...second.options].map((o) => o.value)).toEqual(["axis", "id:p", "id:q", "expr"]);
    choose(first, "id:q");
    choose(second, "id:p");
    expect(regions()[0]).toMatchObject({ fId: "q", gId: "p", f: "", g: "0" });
    expect(byLabel<HTMLInputElement>("Shading 1: first graph, expression").closest<HTMLElement>(".gp-field")!.hidden).toBe(true);
    // The function changes: the list shows it, and the shading stays tied to it.
    store.update((s) => updateItem(s, "q", { expr: "x + 3" }));
    expect([...first.options].map((o) => o.textContent)).toContain("q: y = x + 3");
    // Back to an expression: it starts as the function's.
    choose(first, "expr");
    expect(regions()[0]).toMatchObject({ f: "x + 3", gId: "p" });
    expect(regions()[0]).not.toHaveProperty("fId");
    // A function that is removed stays listed as missing, with an error.
    store.update((s) => ({ ...s, items: s.items.filter((i) => i.id !== "p") }));
    expect(second.value).toBe("id:p");
    expect(second.selectedOptions[0]!.textContent).toBe("p (missing)");
    expect(second.getAttribute("aria-invalid")).toBe("true");
    expect(errorLine().hidden).toBe(false);
    choose(second, "axis");
    expect(regions()[0]).toMatchObject({ g: "0" });
    expect(regions()[0]).not.toHaveProperty("gId");
  });

  it("takes parameters at the ends of the x-range", () => {
    mount(scene([{ id: "a", kind: "parameter", name: "a", value: 2 }, { id: "r", kind: "region", shape: "between", f: "x" }]));
    const to = byLabel<HTMLInputElement>("Shading 1: x to");
    commit(to, "2a");
    expect(regions()[0]!.domain).toEqual({ max: "2a" });
    expect(errorLine().hidden).toBe(true);
    commit(to, "b");
    expect(regions()[0]!.domain).toEqual({ max: "b" });
    expect(errorLine().hidden).toBe(false);
    expect(to.getAttribute("aria-invalid")).toBe("true");
  });

  it("limits the x-range when committed, and explains unusable values", () => {
    mount(scene([{ id: "a", kind: "region", shape: "between", f: "x" }]));
    const from = byLabel<HTMLInputElement>("Shading 1: x from");
    const to = byLabel<HTMLInputElement>("Shading 1: x to");
    commit(from, "-1,5");
    expect(regions()[0]!.domain).toEqual({ min: -1.5 });
    commit(to, "-3");
    expect(rows()[0]!.querySelector(".range-error")!.textContent).toMatch(/less than/);
    commit(to, "3");
    expect(regions()[0]!.domain).toEqual({ min: -1.5, max: 3 });
    expect(rows()[0]!.querySelector<HTMLElement>(".range-error")!.hidden).toBe(true);
    commit(from, "");
    commit(to, " ");
    expect("domain" in regions()[0]!).toBe(false);
  });

  it("is called an area between, without a second label saying so", () => {
    mount(scene([{ id: "a", kind: "region", shape: "between", f: "x" }]));
    expect(byLabel<HTMLSelectElement>("Kind of shading 1").selectedOptions[0]!.textContent).toBe("Area between");
    expect([...container.querySelectorAll(".gp-prefix")].map((e) => e.textContent)).toEqual(["and"]);
  });

  it("switches between graphs and an inequality", () => {
    mount(scene([{ id: "a", kind: "region", shape: "between", f: "x + 2", g: "x^2" }]));
    choose(byLabel<HTMLSelectElement>("Kind of shading 1"), "inequality");
    expect(regions()[0]).toMatchObject({ shape: "inequality", inequality: "x^2 <= y <= x + 2" });
    expect(byLabel<HTMLInputElement>("Shading 1: inequality").value).toBe("x^2 <= y <= x + 2");
    type(byLabel<HTMLInputElement>("Shading 1: inequality"), "y < 3");
    choose(byLabel<HTMLSelectElement>("Kind of shading 1"), "between");
    expect(regions()[0]).toMatchObject({ shape: "between", f: "3", g: "0" });
    expect(byLabel<HTMLSelectElement>("Shading 1: second graph").value).toBe("axis");
    expect(parseScene(store.scene).ok).toBe(true);
  });

  it("shows errors inline with the faulty part marked, for the field it is in", () => {
    mount(scene([{ id: "a", kind: "region", shape: "between", f: "x" }]));
    choose(byLabel<HTMLSelectElement>("Shading 1: second graph"), "expr");
    type(byLabel<HTMLInputElement>("Shading 1: second graph, expression"), "sinx");
    expect(errorLine().hidden).toBe(false);
    expect(errorLine().querySelector("mark")!.textContent).toBe("sinx");
    expect(byLabel("Shading 1: second graph, expression").getAttribute("aria-invalid")).toBe("true");
    expect(byLabel("Shading 1: first graph, expression").getAttribute("aria-invalid")).toBe("false");
    type(byLabel<HTMLInputElement>("Shading 1: second graph, expression"), "sin(x)");
    expect(errorLine().hidden).toBe(true);

    choose(byLabel<HTMLSelectElement>("Kind of shading 1"), "inequality");
    type(byLabel<HTMLInputElement>("Shading 1: inequality"), "y = 2x");
    expect(errorLine().querySelector(".fn-error-message")!.textContent).toMatch(/equation/);
    expect(errorLine().querySelector("mark")!.textContent).toBe("=");
    expect(rows()[0]!.classList.contains("has-error")).toBe(true);
    // An empty field is not an error yet.
    type(byLabel<HTMLInputElement>("Shading 1: inequality"), "");
    expect(errorLine().hidden).toBe(true);
  });

  it("shows, hides, recolours and removes", () => {
    mount(
      scene([
        { id: "a", kind: "region", shape: "between", f: "x" },
        { id: "b", kind: "region", shape: "between", f: "2x" },
      ]),
    );
    byLabel<HTMLInputElement>("Show shading 1").click();
    expect(regions()[0]!.visible).toBe(false);
    const color = byLabel<HTMLInputElement>("Colour of shading 2");
    color.value = "#7d3c98";
    color.dispatchEvent(new Event("input", { bubbles: true }));
    expect(regions()[1]!.color).toBe("#7d3c98");
    byLabel<HTMLButtonElement>("Remove shading 1").click();
    expect(regions().map((r) => r.id)).toEqual(["b"]);
    expect(document.activeElement).toBe(byLabel("Remove shading 1"));
    byLabel<HTMLButtonElement>("Remove shading 1").click();
    expect(document.activeElement).toBe(addButton());
  });

  it("follows changes made elsewhere without replacing rows", () => {
    mount(scene([{ id: "a", kind: "region", shape: "between", f: "x" }]));
    const row = rows()[0];
    store.update((s) => updateItem(s, "a", { f: "cos(x)", domain: { max: 4 } }));
    expect(rows()[0]).toBe(row);
    expect(byLabel<HTMLInputElement>("Shading 1: first graph, expression").value).toBe("cos(x)");
    expect(byLabel<HTMLInputElement>("Shading 1: x to").value).toBe("4");
  });

  it("detaches cleanly", () => {
    mount(scene([{ id: "a", kind: "region", shape: "between", f: "x" }]));
    unmount();
    expect(container.querySelector(".item-list")).toBeNull();
    expect(container.querySelector('[data-add="shading"]')).toBeNull();
    unmount = () => {};
  });
});
