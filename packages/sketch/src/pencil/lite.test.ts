/**
 * The lite pencil painter: same strokes as the pencil renderer, plain paths.
 * Reference images are in __fixtures__/visual/lite-*.png (see
 * test-utils/visual.ts); regenerate them with
 *   npm run test:visual:update -w @bluegraph/sketch
 */
import { parseScene, type Scene, type SceneInput } from "@bluegraph/core";
import type { CanvasFactory } from "@bluegraph/pencil";
import { createCanvas, type Canvas } from "@napi-rs/canvas";
import { describe, expect, it } from "vitest";
import { expectMatchesReference } from "../test-utils/visual.js";
import { paintLite, renderLite, type LiteContext2DLike } from "./lite.js";
import { sketchScene } from "./sketch.js";

const factory = ((w: number, h: number) => createCanvas(w, h)) as unknown as CanvasFactory;

function sceneOf(input: SceneInput): Scene {
  const parsed = parseScene(input);
  if (!parsed.ok) throw new Error(parsed.errors.join("\n"));
  return parsed.scene;
}

const REGIONS: SceneInput = {
  view: { xMin: -6, xMax: 6, yMin: -4, yMax: 4 },
  items: [
    { id: "f", kind: "function", expr: "x^2/4 - 2", color: "#1f5fbf" },
    { id: "between", kind: "region", shape: "between", f: "x^2", g: "x + 2", domain: { min: -1, max: 2 }, style: "crosshatch", color: "#d35400" },
    { id: "above", kind: "region", shape: "inequality", inequality: "y > x/2 + 1", style: "smudge", color: "#7d3c98", tone: 0.6 },
    { id: "below", kind: "region", shape: "inequality", inequality: "y <= -x^2/2 - 1", style: "hatch", angle: -45, color: "#117a8b" },
  ],
};

const SOLIDS: SceneInput = {
  dimension: "3d",
  box: { xMin: -4, xMax: 4, yMin: -4, yMax: 4, zMin: 0, zMax: 8 },
  items: [
    { id: "cyl", kind: "solid", shape: "cylinder", x: -2.2, y: -1.5, radius: 1, height: 3, color: "#1f5fbf" },
    { id: "cone", kind: "solid", shape: "cone", x: 2.2, y: -1.5, radius: 1.2, height: 3.5, color: "#c0392b" },
    { id: "ball", kind: "solid", shape: "sphere", x: 0, y: 2.4, z: 1.5, radius: 1.5, color: "#2e8b57", style: "smudge" },
  ],
};

function render(input: SceneInput, width: number, height: number, pixelRatio = 1): Canvas {
  const canvas = createCanvas(width * pixelRatio, height * pixelRatio);
  renderLite(canvas.getContext("2d") as unknown as LiteContext2DLike, sceneOf(input), { width, height, pixelRatio, factory });
  return canvas;
}

describe("paintLite", () => {
  it("paints every stroke of the drawing over the paper", () => {
    const scene = sceneOf({ view: { xMin: -1, xMax: 1, yMin: -1, yMax: 1 }, grid: false, paper: "plain", items: [{ id: "f", kind: "function", expr: "0.5", color: "#c0392b" }] });
    const drawing = sketchScene(scene, { width: 100, height: 100 });
    const canvas = createCanvas(100, 100);
    paintLite(canvas.getContext("2d") as unknown as LiteContext2DLike, drawing);
    const ctx = canvas.getContext("2d");
    // Corner: bare paper. On y = 0.5 (a quarter down): red graphite.
    const paper = ctx.getImageData(2, 2, 1, 1).data;
    expect([...paper.slice(0, 3)]).toEqual([0xfb, 0xf9, 0xf3]);
    let reddest = 0;
    for (let y = 18; y < 32; y++) {
      const [r, g] = ctx.getImageData(70, y, 1, 1).data;
      reddest = Math.max(reddest, r! - g!);
    }
    expect(reddest).toBeGreaterThan(60);
  });

  it("is deterministic, grain included", () => {
    const a = render(REGIONS, 160, 120).toBuffer("image/png");
    const b = render(REGIONS, 160, 120).toBuffer("image/png");
    expect(a.equals(b)).toBe(true);
  });

  it("keeps clipped strokes (smudged tone) inside their region", () => {
    const scene = sceneOf({
      view: { xMin: -2, xMax: 2, yMin: -2, yMax: 2 },
      grid: false,
      axes: false,
      paper: "plain",
      items: [{ id: "r", kind: "region", shape: "inequality", inequality: "y > 0", style: "smudge", color: "#7d3c98" }],
    });
    const drawing = sketchScene(scene, { width: 100, height: 100 });
    expect(drawing.clips.length).toBeGreaterThan(0);
    const canvas = createCanvas(100, 100);
    paintLite(canvas.getContext("2d") as unknown as LiteContext2DLike, drawing);
    const pixels = canvas.getContext("2d").getImageData(0, 0, 100, 100).data;
    const darkness = (x: number, y: number) => 765 - pixels[(y * 100 + x) * 4]! - pixels[(y * 100 + x) * 4 + 1]! - pixels[(y * 100 + x) * 4 + 2]!;
    const paper = 765 - 0xfb - 0xf9 - 0xf3;
    let above = 0;
    let below = 0;
    for (let x = 10; x < 90; x++) {
      above += darkness(x, 25) - paper;
      below += darkness(x, 80) - paper;
    }
    expect(above).toBeGreaterThan(80 * 20);
    expect(below).toBe(0);
  });
});

describe("lite look visual regression", () => {
  it("lite-regions", async () => {
    await expectMatchesReference("lite-regions", render(REGIONS, 360, 240), "npm run test:visual:update -w @bluegraph/sketch");
  });
  it("lite-solids-2x", async () => {
    await expectMatchesReference("lite-solids-2x", render(SOLIDS, 240, 220, 2), "npm run test:visual:update -w @bluegraph/sketch");
  });
});
