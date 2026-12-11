import { createScene } from "@bluegraph/core";
import { describe, expect, it } from "vitest";
import { DEFAULT_SIDE, MAX_SIDE, imageSize, imageSize3D, renderScene } from "./render.js";

describe("imageSize", () => {
  it("follows the view's shape so both axes have the same scale", () => {
    expect(imageSize({ xMin: -10, xMax: 10, yMin: -5, yMax: 5 })).toEqual({ width: DEFAULT_SIDE, height: DEFAULT_SIDE / 2 });
    expect(imageSize({ xMin: 0, xMax: 2, yMin: 0, yMax: 4 })).toEqual({ width: DEFAULT_SIDE / 2, height: DEFAULT_SIDE });
    expect(imageSize({ xMin: 0, xMax: 3, yMin: 0, yMax: 2 }, 300)).toEqual({ width: 300, height: 200 });
    expect(imageSize({ xMin: 0, xMax: 3, yMin: 0, yMax: 2 }, undefined, 100)).toEqual({ width: 150, height: 120 });
  });

  it("limits very wide or tall views and huge sizes", () => {
    expect(imageSize({ xMin: 0, xMax: 100, yMin: 0, yMax: 1 })).toEqual({ width: DEFAULT_SIDE, height: DEFAULT_SIDE / 2.5 });
    expect(imageSize({ xMin: 0, xMax: 1, yMin: 0, yMax: 1 }, 1e6, 1)).toEqual({ width: MAX_SIDE, height: 120 });
  });
});

describe("renderScene", () => {
  it("renders both looks at the asked scale", () => {
    const scene = { ...createScene(), items: [{ id: "f", kind: "function" as const, expr: "x^2", color: "#1f5fbf", visible: true }] };
    for (const look of ["clean", "pencil"] as const) {
      const image = renderScene(scene, { look, width: 200, height: 140, scale: 2 });
      expect([image.width, image.height]).toEqual([400, 280]);
      expect(image.png.subarray(1, 4).toString()).toBe("PNG");
      expect(image.errors).toEqual([]);
    }
  });

  it("draws 3D scenes in pencil or clean, 720 × 600 by default", () => {
    const scene = { ...createScene("3d"), items: [{ id: "s", kind: "surface" as const, expr: "x*y/5", color: "#1f5fbf", style: "crosshatch" as const, visible: true }] };
    const image = renderScene(scene);
    expect([image.width, image.height, image.look]).toEqual([720, 600, "pencil"]);
    expect(renderScene(scene, { look: "clean" }).look).toBe("clean");
    expect(imageSize3D(300)).toEqual({ width: 300, height: 250 });
  });
});
