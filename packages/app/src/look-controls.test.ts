// @vitest-environment happy-dom
import { createScene } from "@bluegraph/core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Look } from "./graph.js";
import { mountLookControls, neatnessText } from "./look-controls.js";
import { setGrid, setNeatness, setPaper } from "./scene-edit.js";
import { SceneStore } from "./store.js";

let container: HTMLElement;
let store: SceneStore;
let unmount: () => void;
const onLookChange = vi.fn<(look: Look) => void>();
let finishExport: () => void;
const onExport = vi.fn(() => new Promise<void>((resolve) => (finishExport = resolve)));

const q = <T extends HTMLElement>(selector: string) => container.querySelector<T>(selector)!;
const lookButton = (look: Look) => q<HTMLButtonElement>(`[data-look="${look}"]`);

beforeEach(() => {
  container = document.createElement("div");
  document.body.append(container);
  store = new SceneStore(createScene());
  onLookChange.mockClear();
  onExport.mockClear();
  unmount = mountLookControls(container, store, { look: "pencil", onLookChange, onExport });
});

afterEach(() => {
  unmount();
  container.remove();
});

describe("look controls", () => {
  it("keeps the chosen look and the pencil settings in 3D", () => {
    store.set(createScene("3d"));
    expect(lookButton("pencil").getAttribute("aria-checked")).toBe("true");
    expect(lookButton("pencil").disabled).toBe(false);
    expect(q(".look-pencil").hidden).toBe(false);
  });

  it("shows the scene's paper and neatness", () => {
    expect(q<HTMLSelectElement>(".look-paper").value).toBe("squared");
    expect(Number(q<HTMLInputElement>(".look-neatness").value)).toBe(0.7);
    expect(lookButton("pencil").getAttribute("aria-checked")).toBe("true");
    expect(lookButton("clean").getAttribute("aria-checked")).toBe("false");
  });

  it("edits paper and neatness in the scene", () => {
    const paper = q<HTMLSelectElement>(".look-paper");
    paper.value = "plain";
    paper.dispatchEvent(new Event("change"));
    expect(store.scene.paper).toBe("plain");
    const slider = q<HTMLInputElement>(".look-neatness");
    slider.value = "0.25";
    slider.dispatchEvent(new Event("input"));
    expect(store.scene.neatness).toBe(0.25);
    expect(slider.getAttribute("aria-valuetext")).toBe("sketchy");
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

  it("follows changes made elsewhere", () => {
    store.update((s) => setPaper(setNeatness(s, 1), "plain"));
    expect(q<HTMLSelectElement>(".look-paper").value).toBe("plain");
    expect(Number(q<HTMLInputElement>(".look-neatness").value)).toBe(1);
  });

  it("switches the look and hides the pencil settings in the clean look", () => {
    lookButton("clean").click();
    expect(onLookChange).toHaveBeenCalledWith("clean");
    expect(lookButton("clean").getAttribute("aria-checked")).toBe("true");
    expect(q(".look-pencil").hidden).toBe(true);
    lookButton("clean").click();
    expect(onLookChange).toHaveBeenCalledTimes(1);
    lookButton("pencil").click();
    expect(q(".look-pencil").hidden).toBe(false);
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

  it("describes neatness in words", () => {
    expect([0, 0.4, 0.7, 1].map(neatnessText)).toEqual(["sketchy", "hand-drawn", "neat", "ruler-precise"]);
  });
});
