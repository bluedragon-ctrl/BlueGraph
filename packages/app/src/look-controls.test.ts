// @vitest-environment happy-dom
import { createScene } from "@bluegraph/core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mountLookControls, type LookControls } from "./look-controls.js";
import { setGrid } from "./scene-edit.js";
import { SceneStore } from "./store.js";

let container: HTMLElement;
let store: SceneStore;
let controls: LookControls;
let finishExport: () => void;
const onExport = vi.fn(() => new Promise<void>((resolve) => (finishExport = resolve)));
const onReplay = vi.fn();

const q = <T extends HTMLElement>(selector: string) => container.querySelector<T>(selector)!;

beforeEach(() => {
  container = document.createElement("div");
  document.body.append(container);
  store = new SceneStore(createScene());
  vi.clearAllMocks();
  controls = mountLookControls(container, store, { look: "pencil", onExport, onReplay });
});

afterEach(() => {
  controls.destroy();
  container.remove();
});

describe("look controls", () => {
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

  it("offers being drawn in the pencil look only", () => {
    const replay = q<HTMLButtonElement>(".look-replay");
    replay.click();
    expect(onReplay).toHaveBeenCalledTimes(1);
    controls.setLook("clean");
    expect(replay.hidden).toBe(true);
    controls.setLook("pencil");
    expect(replay.hidden).toBe(false);
  });

  it("disables Save while saving", async () => {
    const save = q<HTMLButtonElement>(".look-save");
    save.click();
    expect(onExport).toHaveBeenCalledTimes(1);
    expect(save.disabled).toBe(true);
    finishExport();
    await new Promise((r) => setTimeout(r, 0));
    expect(save.disabled).toBe(false);
    expect(save.textContent).toBe("Save PNG");
  });
});
