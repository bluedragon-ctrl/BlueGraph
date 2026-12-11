// @vitest-environment happy-dom
import { createScene, parseScene, type Scene } from "@bluegraph/core";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { DimensionMemory, mountDimensionSwitch } from "./dimension-switch.js";
import { SceneStore } from "./store.js";

const fresh = (dimension: "2d" | "3d"): Scene => {
  const r = parseScene(dimension === "3d" ? { dimension, items: [{ id: "s1", kind: "surface", expr: "x*y" }] } : { items: [{ id: "f1", kind: "function", expr: "x" }] });
  if (!r.ok) throw new Error(r.errors.join("\n"));
  return r.scene;
};

describe("DimensionMemory", () => {
  it("starts a dimension fresh, keeping the seed, and brings the last scene back", () => {
    const memory = new DimensionMemory(fresh);
    const flat = { ...createScene(), seed: 9 };
    const space = memory.switchTo(flat, "3d");
    expect(space).toMatchObject({ dimension: "3d", seed: 9, items: [{ id: "s1" }] });
    expect(memory.switchTo(space, "2d")).toBe(flat);
    expect(memory.switchTo(flat, "2d")).toBe(flat);
  });
});

describe("dimension switch", () => {
  let container: HTMLElement;
  let store: SceneStore;
  let unmount: () => void;
  const button = (label: string) => [...container.querySelectorAll<HTMLButtonElement>("button")].find((b) => b.textContent === label)!;

  beforeEach(() => {
    container = document.createElement("div");
    document.body.append(container);
    store = new SceneStore(fresh("2d"));
    unmount = mountDimensionSwitch(container, store, { fresh });
  });

  afterEach(() => {
    unmount();
    container.remove();
  });

  it("switches the scene and shows which dimension it is in", () => {
    const flat = store.scene;
    expect(button("2D").getAttribute("aria-checked")).toBe("true");
    button("3D").click();
    expect(store.scene.dimension).toBe("3d");
    expect(button("3D").getAttribute("aria-checked")).toBe("true");
    button("2D").click();
    expect(store.scene).toBe(flat);
  });

  it("follows a dimension change made elsewhere", () => {
    store.set(createScene("3d"));
    expect(button("3D").getAttribute("aria-checked")).toBe("true");
    expect(button("2D").getAttribute("aria-checked")).toBe("false");
  });
});
