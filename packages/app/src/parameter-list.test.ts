// @vitest-environment happy-dom
import { parseScene, type ParameterItem } from "@bluegraph/core";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { addMenuFor, mountAddMenu } from "./add-menu.js";
import { chooseAdd } from "./add-menu.test-helper.js";
import { mountParameterList } from "./parameter-list.js";
import { SceneStore } from "./store.js";

let container: HTMLElement;
let store: SceneStore;
let unmount: () => void;

beforeEach(() => {
  container = document.createElement("div");
  document.body.append(container);
  const parsed = parseScene({ items: [{ id: "a", kind: "parameter", name: "a", value: 2, min: 0, max: 4 }] });
  if (!parsed.ok) throw new Error("bad scene");
  store = new SceneStore(parsed.scene);
  unmount = mountParameterList(container, store);
});
afterEach(() => {
  unmount();
  container.remove();
});

const params = () => store.scene.items.filter((i): i is ParameterItem => i.kind === "parameter");

describe("parameter list", () => {
  it("shows the slider and edits the value", () => {
    const slider = container.querySelector<HTMLInputElement>(".pm-slider")!;
    expect(slider.max).toBe("4");
    expect(slider.value).toBe("2");
    slider.value = "3.5";
    slider.dispatchEvent(new Event("input", { bubbles: true }));
    expect(params()[0]!.value).toBe(3.5);
    expect(container.querySelector(".pm-value")!.textContent).toBe("3.5");
  });

  it("calls parameters sliders in all its texts", () => {
    mountAddMenu(container);
    const texts = [...container.querySelectorAll("*")].map((e) => `${e.getAttribute("aria-label") ?? ""} ${e.textContent}`).join(" ");
    expect(texts).toContain("Slider");
    expect(texts).not.toMatch(/parameter/i);
  });

  it("adds parameters with the next letter and removes them", () => {
    chooseAdd(container, "slider");
    expect(params().map((p) => p.name)).toEqual(["a", "b"]);
    container.querySelectorAll<HTMLButtonElement>(".fn-remove")[0]!.click();
    expect(params().map((p) => p.name)).toEqual(["b"]);
  });

  it("is in the menu of each dimension, and gives the focus to the one that shows", () => {
    unmount();
    const [flat, space] = [document.createElement("div"), document.createElement("div")];
    const menus = [addMenuFor(flat), addMenuFor(space)];
    mountAddMenu(flat, container);
    mountAddMenu(space, container);
    menus[0]!.root.hidden = true;
    unmount = mountParameterList(container, store, { addMenus: menus });
    for (const { root } of menus) root.querySelector<HTMLButtonElement>('[data-add="slider"]')!.click();
    expect(params().map((p) => p.name)).toEqual(["a", "b", "c"]);
    for (let i = 0; i < 3; i++) container.querySelector<HTMLButtonElement>(".fn-remove")!.click();
    expect(document.activeElement).toBe(menus[1]!.button);
  });

  it("cannot be added when all letters are taken", () => {
    const { root, button } = addMenuFor(container);
    mountAddMenu(container);
    const entry = root.querySelector<HTMLButtonElement>('[data-add="slider"]')!;
    button.click();
    expect(entry.disabled).toBe(false);
    for (let i = 0; i < 30; i++) entry.click();
    const count = params().length;
    button.click();
    expect(entry.disabled).toBe(true);
    entry.click();
    expect(params()).toHaveLength(count);
  });

  it("renames, refusing bad or taken names", () => {
    chooseAdd(container, "slider");
    const names = container.querySelectorAll<HTMLInputElement>(".pm-name");
    names[1]!.value = "a";
    names[1]!.dispatchEvent(new Event("change"));
    expect(params()[1]!.name).toBe("b");
    expect(names[1]!.getAttribute("aria-invalid")).toBe("true");
    expect(container.querySelectorAll(".pm-error")[1]!.textContent).toBe("There is already a slider a.");
    names[1]!.value = "x";
    names[1]!.dispatchEvent(new Event("change"));
    expect(params()[1]!.name).toBe("b");
    names[1]!.value = "k";
    names[1]!.dispatchEvent(new Event("change"));
    expect(params()[1]!.name).toBe("k");
  });

  it("changes the range and keeps the value inside", () => {
    const max = container.querySelectorAll<HTMLInputElement>(".pm-range-input")[1]!;
    max.value = "1";
    max.dispatchEvent(new Event("change"));
    expect(params()[0]).toMatchObject({ max: 1, value: 1 });
  });
});
