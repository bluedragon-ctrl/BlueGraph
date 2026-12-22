// @vitest-environment happy-dom
import { addItem, newRegion, newSolid, parseScene, updateItem, type Scene, type SceneInput } from "@bluegraph/core";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { chooseAdd } from "./add-menu.test-helper.js";
import { mountPointList } from "./annotation-lists.js";
import { exampleScene } from "./example.js";
import { mountExamplesPicker } from "./examples-picker.js";
import { mountFunctionList } from "./function-list.js";
import { mountMissingParameters } from "./missing-parameter.js";
import { mountParameterList } from "./parameter-list.js";
import { mountRegionList } from "./region-list.js";
import { mountRevolutionList } from "./revolution-list.js";
import { mountSolidList } from "./solid-list.js";
import { SceneStore } from "./store.js";

let container: HTMLElement;
let store: SceneStore;
let unmount: (() => void)[];

function mount(scene: Scene): void {
  store = new SceneStore(scene);
  unmount = [
    mountExamplesPicker(container, store, { onLoadFlat() {} }),
    ...[mountParameterList, mountMissingParameters, mountFunctionList, mountRegionList, mountPointList, mountSolidList, mountRevolutionList].map((m) => m(container, store)),
  ];
}

function scene(input: SceneInput): Scene {
  const parsed = parseScene(input);
  if (!parsed.ok) throw new Error(parsed.errors.join("\n"));
  return parsed.scene;
}

const $ = <T extends HTMLElement = HTMLElement>(selector: string) => container.querySelector<T>(selector)!;
const row = (id: string) => $(`li[data-id="${id}"]`);
const toggle = (id: string) => row(id).querySelector<HTMLButtonElement>(".row-toggle, .pm-toggle")!;
const fields = (id: string) => row(id).querySelector<HTMLElement>(".fn-main, .pm-range")!;
const open = () => [...container.querySelectorAll<HTMLElement>("li.is-open")].map((li) => li.dataset.id);
const change = (input: HTMLInputElement, value: string, type = "change") => {
  input.value = value;
  input.dispatchEvent(new Event(type, { bubbles: true }));
};

beforeEach(() => {
  container = document.createElement("div");
  document.body.append(container);
});
afterEach(() => {
  for (const f of unmount) f();
  container.remove();
});

describe("folding rows", () => {
  it("start folded, with a summary; one row is open at a time", () => {
    mount(scene({ ...exampleScene(), items: [...exampleScene().items, { id: "a", kind: "parameter", name: "a" }] }));
    expect(open()).toEqual([]);
    expect(toggle("area").textContent!.replaceAll("\u00a0", " ")).toBe("Shadingsine to x-axis, 0 ≤ x ≤ 3.142");
    expect(fields("area").hidden).toBe(true);
    toggle("area").click();
    expect(open()).toEqual(["area"]);
    expect(toggle("area").getAttribute("aria-expanded")).toBe("true");
    expect(fields("area").hidden).toBe(false);
    expect(row("area").querySelector<HTMLElement>(".fn-color")!.hidden).toBe(false);
    toggle("a").click();
    expect(open()).toEqual(["a"]);
    expect(fields("area").hidden).toBe(true);
    toggle("a").click();
    expect(open()).toEqual([]);
  });

  it("a function always shows its expression and opens with the focus, not with its dot", () => {
    mount(exampleScene());
    row("sine").querySelector<HTMLInputElement>(".fn-visible")!.click();
    expect(open()).toEqual([]);
    expect(fields("sine").hidden).toBe(false);
    expect(row("sine").querySelector<HTMLElement>(".fn-color")!.hidden).toBe(true);
    row("sine").querySelector<HTMLInputElement>(".fn-expr")!.focus();
    expect(open()).toEqual(["sine"]);
  });

  it("waits for the pointer to be released before it moves rows", async () => {
    mount(exampleScene());
    toggle("area").click();
    const field = row("sine").querySelector<HTMLInputElement>(".fn-expr")!;
    field.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
    field.focus();
    expect(open()).toEqual(["area"]);
    field.dispatchEvent(new PointerEvent("pointerup", { bubbles: true }));
    await new Promise((r) => setTimeout(r));
    expect(open()).toEqual(["sine"]);
  });

  it("is no undo step and no change of the scene", () => {
    mount(exampleScene());
    const before = store.scene;
    toggle("area").click();
    expect(store.scene).toBe(before);
    expect(store.canUndo).toBe(false);
  });

  it("what the student adds opens; what comes in another way stays folded and leaves the open row alone", () => {
    mount(exampleScene());
    chooseAdd(container, "shading");
    expect(open()).toEqual(["r1"]);
    store.undo();
    expect(open()).toEqual([]);
    store.redo();
    expect(open()).toEqual([]);
    toggle("area").click();
    // Claude's edits arrive as a whole new scene.
    const live = parseScene(JSON.parse(JSON.stringify(addItem(store.scene, newRegion(store.scene)))));
    if (!live.ok) throw new Error("bad scene");
    store.set(live.scene, { origin: "live" });
    expect(row("r2")).not.toBeNull();
    expect(open()).toEqual(["area"]);
    chooseAdd(container, "slider");
    expect(open()).toHaveLength(1);
    expect(row(open()[0]!).classList.contains("pm")).toBe(true);
  });

  it("closes with its item, and when an example replaces the graph", () => {
    mount(exampleScene());
    toggle("area").click();
    row("area").querySelector<HTMLButtonElement>(".fn-remove")!.click();
    expect(open()).toEqual([]);
    store.undo();
    toggle("area").click();
    // This example also has a shading called "area".
    change($<HTMLInputElement>(".examples-select"), "area");
    expect(row("area")).not.toBeNull();
    expect(open()).toEqual([]);
  });

  it("stays open when its function is renamed", () => {
    mount(exampleScene());
    const name = row("sine").querySelector<HTMLInputElement>(".fn-name")!;
    name.focus();
    change(name, "wave");
    expect(open()).toEqual(["wave"]);
  });

  it("moves the focus to the title when the row with the focus folds", () => {
    mount(exampleScene());
    toggle("area").click();
    fields("area").querySelector("select")!.focus();
    toggle("area").click();
    expect(document.activeElement).toBe(toggle("area"));
  });
});

describe("folded rows", () => {
  it("show their error, and its button opens the row at the field", () => {
    mount(scene({ items: [{ id: "p", kind: "point", x: "1", y: "2k" }] }));
    const error = row("p").querySelector<HTMLElement>(".fn-error")!;
    expect(error.hidden).toBe(false);
    expect(fields("p").contains(error)).toBe(false);
    error.querySelector("button")!.click();
    expect(open()).toEqual(["p"]);
    expect(document.activeElement).toBe($('[aria-label="Point 1: y"]'));
    expect(store.scene.items.map((i) => i.kind)).toEqual(["point", "parameter"]);
  });

  it("show their result, and follow changes made elsewhere", () => {
    mount(scene({ dimension: "3d", items: [{ id: "r", kind: "revolution", expr: "sqrt(x)", from: "0", to: "4" }] }));
    const volume = row("r").querySelector<HTMLElement>(".rv-volume")!;
    expect(fields("r").contains(volume)).toBe(false);
    expect(volume.textContent).toBe("V ≈ 25.13");
    store.update((s) => updateItem(s, "r", { expr: "x" }));
    expect(toggle("r").textContent).toContain("y = x,");
  });

  it("tell why a number was not accepted", () => {
    const empty = scene({ dimension: "3d" });
    mount(addItem(empty, newSolid(empty, { shape: "cube", id: "c" })));
    toggle("c").click();
    const edge = $<HTMLInputElement>('[aria-label="Solid 1: edge"]');
    const problem = row("c").querySelector<HTMLElement>(".fn-problem")!;
    change(edge, "-1");
    toggle("c").click();
    expect(problem.hidden).toBe(false);
    expect(problem.textContent).toBe("The edge must be greater than 0.");
    change(edge, "3");
    expect(problem.hidden).toBe(true);
    expect(toggle("c").textContent).toContain("cube, edge 3");
  });
});
