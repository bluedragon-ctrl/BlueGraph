// @vitest-environment happy-dom
import { addItem, createScene, newSolid, newSurface, type ConicSection, type CutSection, type Scene, type SliceSection } from "@bluegraph/core";
import { describe, expect, it } from "vitest";
import { mountConicList, mountCutList, mountSliceList, pointsOn } from "./section-list.js";
import { SceneStore } from "./store.js";
import { chooseAdd } from "./add-menu.test-helper.js";

function setup(mount: typeof mountCutList, scene: Scene) {
  const store = new SceneStore(scene);
  const container = document.createElement("div");
  document.body.append(container);
  mount(container, store);
  return { store, container };
}

function type(input: HTMLInputElement, value: string): void {
  input.value = value;
  input.dispatchEvent(new Event("input"));
}

function change(input: HTMLInputElement | HTMLSelectElement, value: string): void {
  input.value = value;
  input.dispatchEvent(new Event("change"));
}

const withCube = () => addItem(createScene("3d"), newSolid(createScene("3d"), { shape: "cube", id: "b1" }));

describe("plane cut list", () => {
  it("cuts the last solid through its middle and tells the section", () => {
    const { store, container } = setup(mountCutList, withCube());
    chooseAdd(container, "plane cut");
    expect(store.scene.items[1]).toMatchObject({ id: "sec1", kind: "section", shape: "cut", of: "b1", equation: "x + y + z = 1" });
    expect(container.querySelector(".rv-volume")!.textContent).toBe("hexagon, A ≈ 5.196");
    type(container.querySelector<HTMLInputElement>('[aria-label="Plane cut 1: plane"]')!, "z = 1");
    expect(container.querySelector(".rv-volume")!.textContent).toBe("quadrilateral, A ≈ 4");
  });

  it("switches between an equation and three points, keeping the plane", () => {
    const { store, container } = setup(mountCutList, withCube());
    chooseAdd(container, "plane cut");
    change(container.querySelector<HTMLSelectElement>('[aria-label="Plane cut 1: plane given by"]')!, "points");
    const cut = store.scene.items[1] as CutSection;
    expect(cut.equation).toBeUndefined();
    expect(cut.points).toHaveLength(3);
    expect(cut.points).toEqual([[1, 0, 0], [0, 1, 0], [0, 0, 1]]);
    change(container.querySelector<HTMLInputElement>('[aria-label="Plane cut 1: point 1 z"]')!, "5");
    expect((store.scene.items[1] as CutSection).points![0]![2]).toBe(5);
    change(container.querySelector<HTMLSelectElement>('[aria-label="Plane cut 1: plane given by"]')!, "equation");
    expect((store.scene.items[1] as CutSection).equation).toMatch(/=/);
  });

  it("explains a plane that is not one and a solid that is gone", () => {
    const { store, container } = setup(mountCutList, withCube());
    chooseAdd(container, "plane cut");
    type(container.querySelector<HTMLInputElement>('[aria-label="Plane cut 1: plane"]')!, "x*y = 1");
    expect(container.querySelector(".fn-error")!.textContent).toMatch(/must be linear/);
    store.update((s) => ({ ...s, items: s.items.filter((i) => i.id !== "b1") }));
    type(container.querySelector<HTMLInputElement>('[aria-label="Plane cut 1: plane"]')!, "z = 1");
    expect(container.querySelector(".fn-error")!.textContent).toMatch(/no solid or solid of revolution with id "b1"/);
    expect(container.querySelector<HTMLSelectElement>('[aria-label="Plane cut 1: solid"]')!.selectedOptions[0]!.textContent).toBe("b1 (missing)");
  });
});

describe("points on a plane", () => {
  it("takes the simplest points", () => {
    expect(pointsOn("z = 2", {})).toEqual([[0, 0, 2], [1, 0, 2], [0, 1, 2]]);
    expect(pointsOn("x - y = 0", {})).toEqual([[0, 0, 0], [0, 0, 1], [1, 1, 0]]);
    expect(pointsOn("2x + 4z = 4", {})).toEqual([[2, 0, 0], [0, 0, 1], [2, 1, 0]]);
    expect(pointsOn("x^2 = 1", {})).toBeNull();
  });
});

describe("slice list", () => {
  it("slices the last surface at several values", () => {
    const scene = addItem(createScene("3d"), newSurface(createScene("3d"), { expr: "x^2 - y^2", id: "s1" }));
    const { store, container } = setup(mountSliceList, scene);
    chooseAdd(container, "slice");
    expect(store.scene.items[1]).toMatchObject({ shape: "slice", of: "s1", axis: "z", at: "0", plane: true });
    change(container.querySelector<HTMLSelectElement>('[aria-label="Slice 1: plane"]')!, "x");
    type(container.querySelector<HTMLInputElement>('[aria-label="Slice 1: values"]')!, "-1, 1");
    const plane = container.querySelector<HTMLInputElement>('[aria-label="Slice 1: show the planes"]')!;
    plane.checked = false;
    plane.dispatchEvent(new Event("change"));
    expect(store.scene.items[1] as SliceSection).toMatchObject({ axis: "x", at: "-1, 1", plane: false });
    type(container.querySelector<HTMLInputElement>('[aria-label="Slice 1: values"]')!, "-1,");
    expect(container.querySelector(".fn-error")!.textContent).toMatch(/missing/);
  });
});

describe("conic section list", () => {
  it("adds an ellipse and switches the curve by its tilt", () => {
    const { store, container } = setup(mountConicList, createScene("3d"));
    chooseAdd(container, "conic section");
    expect(store.scene.items[0]).toMatchObject({ shape: "conic", height: 4, radius: 2, distance: 1.5 });
    expect(container.querySelector(".rv-volume")!.textContent).toBe("ellipse");
    change(container.querySelector<HTMLSelectElement>('[aria-label="Conic section 1: curve"]')!, "hyperbola");
    expect(container.querySelector(".rv-volume")!.textContent).toBe("hyperbola");
    type(container.querySelector<HTMLInputElement>('[aria-label="Conic section 1: tilt"]')!, "0");
    expect((store.scene.items[0] as ConicSection).tilt).toBe(0);
    expect(container.querySelector(".rv-volume")!.textContent).toBe("circle");
    expect(container.querySelector<HTMLSelectElement>('[aria-label="Conic section 1: curve"]')!.value).toBe("circle");
    const tilt = container.querySelector<HTMLInputElement>('[aria-label="Conic section 1: tilt"]')!;
    // Out of range: the entry is kept and marked, like any expression with a mistake.
    type(tilt, "120");
    expect(tilt.getAttribute("aria-invalid")).toBe("true");
    expect((store.scene.items[0] as ConicSection).tilt).toBe("120");
    type(tilt, "2*20");
    expect(tilt.getAttribute("aria-invalid")).toBe("false");
    expect(container.querySelector(".rv-volume")!.textContent).toBe("ellipse");
    expect(container.querySelector<HTMLSelectElement>('[aria-label="Conic section 1: curve"]')!.value).toBe("");
  });
});
