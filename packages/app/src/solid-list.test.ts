// @vitest-environment happy-dom
import { createScene, type Scene } from "@bluegraph/core";
import { describe, expect, it } from "vitest";
import { SIZE_FIELDS, mountSolidList, sizeProblem } from "./solid-list.js";
import { SceneStore } from "./store.js";

function setup(scene: Scene = createScene("3d")) {
  const store = new SceneStore(scene);
  const container = document.createElement("div");
  document.body.append(container);
  mountSolidList(container, store);
  return { store, container };
}

describe("solid list", () => {
  it("adds a cube and shows the sizes of its shape", () => {
    const { store, container } = setup();
    (container.querySelector(".an-add") as HTMLButtonElement).click();
    expect(store.scene.items).toMatchObject([{ id: "b1", kind: "solid", shape: "cube", labels: true }]);
    const visible = [...container.querySelectorAll<HTMLElement>(".so-sizes .so-field")].filter((f) => !f.hidden).map((f) => f.textContent);
    expect(visible).toEqual(["edge"]);
  });

  it("changes the shape and shows the other sizes", () => {
    const { store, container } = setup();
    (container.querySelector(".an-add") as HTMLButtonElement).click();
    const select = container.querySelector<HTMLSelectElement>(".so-shape")!;
    select.value = "cylinder";
    select.dispatchEvent(new Event("change"));
    expect(store.scene.items[0]).toMatchObject({ shape: "cylinder" });
    const visible = [...container.querySelectorAll<HTMLElement>(".so-sizes .so-field")].filter((f) => !f.hidden).map((f) => f.textContent);
    expect(visible).toEqual(["radius", "height"]);
  });

  it("takes a typed size, and marks one that is not usable without changing the scene", () => {
    const { store, container } = setup();
    (container.querySelector(".an-add") as HTMLButtonElement).click();
    const side = container.querySelector<HTMLInputElement>('[aria-label="Solid 1: edge"]')!;
    side.value = "3,5";
    side.dispatchEvent(new Event("change"));
    expect(store.scene.items[0]).toMatchObject({ side: 3.5 });
    side.value = "-1";
    side.dispatchEvent(new Event("change"));
    expect(side.getAttribute("aria-invalid")).toBe("true");
    expect(store.scene.items[0]).toMatchObject({ side: 3.5 });
  });
});

describe("size rules", () => {
  it("wants positive sizes and 3 to 12 corners", () => {
    expect(sizeProblem("radius", 0)).not.toBeNull();
    expect(sizeProblem("radius", 0.5)).toBeNull();
    expect(sizeProblem("sides", 2)).not.toBeNull();
    expect(sizeProblem("sides", 5.5)).not.toBeNull();
    expect(sizeProblem("sides", 6)).toBeNull();
  });

  it("lists sizes for every shape", () => {
    for (const sizes of Object.values(SIZE_FIELDS)) expect(sizes.length).toBeGreaterThan(0);
  });
});
