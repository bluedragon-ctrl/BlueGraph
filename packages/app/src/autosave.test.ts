// @vitest-environment happy-dom
import { createScene } from "@bluegraph/core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AUTOSAVE_KEY, loadSaved, startAutosave } from "./autosave.js";
import { example3dScene, exampleScene } from "./example.js";
import { setGrid, setView } from "./scene-edit.js";
import { SceneStore } from "./store.js";

let data: Map<string, string>;
let storage: { getItem(k: string): string | null; setItem: ReturnType<typeof vi.fn<(k: string, v: string) => void>> };
let store: SceneStore;
let stop: () => void;

beforeEach(() => {
  vi.useFakeTimers();
  data = new Map();
  storage = { getItem: (k) => data.get(k) ?? null, setItem: vi.fn((k: string, v: string) => void data.set(k, v)) };
  store = new SceneStore(exampleScene());
  stop = startAutosave(store, { storage, saved: null, size: () => ({ width: 800, height: 600 }) });
});
afterEach(() => {
  stop();
  vi.useRealTimers();
});

describe("autosave", () => {
  it("saves the scene of each dimension and loads them again", () => {
    store.update((s) => setGrid(s, !s.grid));
    const flat = store.scene;
    store.set(example3dScene());
    vi.advanceTimersByTime(300);
    expect(loadSaved(storage)).toEqual({ dimension: "3d", scenes: { "2d": flat, "3d": example3dScene() }, size: { width: 800, height: 600 } });
  });

  it("keeps saving while changes never pause", () => {
    for (let i = 0; i < 50; i++) {
      store.update((s) => setGrid(s, !s.grid));
      vi.advanceTimersByTime(16);
    }
    expect(storage.setItem).toHaveBeenCalledTimes(2);
  });

  it("does not save the start scene that was only fitted to the screen", () => {
    store.update((s) => setView(s, { xMin: -1, xMax: 1, yMin: -1, yMax: 1 }), { origin: "fit", join: true });
    vi.advanceTimersByTime(300);
    expect(data.size).toBe(0);
  });

  it("saves at once when the page is left", () => {
    store.update((s) => setGrid(s, !s.grid));
    window.dispatchEvent(new Event("pagehide"));
    expect(loadSaved(storage)?.scenes["2d"]).toEqual(store.scene);
  });

  it("ignores broken data and a storage that fails", () => {
    expect(loadSaved(null)).toBeNull();
    for (const text of ["{", "[]", '"x"', JSON.stringify({ dimension: "2d", scenes: { "2d": { view: 1 } } })]) {
      data.set(AUTOSAVE_KEY, text);
      expect(loadSaved(storage)).toBeNull();
    }
    data.set(AUTOSAVE_KEY, JSON.stringify({ dimension: "3d", scenes: { "2d": createScene() } }));
    expect(loadSaved(storage)).toBeNull();
    storage.setItem.mockImplementation(() => {
      throw new Error("full");
    });
    store.update((s) => setGrid(s, !s.grid));
    expect(() => vi.advanceTimersByTime(300)).not.toThrow();
  });
});
