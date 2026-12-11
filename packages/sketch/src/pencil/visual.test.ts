/**
 * Visual regression for the pencil look: the same scene at three neatness
 * levels on squared paper, and one on plain paper on a high-density screen.
 * References are in __fixtures__/visual/pencil-*.png (see test-utils/visual.ts).
 *
 * After an intended change to the look, regenerate the references with
 *   npm run test:visual:update -w @bluegraph/sketch
 * and look at the new PNGs before committing them.
 */
import { parseScene, type Scene, type SceneInput } from "@bluegraph/core";
import { createBrushRenderer, type CanvasFactory, type Context2DLike } from "@bluegraph/pencil";
import { createCanvas, type Canvas } from "@napi-rs/canvas";
import { describe, it } from "vitest";
import { expectMatchesReference } from "../test-utils/visual.js";
import { renderPencil } from "./render.js";

const factory = ((w: number, h: number) => createCanvas(w, h)) as unknown as CanvasFactory;

interface Case {
  name: string;
  width: number;
  height: number;
  pixelRatio?: number;
  scene: SceneInput;
}

const ITEMS: SceneInput["items"] = [
  { id: "parabola", kind: "function", expr: "x^2 - 3", color: "#1f5fbf" },
  { id: "sine", kind: "function", expr: "2 sin(x)", color: "#c0392b" },
  { id: "hyperbola", kind: "function", expr: "1/x", color: "#2e8b57" },
];
const VIEW = { xMin: -6, xMax: 6, yMin: -4, yMax: 4 };

const CASES: Case[] = [
  // Neatness: ruler-precise, the app's default, loose sketch.
  { name: "pencil-neat", width: 360, height: 240, scene: { view: VIEW, neatness: 1, items: ITEMS } },
  { name: "pencil-default", width: 360, height: 240, scene: { view: VIEW, neatness: 0.7, items: ITEMS } },
  { name: "pencil-sketchy", width: 360, height: 240, scene: { view: VIEW, neatness: 0, items: ITEMS } },
  // Plain paper, no grid, a domain gap and breaks, twice the pixels.
  {
    name: "pencil-plain-2x",
    width: 200,
    height: 140,
    pixelRatio: 2,
    scene: {
      view: { xMin: -1, xMax: 9, yMin: -3.5, yMax: 3.5 },
      paper: "plain",
      grid: false,
      neatness: 0.5,
      items: [
        { id: "ln", kind: "function", expr: "ln(x)", color: "#7d3c98" },
        { id: "tan", kind: "function", expr: "tan(x)", color: "#d35400" },
      ],
    },
  },
];

function sceneOf(input: SceneInput): Scene {
  const parsed = parseScene(input);
  if (!parsed.ok) throw new Error(parsed.errors.join("\n"));
  return parsed.scene;
}

function render(c: Case): Canvas {
  const pr = c.pixelRatio ?? 1;
  const canvas = createCanvas(c.width * pr, c.height * pr);
  const ctx = canvas.getContext("2d") as unknown as Context2DLike;
  renderPencil(ctx, sceneOf(c.scene), { width: c.width, height: c.height, pixelRatio: pr, factory, renderer: createBrushRenderer(factory) });
  return canvas;
}

describe("pencil look visual regression", () => {
  for (const c of CASES) {
    it(c.name, async () => {
      await expectMatchesReference(c.name, render(c), "npm run test:visual:update -w @bluegraph/sketch");
    });
  }
});
