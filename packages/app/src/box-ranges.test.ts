// @vitest-environment happy-dom
import { createScene, parseScene } from "@bluegraph/core";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { mountBoxRanges } from "./box-ranges.js";
import { mountSurfaceList } from "./function-list.js";
import { SceneStore } from "./store.js";
import { chooseAdd } from "./add-menu.test-helper.js";

let container: HTMLElement;
let store: SceneStore;
let unmount: () => void;
const field = (label: string) => container.querySelector<HTMLInputElement>(`[aria-label="${label}"]`)!;

function commit(input: HTMLInputElement, value: string): void {
  input.value = value;
  input.dispatchEvent(new Event("change"));
}

beforeEach(() => {
  container = document.createElement("div");
  document.body.append(container);
  store = new SceneStore(createScene("3d"));
});

afterEach(() => {
  unmount();
  container.remove();
});

describe("box ranges", () => {
  beforeEach(() => {
    unmount = mountBoxRanges(container, store);
  });

  it("shows the box and changes it", () => {
    expect(["x from", "x to", "z from", "z to"].map((l) => field(l).value)).toEqual(["-5", "5", "-5", "5"]);
    commit(field("z to"), "2,5");
    expect(store.scene.box.zMax).toBe(2.5);
  });

  it("explains a range that cannot be used and keeps the box", () => {
    commit(field("y from"), "7");
    expect(container.querySelector(".range-error")!.textContent).toMatch(/The y range must go from a smaller to a larger number/);
    expect(store.scene.box.yMin).toBe(-5);
  });

  it("makes the axes equally long, so shapes keep their proportions", () => {
    commit(field("x from"), "-4");
    commit(field("x to"), "4");
    commit(field("y from"), "-4");
    commit(field("y to"), "4");
    commit(field("z from"), "0");
    commit(field("z to"), "2");
    [...container.querySelectorAll("button")].find((b) => b.textContent === "Equal scales")!.click();
    expect(store.scene.box).toEqual({ xMin: -4, xMax: 4, yMin: -4, yMax: 4, zMin: -3, zMax: 5 });
    expect(field("z from").value).toBe("-3");
  });

  it("puts the camera back", () => {
    store.update((s) => ({ ...s, camera: { azimuth: 100, elevation: -40, zoom: 3 } }));
    [...container.querySelectorAll("button")].find((b) => b.textContent === "Reset camera")!.click();
    expect(store.scene.camera).toEqual({ azimuth: 30, elevation: 25, zoom: 1 });
  });
});

describe("surface list", () => {
  beforeEach(() => {
    unmount = mountSurfaceList(container, store);
  });

  it("adds surfaces and shows their errors inline", () => {
    chooseAdd(container, "surface");
    const input = field("Surface 1");
    expect(container.querySelector(".fn-prefix")!.textContent).toBe("z =");
    input.value = "x*";
    input.dispatchEvent(new Event("input"));
    expect(store.scene.items).toMatchObject([{ id: "s1", kind: "surface", expr: "x*" }]);
    expect(container.querySelector(".fn-error")!.hasAttribute("hidden")).toBe(false);
    input.value = "x*y";
    input.dispatchEvent(new Event("input"));
    expect(container.querySelector<HTMLElement>(".fn-error")!.hidden).toBe(true);
  });

  it("sets the style of the clean look", () => {
    chooseAdd(container, "surface");
    const style = container.querySelector<HTMLSelectElement>('[aria-label="Style of surface 1"]')!;
    expect(style.value).toBe("shaded");
    style.value = "wireframe";
    style.dispatchEvent(new Event("change"));
    expect(store.scene.items).toMatchObject([{ kind: "surface", clean: "wireframe" }]);
  });

  it("lists only surfaces", () => {
    const r = parseScene({ dimension: "3d", items: [{ id: "a", kind: "parameter", name: "a" }, { id: "s1", kind: "surface", expr: "a*x" }] });
    if (r.ok) store.set(r.scene);
    expect(container.querySelectorAll("li.fn")).toHaveLength(1);
  });
});
