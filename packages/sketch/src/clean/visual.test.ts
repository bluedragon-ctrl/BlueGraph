/**
 * Visual regression for the clean renderer: renders a fixed set of scenes and
 * compares them with the reference PNGs in __fixtures__/visual/ (see
 * test-utils/visual.ts).
 *
 * Text uses the built-in stroke font, so no system fonts are involved.
 *
 * After an intended change to the look, regenerate the references with
 *   npm run test:visual:update -w @bluegraph/sketch
 * and look at the new PNGs before committing them.
 */
import { parseScene, type Scene, type SceneInput } from "@bluegraph/core";
import type { VectorContext2DLike } from "@bluegraph/pencil";
import { createCanvas, type Canvas } from "@napi-rs/canvas";
import { describe, expect, it } from "vitest";
import { expectMatchesReference } from "../test-utils/visual.js";
import { renderClean } from "./render.js";

interface Case {
  name: string;
  width: number;
  height: number;
  pixelRatio?: number;
  scene: SceneInput;
}

const EXAMPLE_ITEMS: SceneInput["items"] = [
  { id: "parabola", kind: "function", expr: "x^2 - 3", color: "#1f5fbf" },
  { id: "sine", kind: "function", expr: "2 sin(x)", color: "#c0392b" },
  { id: "hyperbola", kind: "function", expr: "1/x", color: "#2e8b57" },
];

const CASES: Case[] = [
  // The clean styles of 3D things: smooth, wire frame, see-through and coloured by height.
  {
    name: "3d-styles",
    width: 480,
    height: 400,
    scene: {
      dimension: "3d",
      box: { xMin: -5, xMax: 5, yMin: -5, yMax: 5, zMin: -5, zMax: 5 },
      items: [
        { id: "waves", kind: "surface", expr: "sin(x) * cos(y) - 3", clean: "height" },
        { id: "glass", kind: "solid", shape: "cube", x: -2.4, y: -2.4, side: 2.4, color: "#1f5fbf", clean: "transparent" },
        { id: "wire", kind: "solid", shape: "sphere", x: 2.4, y: -2.4, z: 1, radius: 1.6, color: "#c0392b", clean: "wireframe" },
        { id: "smooth", kind: "solid", shape: "pyramid", x: -2.4, y: 2.4, side: 2.4, height: 3.5, color: "#7d3c98", clean: "smooth" },
        { id: "tall", kind: "solid", shape: "cylinder", x: 2.4, y: 2.4, radius: 1.1, height: 4, clean: "height" },
      ],
    },
  },
  // The app's example scene, one unit equally long on both axes.
  { name: "example", width: 400, height: 280, scene: { items: EXAMPLE_ITEMS } },
  // A high-density screen: lines snapped to device pixels, everything twice as large.
  { name: "example-2x", width: 200, height: 140, pixelRatio: 2, scene: { view: { xMin: -5, xMax: 5, yMin: -3.5, yMax: 3.5 }, items: EXAMPLE_ITEMS } },
  // The origin is out of view: the axes are pinned to the left and bottom edges.
  {
    name: "pinned-axes",
    width: 320,
    height: 220,
    scene: { view: { xMin: 2, xMax: 12, yMin: 1, yMax: 8 }, items: [{ id: "root", kind: "function", expr: "2 sqrt(x)", color: "#8e44ad" }] },
  },
  // Small ranges need decimals; unequal scales give different steps on x and y.
  {
    name: "decimals",
    width: 320,
    height: 220,
    scene: {
      view: { xMin: -0.3, xMax: 1.1, yMin: -0.02, yMax: 0.07 },
      items: [{ id: "cubic", kind: "function", expr: "0.2 x^3 - 0.1x^2", color: "#d35400" }],
    },
  },
  // No grid, no axes; tan has breaks, ln a domain gap, a domain limit, a hidden item, an invalid one.
  {
    name: "breaks-no-grid",
    width: 320,
    height: 220,
    scene: {
      grid: false,
      axes: false,
      items: [
        { id: "tan", kind: "function", expr: "tan(x)", color: "#1f5fbf" },
        { id: "ln", kind: "function", expr: "ln(x)", color: "#c0392b", domain: { max: 6 } },
        { id: "hidden", kind: "function", expr: "x", color: "#000000", visible: false },
        { id: "broken", kind: "function", expr: "2*(x", color: "#000000" },
      ],
    },
  },
  // Shading: hatching under a curve, cross-hatching between two graphs, smudged tone above a dashed (strict) boundary.
  {
    name: "shading",
    width: 360,
    height: 260,
    scene: {
      view: { xMin: -5, xMax: 5, yMin: -3, yMax: 4 },
      items: [
        { id: "smudge", kind: "region", shape: "inequality", inequality: "y > x + 2.5", style: "smudge", color: "#7d3c98" },
        { id: "cross", kind: "region", shape: "inequality", inequality: "x^2/2 - 2 < y <= 1", style: "crosshatch", color: "#d35400", tone: 0.3 },
        { id: "under", kind: "region", shape: "between", f: "sin(x)", domain: { min: 2, max: 5 }, color: "#1f5fbf" },
        { id: "sine", kind: "function", expr: "sin(x)", color: "#1f5fbf" },
        { id: "broken", kind: "region", shape: "between", f: "x", g: "2*(", color: "#000000" },
      ],
    },
  },
  // 3D: a saddle with a parameter, cut by the top and bottom of the box; grid on the back walls.
  {
    name: "surface",
    width: 360,
    height: 300,
    scene: {
      dimension: "3d",
      box: { xMin: -3, xMax: 3, yMin: -3, yMax: 3, zMin: -4, zMax: 4 },
      items: [
        { id: "a", kind: "parameter", name: "a", value: 0.6 },
        { id: "saddle", kind: "surface", expr: "a*(x^2 - y^2)", color: "#1f5fbf" },
        { id: "broken", kind: "surface", expr: "x*", color: "#000000" },
      ],
    },
  },
  // 3D from below and turned, on a dense screen: the underside is paler; a hemisphere leaves out the undefined cells.
  {
    name: "surface-below-2x",
    width: 220,
    height: 180,
    pixelRatio: 2,
    scene: {
      dimension: "3d",
      box: { xMin: -2, xMax: 2, yMin: -2, yMax: 2, zMin: -1, zMax: 2 },
      camera: { azimuth: -120, elevation: -20 },
      items: [{ id: "dome", kind: "surface", expr: "sqrt(3 - x^2 - y^2)", color: "#c0392b" }],
    },
  },
  // 3D seen almost along the x-axis: the x numbers run upright on the left, so the z numbers move to the right edge.
  {
    name: "surface-along-x",
    width: 300,
    height: 260,
    scene: {
      dimension: "3d",
      box: { xMin: -5, xMax: 5, yMin: -5, yMax: 5, zMin: -2, zMax: 4 },
      camera: { azimuth: -2, elevation: 25 },
      grid: false,
      items: [{ id: "bowl", kind: "surface", expr: "4 - (x^2 + y^2)/4", color: "#2e8b57" }],
    },
  },
  // Solids: the faces towards the viewer, hidden edges dashed, outlines of the round ones, letters at the corners.
  {
    name: "solids",
    width: 440,
    height: 380,
    scene: {
      dimension: "3d",
      box: { xMin: -4, xMax: 4, yMin: -4, yMax: 4, zMin: 0, zMax: 8 },
      items: [
        { id: "cube", kind: "solid", shape: "cube", x: -2.4, y: -2.4, side: 2, color: "#1f5fbf" },
        { id: "pyr", kind: "solid", shape: "pyramid", x: 2.2, y: -2.4, side: 2.4, height: 3.5, color: "#c0392b" },
        { id: "cyl", kind: "solid", shape: "cylinder", x: 2.4, y: 2.4, radius: 1, height: 3, color: "#7d3c98" },
        { id: "cone", kind: "solid", shape: "cone", x: -2.4, y: 2.4, radius: 1.2, height: 3.5, color: "#2e8b57" },
        { id: "ball", kind: "solid", shape: "sphere", x: 0, y: 0, z: 1.3, radius: 1.3, color: "#d68910" },
      ],
    },
  },
  // A surface meeting solids: where it goes into the sphere and past the cylinder is decided by the solids' fronts, not by mean depths.
  {
    name: "surface-solids",
    width: 400,
    height: 340,
    scene: {
      dimension: "3d",
      box: { xMin: -4, xMax: 4, yMin: -4, yMax: 4, zMin: 0, zMax: 8 },
      camera: { azimuth: 50, elevation: 20, zoom: 1 },
      items: [
        { id: "wave", kind: "surface", expr: "3 + sin(x)*cos(y)", color: "#2e8b57" },
        { id: "ball", kind: "solid", shape: "sphere", x: 0, y: 0, z: 3, radius: 2, color: "#c0392b" },
        { id: "cyl", kind: "solid", shape: "cylinder", x: 2.5, y: -2.5, radius: 1, height: 6, color: "#7d3c98" },
      ],
    },
  },
  {
    name: "solids-cut",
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
  // A solid of revolution around the x-axis seen from the side: outlines along it, the generating curve behind (dashed), the axis dash-dot where it sticks out.
  {
    name: "revolution-x",
    width: 360,
    height: 320,
    scene: {
      dimension: "3d",
      box: { xMin: -1, xMax: 5, yMin: -3, yMax: 3, zMin: -3, zMax: 3 },
      camera: { azimuth: -60, elevation: 25, zoom: 1 },
      items: [{ id: "para", kind: "revolution", expr: "sqrt(x)", from: "0", to: "4", color: "#1f5fbf" }],
    },
  },
  // Around the y-axis: a ring with a bowl inside, cut by the top of the box (a flat ring-shaped cap), the inner rims hidden; the generating curve on the inside.
  {
    name: "revolution-y-cut",
    width: 360,
    height: 320,
    scene: {
      dimension: "3d",
      box: { xMin: -4, xMax: 4, yMin: -1, yMax: 4, zMin: -4, zMax: 4 },
      camera: { azimuth: 25, elevation: 30, zoom: 1 },
      items: [{ id: "bowl", kind: "revolution", expr: "x^2/2", from: "1", to: "3", axis: "y", color: "#2e8b57" }],
    },
  },
  // A cube cut by a plane across its long diagonal: a regular hexagon, shaded through the cube as if it were glass, dashed on the faces at the back; a pyramid cut through three marked points.
  {
    name: "section-cut",
    width: 400,
    height: 320,
    scene: {
      dimension: "3d",
      box: { xMin: -2.5, xMax: 2.5, yMin: -2.5, yMax: 2.5, zMin: 0, zMax: 5 },
      items: [
        { id: "cube", kind: "solid", shape: "cube", x: 0, y: -1.2, side: 2, color: "#1f5fbf" },
        { id: "hex", kind: "section", shape: "cut", of: "cube", equation: "x + y + z = -0.2", color: "#c0392b" },
        { id: "pyr", kind: "solid", shape: "pyramid", x: 0, y: 1.3, side: 2.2, height: 3.5, color: "#2e8b57" },
        { id: "tri", kind: "section", shape: "cut", of: "pyr", points: [[1.1, 0.2, 0], [-1.1, 2.4, 0], [0, 1.3, 3.5]], color: "#d35400" },
      ],
    },
  },
  // Slices of a saddle: the trace at x = 1 with its plane, contour lines at z = -2, 0, 2 without planes.
  {
    name: "section-slice",
    width: 360,
    height: 320,
    scene: {
      dimension: "3d",
      box: { xMin: -3, xMax: 3, yMin: -3, yMax: 3, zMin: -3, zMax: 3 },
      items: [
        { id: "saddle", kind: "surface", expr: "(x^2 - y^2)/2", color: "#1f5fbf" },
        { id: "trace", kind: "section", shape: "slice", of: "saddle", axis: "x", at: "1.5", color: "#c0392b" },
        { id: "levels", kind: "section", shape: "slice", of: "saddle", axis: "z", at: "-2, -1, 0, 1, 2", plane: false, color: "#2e8b57" },
      ],
    },
  },
  // A double cone cut by a tilted plane: an ellipse on the cone (dashed at the back), the plane translucent, the ellipse in 2D beside it.
  {
    name: "section-conic",
    width: 480,
    height: 400,
    scene: {
      dimension: "3d",
      items: [{ id: "ellipse", kind: "section", shape: "conic", tilt: 35, distance: 2, color: "#c0392b" }],
    },
  },
];

function sceneOf(input: SceneInput): Scene {
  const parsed = parseScene(input);
  if (!parsed.ok) throw new Error(parsed.errors.join("\n"));
  return parsed.scene;
}

function render(c: Case): { canvas: Canvas; errors: string[] } {
  const pr = c.pixelRatio ?? 1;
  const canvas = createCanvas(c.width * pr, c.height * pr);
  const ctx = canvas.getContext("2d") as unknown as VectorContext2DLike;
  const result = renderClean(ctx, sceneOf(c.scene), { width: c.width, height: c.height, pixelRatio: pr });
  return { canvas, errors: result.errors.map((e) => e.id) };
}

describe("clean renderer visual regression", () => {
  it("reports invalid expressions of visible items only", () => {
    expect(render(CASES.find((c) => c.name === "breaks-no-grid")!).errors).toEqual(["broken"]);
    expect(render(CASES.find((c) => c.name === "shading")!).errors).toEqual(["broken"]);
    expect(render(CASES.find((c) => c.name === "surface")!).errors).toEqual(["broken"]);
    const missing = { ...CASES.find((c) => c.name === "section-cut")!, scene: { dimension: "3d" as const, items: [{ id: "lost", kind: "section" as const, shape: "cut" as const, of: "nothing", equation: "z = 1" }] } };
    expect(render(missing).errors).toEqual(["lost"]);
  });

  for (const c of CASES) {
    it(c.name, async () => {
      await expectMatchesReference(c.name, render(c).canvas, "npm run test:visual:update -w @bluegraph/sketch");
    });
  }
});
