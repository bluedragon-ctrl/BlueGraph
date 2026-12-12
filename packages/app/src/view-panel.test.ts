// @vitest-environment happy-dom
import { createScene } from "@bluegraph/core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Look } from "./graph.js";
import { setGrid } from "./scene-edit.js";
import { SceneStore } from "./store.js";
import { mountViewPanel, type ViewPanel } from "./view-panel.js";

let container: HTMLElement;
let store: SceneStore;
let panel: ViewPanel;
const onLookChange = vi.fn<(look: Look) => void>();

const q = <T extends HTMLElement>(selector: string) => container.querySelector<T>(selector)!;
const lookButton = (look: Look) => q<HTMLButtonElement>(`[data-look="${look}"]`);

beforeEach(() => {
  container = document.createElement("div");
  document.body.append(container);
  store = new SceneStore(createScene());
  vi.clearAllMocks();
  panel = mountViewPanel(container, store, { look: "pencil", onLookChange });
});

afterEach(() => {
  panel.destroy();
  container.remove();
});

describe("view panel", () => {
  it("is folded at the start", () => {
    expect(q<HTMLDetailsElement>(".view-panel").open).toBe(false);
    expect(q("summary").textContent).toBe("View");
  });

  it("switches the look", () => {
    expect(lookButton("pencil").getAttribute("aria-checked")).toBe("true");
    lookButton("clean").click();
    lookButton("clean").click();
    expect(onLookChange).toHaveBeenCalledTimes(1);
    expect(onLookChange).toHaveBeenCalledWith("clean");
    expect(lookButton("clean").getAttribute("aria-checked")).toBe("true");
    expect(lookButton("pencil").getAttribute("aria-checked")).toBe("false");
  });

  it("switches the grid off and on, in 2D and 3D", () => {
    const grid = q<HTMLInputElement>(".look-grid");
    for (const dimension of ["2d", "3d"] as const) {
      store.set(createScene(dimension));
      expect(grid.checked).toBe(true);
      grid.click();
      expect(store.scene.grid).toBe(false);
      grid.click();
      expect(store.scene.grid).toBe(true);
    }
    store.update((s) => setGrid(s, false));
    expect(grid.checked).toBe(false);
  });
});
