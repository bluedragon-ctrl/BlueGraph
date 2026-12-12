// @vitest-environment happy-dom
import { createScene } from "@bluegraph/core";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { mountImplicitList, mountParametricList, mountPolarList } from "./curve-lists.js";
import { SceneStore } from "./store.js";
import { chooseAdd } from "./add-menu.test-helper.js";

let container: HTMLElement;
let store: SceneStore;
beforeEach(() => {
  container = document.createElement("div");
  document.body.append(container);
  store = new SceneStore(createScene());
});
afterEach(() => container.remove());

function type(input: HTMLInputElement, value: string): void {
  input.value = value;
  input.dispatchEvent(new Event("input", { bubbles: true }));
}

describe("curve lists", () => {
  it("edit an implicit curve and show errors inline", () => {
    mountImplicitList(container, store);
    chooseAdd(container, "equation");
    const input = container.querySelector<HTMLInputElement>(".fn-expr")!;
    type(input, "x^2 + y^2 = 25");
    expect(store.scene.items[0]).toMatchObject({ kind: "implicit", equation: "x^2 + y^2 = 25" });
    expect(container.querySelector<HTMLElement>(".fn-error")!.hidden).toBe(true);
    type(input, "x^2 + q = 25");
    expect(container.querySelector<HTMLElement>(".fn-error")!.hidden).toBe(false);
    expect(input.getAttribute("aria-invalid")).toBe("true");
  });

  it("edit parametric and polar curves including the range", () => {
    mountParametricList(container, store);
    mountPolarList(container, store);
    chooseAdd(container, "parametric curve");
    chooseAdd(container, "polar curve");
    const [x, y, tMin, tMax, r] = [...container.querySelectorAll<HTMLInputElement>(".fn-expr")];
    type(x!, "3cos(t)");
    type(y!, "3sin(t)");
    type(tMax!, "pi");
    type(r!, "1 + cos(theta)");
    expect(store.scene.items).toMatchObject([
      { kind: "parametric", x: "3cos(t)", y: "3sin(t)", tMin: "0", tMax: "pi" },
      { kind: "polar", r: "1 + cos(theta)" },
    ]);
    expect(tMin!.value).toBe("0");
  });
});
