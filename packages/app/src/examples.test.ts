// @vitest-environment happy-dom
import { createScene, itemErrors, sceneParams } from "@bluegraph/core";
import { describe, expect, it, vi } from "vitest";
import { mountExamplesPicker } from "./examples-picker.js";
import { EXAMPLES, exampleToScene } from "./examples.js";
import { SceneStore } from "./store.js";

describe("teaching graphs", () => {
  it.each(EXAMPLES.map((e) => [e.id, e] as const))("%s is a scene without expression errors", (_, example) => {
    const scene = exampleToScene(example, createScene());
    const params = sceneParams(scene);
    expect(scene.items.flatMap((item) => itemErrors(item, params, scene.items))).toEqual([]);
  });

  it("have ids of their own", () => {
    expect(new Set(EXAMPLES.map((e) => e.id)).size).toBe(EXAMPLES.length);
  });

  it("are loaded from the menu, keeping paper and neatness", () => {
    const store = new SceneStore({ ...createScene(), paper: "plain", neatness: 0.2, seed: 7 });
    const onLoadFlat = vi.fn();
    const container = document.createElement("div");
    mountExamplesPicker(container, store, { onLoadFlat });
    const select = container.querySelector("select")!;
    const choose = (id: string) => {
      select.value = id;
      select.dispatchEvent(new Event("change"));
    };
    choose("quadratic");
    expect(store.scene).toMatchObject({ dimension: "2d", paper: "plain", neatness: 0.2, seed: 7 });
    expect(store.scene.items.some((i) => i.kind === "function" && i.expr === "a*(x - d)^2 + k")).toBe(true);
    expect(onLoadFlat).toHaveBeenCalledTimes(1);
    expect(select.value).toBe("");
    const note = container.querySelector<HTMLElement>(".examples-note")!;
    expect(note.textContent).toMatch(/vertex/);
    choose("saddle");
    expect(store.scene.dimension).toBe("3d");
    expect(note.hidden).toBe(false);
    expect(onLoadFlat).toHaveBeenCalledTimes(1);
  });
});
