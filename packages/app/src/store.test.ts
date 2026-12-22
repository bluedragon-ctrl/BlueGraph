import { addItem, createScene, newFunction, newParameter, removeItem, updateItem, type Scene } from "@bluegraph/core";
import { beforeEach, describe, expect, it } from "vitest";
import { setGrid, setNeatness, setView } from "./scene-edit.js";
import { MAX_STEPS, MERGE_MS, SceneStore, type Change } from "./store.js";

let time: number;
let store: SceneStore;
let start: Scene;

beforeEach(() => {
  time = 0;
  let scene = createScene();
  scene = addItem(scene, newParameter(scene, { name: "a" }));
  scene = addItem(scene, newFunction(scene, { id: "f", expr: "x" }));
  start = scene;
  store = new SceneStore(scene, () => time);
});

const slide = (value: number, wait = 16) => {
  time += wait;
  store.update((s) => updateItem(s, s.items[0]!.id, { value }));
};
const pan = (x: number) => store.update((s) => setView(s, { xMin: x, xMax: x + 1, yMin: 0, yMax: 1 }));

/** Undoes everything and returns how many steps there were. */
function steps(): number {
  let n = 0;
  for (; store.canUndo; n++) store.undo();
  return n;
}

describe("undo and redo", () => {
  it("goes back and forward through the steps, and a new edit drops what was undone", () => {
    store.update((s) => removeItem(s, "f"));
    const removed = store.scene;
    store.update((s) => setGrid(s, !s.grid));
    store.undo();
    expect(store.scene).toBe(removed);
    store.undo();
    expect(store.scene).toBe(start);
    expect(store.canUndo).toBe(false);
    store.undo();
    expect(store.scene).toBe(start);
    store.redo();
    expect(store.scene).toBe(removed);
    store.update((s) => setNeatness(s, 0.1));
    expect(store.canRedo).toBe(false);
  });

  it("makes one step of a drag, however long it pauses, and a new one of the next drag", () => {
    store.hold(true);
    for (const v of [1.1, 1.2, 1.3]) slide(v, MERGE_MS * 2);
    store.hold(false);
    store.hold(true);
    slide(2);
    store.hold(false);
    expect(steps()).toBe(2);
    expect(store.scene).toBe(start);
  });

  it("makes one step of quick changes to one thing, but not of changes to different things", () => {
    for (const expr of ["x+", "x+1"]) store.update((s) => updateItem(s, "f", { expr }));
    slide(2);
    time += MERGE_MS;
    slide(3);
    expect(steps()).toBe(3);
  });

  it("never merges adding, removing and on/off switches", () => {
    store.update((s) => addItem(s, newFunction(s)));
    store.update((s) => addItem(s, newFunction(s)));
    store.update((s) => updateItem(s, "f", { visible: false }));
    store.update((s) => updateItem(s, "f", { visible: true }));
    expect(steps()).toBe(4);
  });

  it("does not merge a change into a step that was undone", () => {
    slide(2);
    store.undo();
    slide(3);
    expect(steps()).toBe(1);
    expect(store.scene).toBe(start);
  });

  it("groups the changes inside step()", () => {
    store.step(() => {
      store.update((s) => removeItem(s, "f"));
      pan(3);
    });
    pan(4);
    expect(steps()).toBe(2);
  });

  it("joined changes are no steps and keep redo", () => {
    slide(2);
    store.undo();
    store.update((s) => setView(s, { xMin: 0, xMax: 1, yMin: 0, yMax: 1 }), { origin: "fit", join: true });
    expect(store.canUndo).toBe(false);
    expect(store.canRedo).toBe(true);
  });

  it("every edit of Claude is a step of its own, in order with the student's", () => {
    pan(1);
    const mine = store.scene;
    store.set(setNeatness(mine, 0.1), { origin: "live" });
    store.set(setNeatness(mine, 0.2), { origin: "live" });
    pan(2);
    store.undo();
    store.undo();
    store.undo();
    expect(store.scene).toBe(mine);
  });

  it("undoTo takes back a step with everything after it, and redo brings it back", () => {
    const changes: Change[] = [];
    store.subscribe((_s, _p, change) => changes.push(change));
    store.update((s) => removeItem(s, "f"), { notice: "gone" });
    const { step } = changes[0]!;
    pan(1);
    const last = store.scene;
    store.undoTo(step!);
    expect(store.scene).toBe(start);
    expect(store.hasStep(step!)).toBe(false);
    expect(changes.map((c) => c.origin)).toEqual(["edit", "edit", "undo"]);
    store.redo();
    store.redo();
    expect(store.scene).toBe(last);
  });

  it("forgets the oldest steps", () => {
    for (let i = 0; i < MAX_STEPS + 5; i++) store.update((s) => setGrid(s, !s.grid));
    expect(steps()).toBe(MAX_STEPS);
  });
});
