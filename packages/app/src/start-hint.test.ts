// @vitest-environment happy-dom
import { addItem, createScene, newParameter, removeItem } from "@bluegraph/core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { addMenuFor } from "./add-menu.js";
import { mountFunctionList } from "./function-list.js";
import { mountStartHint } from "./start-hint.js";
import { SceneStore } from "./store.js";

let container: HTMLElement;
let store: SceneStore;
let unmount: (() => void)[];
const onExamples = vi.fn();
const hint = () => container.querySelector<HTMLElement>(".start-hint")!;
const buttons = () => [...hint().querySelectorAll("button")];

beforeEach(() => {
  container = document.createElement("div");
  document.body.append(container);
  store = new SceneStore(createScene());
  onExamples.mockClear();
  unmount = [mountFunctionList(container, store), mountStartHint(container, store, { onType: () => addMenuFor(container).run("function"), onExamples })];
});
afterEach(() => {
  for (const f of unmount) f();
  container.remove();
});

describe("start hint", () => {
  it("shows on an empty graph, also when it has only sliders", () => {
    expect(hint().hidden).toBe(false);
    expect(hint().textContent).toBe("Type a function, or pick an example");
    store.update((s) => addItem(s, newParameter(s)));
    expect(hint().hidden).toBe(false);
    store.set(createScene("3d"));
    expect(hint().textContent).toBe("Type a surface, or pick an example");
  });

  it("adds a function to type in, and comes back when it is removed", () => {
    buttons()[0]!.click();
    expect(hint().hidden).toBe(true);
    expect(document.activeElement).toBe(container.querySelector(".fn-expr"));
    store.update((s) => removeItem(s, s.items[0]!.id));
    expect(hint().hidden).toBe(false);
  });

  it("leads to the examples", () => {
    buttons()[1]!.click();
    expect(onExamples).toHaveBeenCalledTimes(1);
  });
});
