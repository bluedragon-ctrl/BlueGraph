import { createScene, parseScene, type Scene } from "@bluegraph/core";
import { describe, expect, it } from "vitest";
import { PENCIL_COLORS, addFunction, nextItemId, removeItem, setNeatness, setPaper, setView, updateItem } from "./scene-edit.js";

function valid(scene: Scene): Scene {
  const parsed = parseScene(scene);
  if (!parsed.ok) throw new Error(parsed.errors.join("\n"));
  return parsed.scene;
}

describe("scene edits", () => {
  it("adds functions with fresh ids and colours", () => {
    let scene = createScene();
    const ids: string[] = [];
    for (let i = 0; i < 3; i++) {
      const r = addFunction(scene, "x");
      scene = valid(r.scene);
      ids.push(r.id);
    }
    expect(ids).toEqual(["f1", "f2", "f3"]);
    expect(scene.items.map((i) => i.color)).toEqual(PENCIL_COLORS.slice(0, 3));
  });

  it("reuses a free id and skips used colours", () => {
    let scene = addFunction(addFunction(createScene()).scene).scene; // f1 blue, f2 red
    scene = removeItem(scene, "f1");
    expect(nextItemId(scene)).toBe("f1");
    const r = addFunction(scene);
    expect(r.id).toBe("f1");
    expect(r.scene.items.at(-1)!.color).toBe(PENCIL_COLORS[0]);
  });

  it("does not change the input scene", () => {
    const scene = addFunction(createScene(), "x").scene;
    const copy = structuredClone(scene);
    updateItem(scene, "f1", { expr: "x^2", visible: false });
    removeItem(scene, "f1");
    setView(scene, { xMin: 0, xMax: 1, yMin: 0, yMax: 1 });
    expect(scene).toEqual(copy);
  });

  it("returns the same scene when nothing changes", () => {
    const scene = addFunction(createScene(), "x").scene;
    expect(updateItem(scene, "f1", { expr: "x" })).toBe(scene);
    expect(updateItem(scene, "nope", { expr: "x^2" })).toBe(scene);
    expect(removeItem(scene, "nope")).toBe(scene);
    expect(setView(scene, { ...scene.view })).toBe(scene);
  });

  it("updates one item", () => {
    const scene = addFunction(addFunction(createScene(), "x").scene, "1").scene;
    const next = updateItem(scene, "f2", { color: "#123456", visible: false });
    valid(next);
    expect(next.items[1]).toMatchObject({ id: "f2", expr: "1", color: "#123456", visible: false });
    expect(next.items[0]).toBe(scene.items[0]);
  });

  it("refuses unusable views", () => {
    const scene = createScene();
    expect(setView(scene, { xMin: 1, xMax: 0, yMin: 0, yMax: 1 })).toBe(scene);
    expect(setView(scene, { xMin: 0, xMax: 1e-9, yMin: 0, yMax: 1 })).toBe(scene);
    expect(setView(scene, { xMin: 0, xMax: Infinity, yMin: 0, yMax: 1 })).toBe(scene);
    expect(setView(scene, { xMin: -1, xMax: 1, yMin: -2, yMax: 2 }).view).toEqual({ xMin: -1, xMax: 1, yMin: -2, yMax: 2 });
  });

  it("sets neatness (clamped) and paper", () => {
    const scene = createScene();
    expect(setNeatness(scene, 0.3).neatness).toBe(0.3);
    expect(setNeatness(scene, 2).neatness).toBe(1);
    expect(setNeatness(scene, -1).neatness).toBe(0);
    expect(setNeatness(scene, Number.NaN)).toBe(scene);
    expect(setNeatness(scene, scene.neatness)).toBe(scene);
    expect(valid(setPaper(scene, "plain")).paper).toBe("plain");
    expect(setPaper(scene, scene.paper)).toBe(scene);
  });
});
