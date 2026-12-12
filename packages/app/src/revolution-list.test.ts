// @vitest-environment happy-dom
import { createScene, type RevolutionItem, type Scene } from "@bluegraph/core";
import { describe, expect, it } from "vitest";
import { mountRevolutionList } from "./revolution-list.js";
import { SceneStore } from "./store.js";

function setup(scene: Scene = createScene("3d")) {
  const store = new SceneStore(scene);
  const container = document.createElement("div");
  document.body.append(container);
  mountRevolutionList(container, store);
  return { store, container };
}

function type(input: HTMLInputElement, value: string): void {
  input.value = value;
  input.dispatchEvent(new Event("input"));
}

describe("revolution list", () => {
  it("adds a solid of revolution, takes f and shows its volume", () => {
    const { store, container } = setup();
    (container.querySelector(".an-add") as HTMLButtonElement).click();
    expect(store.scene.items).toMatchObject([{ id: "v1", kind: "revolution", from: "0", to: "2", axis: "x", curve: true }]);
    type(container.querySelector<HTMLInputElement>('[aria-label="Solid of revolution 1: f(x)"]')!, "x");
    expect((store.scene.items[0] as RevolutionItem).expr).toBe("x");
    // A cone of radius 2 and height 2: 8π/3.
    expect(container.querySelector(".rv-volume")!.textContent).toBe("V ≈ 8.378");
  });

  it("turns around the y-axis and hides the curve", () => {
    const { store, container } = setup();
    (container.querySelector(".an-add") as HTMLButtonElement).click();
    const axis = container.querySelector<HTMLSelectElement>(".so-shape")!;
    axis.value = "y";
    axis.dispatchEvent(new Event("change"));
    const curve = container.querySelector<HTMLInputElement>(".rv-curve")!;
    curve.checked = false;
    curve.dispatchEvent(new Event("change"));
    expect(store.scene.items[0]).toMatchObject({ axis: "y", curve: false });
  });

  it("explains a range that cannot be used", () => {
    const { container } = setup();
    (container.querySelector(".an-add") as HTMLButtonElement).click();
    type(container.querySelector<HTMLInputElement>('[aria-label="Solid of revolution 1: f(x)"]')!, "x");
    const to = container.querySelector<HTMLInputElement>('[aria-label="Solid of revolution 1: x to"]')!;
    type(to, "-1");
    expect(to.getAttribute("aria-invalid")).toBe("true");
    expect(container.querySelector(".fn-error")!.textContent).toMatch(/must end after it starts/);
    expect(container.querySelector(".rv-volume")!.textContent).toBe("V = –");
  });
});
