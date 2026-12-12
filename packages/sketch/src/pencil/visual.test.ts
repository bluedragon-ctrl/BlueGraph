/**
 * Visual regression for the pencil look: the same scene at three neatness
 * levels on squared paper, one on plain paper on a high-density screen, and
 * one per shading style.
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
  // Annotations: a parameter, a tangent, a point with a label and handwriting.
  {
    name: "pencil-annotations",
    width: 360,
    height: 240,
    scene: {
      view: { xMin: -3, xMax: 3, yMin: -2, yMax: 6 },
      neatness: 0.7,
      items: [
        { id: "a", kind: "parameter", name: "a", value: 1.5 },
        { id: "f1", kind: "function", expr: "a*x^2 - 1", color: "#1f5fbf" },
        { id: "t1", kind: "tangent", f: "a*x^2 - 1", at: "1", color: "#c0392b" },
        { id: "pt1", kind: "point", x: "1", y: "a - 1", label: "P", color: "#2e8b57" },
        { id: "l1", kind: "label", x: -2.8, y: 5.2, text: "y = ax^2 - 1", color: "#38383c" },
      ],
    },
  },
  // Other curve kinds: implicit circle, polar cardioid, parametric Lissajous figure.
  {
    name: "pencil-curves",
    width: 360,
    height: 240,
    scene: {
      view: { xMin: -6, xMax: 6, yMin: -4, yMax: 4 },
      neatness: 0.7,
      items: [
        { id: "c1", kind: "implicit", equation: "x^2 + y^2 = 9", color: "#1f5fbf" },
        { id: "c2", kind: "polar", r: "2 + 2cos(theta)", color: "#c0392b" },
        { id: "c3", kind: "parametric", x: "5sin(2t)", y: "3sin(3t)", color: "#2e8b57" },
      ],
    },
  },
  // Shading: hatching under a curve from x = 1 to 4.
  {
    name: "pencil-hatch",
    width: 300,
    height: 220,
    scene: {
      view: { xMin: -1, xMax: 5.5, yMin: -1, yMax: 4 },
      items: [
        { id: "under", kind: "region", shape: "between", f: "x^2/8 + 1", domain: { min: 1, max: 4 }, color: "#1f5fbf" },
        { id: "curve", kind: "function", expr: "x^2/8 + 1", color: "#1f5fbf" },
      ],
    },
  },
  // Cross-hatching between two graphs from x = -1 to 2, where they cross.
  {
    name: "pencil-crosshatch",
    width: 300,
    height: 220,
    scene: {
      view: { xMin: -2.5, xMax: 3.5, yMin: -1, yMax: 5 },
      neatness: 0.5,
      items: [
        { id: "between", kind: "region", shape: "between", f: "x^2", g: "x + 2", domain: { min: -1, max: 2 }, style: "crosshatch", color: "#d35400" },
        { id: "parabola", kind: "function", expr: "x^2", color: "#1f5fbf" },
        { id: "line", kind: "function", expr: "x + 2", color: "#c0392b" },
      ],
    },
  },
  // Smudged tone for a strict inequality (dashed boundary), hatching for a non-strict one (solid boundary).
  {
    name: "pencil-smudge",
    width: 300,
    height: 220,
    scene: {
      view: { xMin: -4, xMax: 4, yMin: -3, yMax: 3 },
      items: [
        { id: "above", kind: "region", shape: "inequality", inequality: "y > x/2 + 1", style: "smudge", color: "#7d3c98", tone: 0.6 },
        { id: "below", kind: "region", shape: "inequality", inequality: "y <= -x^2/2 - 1", style: "hatch", angle: -45, color: "#117a8b" },
      ],
    },
  },
  // 3D: a saddle (crosshatch where dark), a hemisphere in a loose sketch (one layer of hatching), a bowl with a smudged tone on plain paper.
  {
    name: "pencil-surface",
    width: 420,
    height: 350,
    scene: {
      dimension: "3d",
      neatness: 0.7,
      box: { xMin: -3, xMax: 3, yMin: -3, yMax: 3, zMin: -4, zMax: 4 },
      items: [{ id: "saddle", kind: "surface", expr: "x^2 - y^2", color: "#1f5fbf" }],
    },
  },
  {
    name: "pencil-surface-hatch",
    width: 420,
    height: 350,
    scene: {
      dimension: "3d",
      neatness: 0.2,
      camera: { azimuth: -50, elevation: 35, zoom: 1 },
      box: { xMin: -3, xMax: 3, yMin: -3, yMax: 3, zMin: 0, zMax: 3 },
      items: [{ id: "dome", kind: "surface", expr: "sqrt(9 - x^2 - y^2)", color: "#c0392b", style: "hatch" }],
    },
  },
  {
    name: "pencil-surface-smudge",
    width: 420,
    height: 350,
    scene: {
      dimension: "3d",
      paper: "plain",
      grid: false,
      neatness: 0.9,
      camera: { azimuth: 120, elevation: 20, zoom: 1 },
      box: { xMin: -3, xMax: 3, yMin: -3, yMax: 3, zMin: -1, zMax: 4 },
      items: [
        { id: "bowl", kind: "surface", expr: "(x^2 + y^2)/3 - 1", color: "#2e8b57", style: "smudge" },
        { id: "wave", kind: "surface", expr: "2 + sin(2x)/2", color: "#7d3c98" },
      ],
    },
  },
  // Solids: cube, pyramid and prism with lettered corners, hidden edges dashed; cylinder, cone and sphere with their outlines; a loose cuboid seen from below.
  {
    name: "pencil-solids-polyhedra",
    width: 440,
    height: 380,
    scene: {
      dimension: "3d",
      box: { xMin: -4, xMax: 4, yMin: -4, yMax: 4, zMin: 0, zMax: 8 },
      items: [
        { id: "cube", kind: "solid", shape: "cube", x: -2, y: -1.5, side: 2.2, color: "#1f5fbf" },
        { id: "pyr", kind: "solid", shape: "pyramid", x: 2.2, y: -1.5, side: 2.4, height: 3.5, color: "#c0392b" },
        { id: "prism", kind: "solid", shape: "prism", x: 0, y: 2.6, side: 2, height: 3, color: "#2e8b57" },
      ],
    },
  },
  {
    name: "pencil-solids-round",
    width: 440,
    height: 380,
    scene: {
      dimension: "3d",
      box: { xMin: -4, xMax: 4, yMin: -4, yMax: 4, zMin: 0, zMax: 8 },
      camera: { azimuth: 60, elevation: 30, zoom: 1 },
      items: [
        { id: "cyl", kind: "solid", shape: "cylinder", x: -2.2, y: -1.5, radius: 1, height: 3, color: "#1f5fbf" },
        { id: "cone", kind: "solid", shape: "cone", x: 2.2, y: -1.5, radius: 1.2, height: 3.5, color: "#c0392b" },
        { id: "ball", kind: "solid", shape: "sphere", x: 0, y: 2.4, z: 1.5, radius: 1.5, color: "#2e8b57", style: "smudge" },
      ],
    },
  },
  // Solids cut at the walls of the box: a lid where the cuboid leaves through the top, a flat side and bottom on the sphere.
  {
    name: "pencil-solids-cut",
    width: 360,
    height: 320,
    scene: {
      dimension: "3d",
      box: { xMin: -4, xMax: 4, yMin: -4, yMax: 4, zMin: 0, zMax: 8 },
      items: [
        { id: "tall", kind: "solid", shape: "cuboid", x: -1, y: 0, width: 2, depth: 2, height: 10, color: "#1f5fbf" },
        { id: "ball", kind: "solid", shape: "sphere", x: 3.2, y: 2, z: 1, radius: 1.5, color: "#2e8b57" },
      ],
    },
  },
  {
    name: "pencil-solid-cuboid-below",
    width: 360,
    height: 300,
    scene: {
      dimension: "3d",
      neatness: 0.2,
      paper: "plain",
      grid: false,
      box: { xMin: -4, xMax: 4, yMin: -4, yMax: 4, zMin: -1, zMax: 7 },
      camera: { azimuth: -40, elevation: -25, zoom: 1 },
      items: [{ id: "brick", kind: "solid", shape: "cuboid", width: 4, depth: 2.5, height: 2, z: 2, color: "#7d3c98", style: "hatch" }],
    },
  },
  // A solid of revolution that is not convex: outlines where it turns away, the generating curve (dashed behind it) and the axis.
  {
    name: "pencil-revolution",
    width: 360,
    height: 320,
    scene: {
      dimension: "3d",
      box: { xMin: -4, xMax: 4, yMin: -4, yMax: 4, zMin: -4, zMax: 4 },
      camera: { azimuth: -60, elevation: 25, zoom: 1 },
      items: [{ id: "vase", kind: "revolution", expr: "2 + sin(1.5x)", from: "-3", to: "3", color: "#c0392b" }],
    },
  },
  // A plane cut of a cube: the hexagon hatched across the cube's own hatching, firm on the faces in front, dashed behind.
  {
    name: "pencil-section-cut",
    width: 360,
    height: 320,
    scene: {
      dimension: "3d",
      box: { xMin: -2, xMax: 2, yMin: -2, yMax: 2, zMin: -1, zMax: 3 },
      items: [
        { id: "cube", kind: "solid", shape: "cube", side: 2, color: "#1f5fbf", style: "hatch" },
        { id: "hex", kind: "section", shape: "cut", of: "cube", equation: "x + y + z = 1", color: "#c0392b" },
      ],
    },
  },
  // A hyperbola: the plane cuts both halves of the cone; its outline along a ruler, the curve in 2D beside the picture.
  {
    name: "pencil-conic",
    width: 480,
    height: 400,
    scene: {
      dimension: "3d",
      items: [{ id: "hyperbola", kind: "section", shape: "conic", tilt: 80, distance: 1, color: "#7d3c98" }],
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
