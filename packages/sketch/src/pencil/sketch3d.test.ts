import { createProjection, createScene, parseScene, type Scene, type SceneInput } from "@bluegraph/core";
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

  describe("solids", () => {
    const cube = { id: "c", kind: "solid" as const, shape: "cube" as const, side: 2, color: "#c0392b" };
    const own = (drawing: ReturnType<typeof sketchScene>) => drawing.strokes.filter((s) => s.color === "#c0392b");

    it("outlines a cube, with the hidden edges cut into short dashes", () => {
      const drawing = sketchScene(sceneOf({ items: [{ ...cube, labels: false }] }), SIZE);
      const strokes = own(drawing);
      // Nine visible edges are long strokes; three hidden ones are many dashes.
      expect(strokes.length).toBeGreaterThan(20);
      expect(drawing.errors).toEqual([]);
      const hidden = strokes.filter((s) => s.opacity < 0.8);
      const shown = strokes.filter((s) => s.opacity >= 0.8);
      expect(hidden.length).toBeGreaterThan(6);
      expect(shown.length).toBeGreaterThanOrEqual(9);
    });

    it("writes the corner letters in graphite unless labels are off", () => {
      const graphite = (labels: boolean) => sketchScene(sceneOf({ axes: false, grid: false, items: [{ ...cube, labels }] }), SIZE).strokes.filter((s) => s.color !== "#c0392b").length;
      expect(graphite(true)).toBeGreaterThan(graphite(false) + 8);
    });

    it("draws the outline of round solids and keeps it where the solid is next to nothing", () => {
      for (const shape of ["cylinder", "cone", "sphere"] as const) {
        const drawing = sketchScene(sceneOf({ items: [{ id: "r", kind: "solid", shape, color: "#c0392b" }] }), SIZE);
        expect(own(drawing).length, shape).toBeGreaterThan(5);
      }
    });

    it("hides what is behind a solid, and tones it with the item's colour", () => {
      const without = sketchScene(sceneOf({ items: [] }), SIZE);
      const withSolid = sketchScene(sceneOf({ items: [{ ...cube, shape: "cuboid", width: 6, depth: 6, height: 6 }] }), SIZE);
      expect(withSolid.strokes.length).toBeGreaterThan(without.strokes.length);
      expect(own(withSolid).length).toBeGreaterThan(20);
    });

    it("tones a tall solid all the way down, not only near the top", () => {
      // Hatch lines are laid out from the page origin; the parts before their foot point used to be dropped.
      const box = { xMin: -4, xMax: 4, yMin: -4, yMax: 4, zMin: 0, zMax: 8 };
      const scene = sceneOf({ box, axes: false, grid: false, items: [{ ...cube, shape: "cuboid", width: 2, depth: 2, height: 8, labels: false }] });
      const strokes = own(sketchScene(scene, SIZE));
      const thinnest = Math.min(...strokes.map((s) => s.width));
      const hatch = strokes.filter((s) => s.width === thinnest);
      const p = createProjection(scene.box, scene.camera, SIZE.width, SIZE.height);
      const quarterUp = p.project(1, 1, 2)[1];
      expect(hatch.filter((s) => s.start[1] > quarterUp).length).toBeGreaterThan(5);
    });

    it("is deterministic", () => {
      const scene = sceneOf({ items: [cube, { id: "s", kind: "solid", shape: "sphere", x: 2, color: "#2e8b57" }] });
      expect(sketchScene(scene, SIZE).strokes).toEqual(sketchScene(scene, SIZE).strokes);
    });
  });
});
