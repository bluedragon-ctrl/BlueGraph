import { createScene, parseScene, type Scene } from "@bluegraph/core";
import { describe, expect, it } from "vitest";
import { setNeatness, setPaper, setView } from "./scene-edit.js";

function valid(scene: Scene): Scene {
  const parsed = parseScene(scene);
  if (!parsed.ok) throw new Error(parsed.errors.join("\n"));
  return parsed.scene;
}

describe("view and look edits", () => {
  it("sets the view without changing the input scene, and keeps it when nothing changes", () => {
    const scene = createScene();
    const copy = structuredClone(scene);
    expect(setView(scene, { xMin: -1, xMax: 1, yMin: -2, yMax: 2 }).view).toEqual({ xMin: -1, xMax: 1, yMin: -2, yMax: 2 });
    expect(scene).toEqual(copy);
    expect(setView(scene, { ...scene.view })).toBe(scene);
  });

  it("refuses unusable views", () => {
    const scene = createScene();
    expect(setView(scene, { xMin: 1, xMax: 0, yMin: 0, yMax: 1 })).toBe(scene);
    expect(setView(scene, { xMin: 0, xMax: 1e-9, yMin: 0, yMax: 1 })).toBe(scene);
    expect(setView(scene, { xMin: 0, xMax: Infinity, yMin: 0, yMax: 1 })).toBe(scene);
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
