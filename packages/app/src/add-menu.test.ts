// @vitest-environment happy-dom
import { createScene } from "@bluegraph/core";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { mountAddMenu } from "./add-menu.js";
import { mountPointList } from "./annotation-lists.js";
import { mountFunctionList } from "./function-list.js";
import { SceneStore } from "./store.js";

let container: HTMLElement;
let store: SceneStore;
let unmountPoints: () => void;
beforeEach(() => {
  container = document.createElement("div");
  document.body.append(container);
  store = new SceneStore(createScene());
  mountFunctionList(container, store);
  unmountPoints = mountPointList(container, store);
  mountAddMenu(container);
});
afterEach(() => container.remove());

const button = () => container.querySelector<HTMLButtonElement>(".add-button")!;
const popup = () => container.querySelector<HTMLElement>(".add-popup")!;
const entry = (noun: string) => container.querySelector<HTMLButtonElement>(`[data-add="${noun}"]`)!;
const press = (key: string) => document.activeElement!.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true }));

describe("add menu", () => {
  it("is one closed button after the lists, with the entries in groups", () => {
    expect(container.lastElementChild!.className).toBe("add-menu");
    expect(popup().hidden).toBe(true);
    expect(button().getAttribute("aria-expanded")).toBe("false");
    expect([...popup().querySelectorAll("[role=group]")].map((g) => g.getAttribute("aria-label"))).toEqual(["Graphs", "Annotations"]);
    expect(entry("function").textContent).toBe("Functiony = f(x)");
    expect(button().textContent).toBe("+ Add");
    for (const e of popup().querySelectorAll(".add-entry")) expect(e.querySelector(".add-example")!.textContent).not.toBe("");
  });

  it("adds the chosen item, closes and focuses its row", () => {
    button().click();
    expect(popup().hidden).toBe(false);
    expect(document.activeElement).toBe(entry("function"));
    entry("point").click();
    expect(popup().hidden).toBe(true);
    expect(store.scene.items).toMatchObject([{ kind: "point" }]);
    expect(document.activeElement).toBe(container.querySelector("li.an .fn-expr"));
  });

  it("is worked with the keyboard", () => {
    button().focus();
    press("ArrowUp");
    expect(document.activeElement).toBe(entry("point"));
    press("ArrowDown");
    expect(document.activeElement).toBe(entry("function"));
    press("End");
    expect(document.activeElement).toBe(entry("point"));
    press("Escape");
    expect(popup().hidden).toBe(true);
    expect(document.activeElement).toBe(button());
  });

  it("closes on a press outside it", () => {
    button().click();
    document.body.dispatchEvent(new Event("pointerdown", { bubbles: true }));
    expect(popup().hidden).toBe(true);
  });

  it("drops the entry of a detached list", () => {
    unmountPoints();
    expect(entry("point")).toBeNull();
    expect(popup().querySelectorAll("[role=group]")).toHaveLength(1);
  });
});
