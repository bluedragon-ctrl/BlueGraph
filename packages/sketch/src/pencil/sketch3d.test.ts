import { createScene, parseScene, type Scene, type SceneInput } from "@bluegraph/core";
import { describe, expect, it } from "vitest";
import { sketchScene } from "./sketch.js";

function sceneOf(input: SceneInput): Scene {
  const parsed = parseScene({ dimension: "3d", box: { xMin: -3, xMax: 3, yMin: -3, yMax: 3, zMin: -4, zMax: 4 }, ...input });
  if (!parsed.ok) throw new Error(parsed.errors.join("\n"));
  return parsed.scene;
}

const SIZE = { width: 360, height: 300 };
const saddle = { id: "s", kind: "surface" as const, expr: "x^2 - y^2" };

describe("3D pencil sketch", () => {
  it("draws the box and its numbers even without a surface", () => {
    const drawing = sketchScene(createScene("3d"), SIZE);
    expect(drawing.strokes.length).toBeGreaterThan(20);
    expect(drawing.errors).toEqual([]);
  });

  it("is deterministic and changes with the seed", () => {
    const scene = sceneOf({ items: [saddle] });
    const a = sketchScene(scene, SIZE);
    expect(sketchScene(scene, SIZE).strokes).toEqual(a.strokes);
    expect(sketchScene({ ...scene, seed: scene.seed + 1 }, SIZE).strokes).not.toEqual(a.strokes);
  });

  it("hides the back of the box where a surface is in front, and adds contour lines and tone", () => {
    const empty = sketchScene(sceneOf({ items: [] }), SIZE);
    const withSurface = sketchScene(sceneOf({ items: [saddle] }), SIZE);
    expect(withSurface.strokes.length).toBeGreaterThan(empty.strokes.length + 20);
    const colour = withSurface.strokes.filter((s) => s.color === "#1f5fbf");
    expect(colour.length).toBeGreaterThan(30);
  });

  it("shades with one layer, crossing layers or a smudged tone", () => {
    const count = (style: "hatch" | "crosshatch" | "smudge") => sketchScene(sceneOf({ items: [{ ...saddle, style }] }), SIZE).strokes.filter((s) => s.color === "#1f5fbf");
    const hatch = count("hatch");
    const cross = count("crosshatch");
    const smudge = count("smudge");
    expect(cross.length).toBeGreaterThan(hatch.length);
    // Smudge strokes are wide and soft.
    expect(Math.max(...smudge.map((s) => s.width))).toBeGreaterThan(8);
    expect(Math.max(...hatch.map((s) => s.width))).toBeLessThan(4);
  });

  it("reports a surface that cannot be read and keeps the rest", () => {
    const drawing = sketchScene(sceneOf({ items: [{ id: "bad", kind: "surface", expr: "x*" }, saddle] }), SIZE);
    expect(drawing.errors.map((e) => e.id)).toEqual(["bad"]);
    expect(drawing.strokes.some((s) => s.color === "#1f5fbf")).toBe(true);
  });

  it("scales strokes to the pixel ratio", () => {
    const scene = sceneOf({ items: [saddle] });
    const drawing = sketchScene(scene, { ...SIZE, pixelRatio: 2 });
    expect([drawing.width, drawing.height]).toEqual([720, 600]);
  });
});
