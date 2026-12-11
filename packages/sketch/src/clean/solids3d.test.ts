import { createProjection, parseScene, type SolidItem } from "@bluegraph/core";
import { describe, expect, it } from "vitest";
import { darkness, dashPolyline, solidDarkness, solidsOf, viewSolid } from "./solids3d.js";
import { lightDirection as light3d } from "./render3d.js";

const solid = (shape: SolidItem["shape"], extra: object = {}): SolidItem => ({ id: "b", kind: "solid", shape, x: 0, y: 0, z: 0, labels: true, color: "#1f5fbf", style: "crosshatch", visible: true, ...extra }) as SolidItem;
const BOX = { xMin: -4, xMax: 4, yMin: -4, yMax: 4, zMin: 0, zMax: 8 };
const p = createProjection(BOX, { azimuth: 30, elevation: 25, zoom: 1 }, 400, 400);

describe("dashPolyline", () => {
  it("cuts a line into dashes and gaps of the given length", () => {
    const dashes = dashPolyline([[0, 0], [100, 0]], 6, 4);
    expect(dashes).toHaveLength(10);
    expect(dashes[0]).toEqual([[0, 0], [6, 0]]);
    expect(dashes[1]![0]).toEqual([10, 0]);
  });

  it("carries the pattern round corners", () => {
    const dashes = dashPolyline([[0, 0], [8, 0], [8, 8]], 6, 4);
    // 6 along x, a 4 gap that ends 2 units into the turn at x = 8, then a dash 6 long that starts at (8, 2).
    expect(dashes[1]![0]).toEqual([8, 2]);
    expect(dashes[1]!.at(-1)).toEqual([8, 8]);
  });

  it("gives nothing for no points and a single dash for a short line", () => {
    expect(dashPolyline([])).toEqual([]);
    expect(dashPolyline([[0, 0], [3, 0]])).toEqual([[[0, 0], [3, 0]]]);
  });
});

describe("viewSolid", () => {
  const light = light3d(p);

  it("sees three faces of a cube and three of its edges hidden", () => {
    const view = viewSolid(solid("cube", { side: 2 }), p, light);
    expect(view.faces.filter((f) => f.facing > 0)).toHaveLength(3);
    expect(view.runs.filter((r) => !r.visible)).toHaveLength(3);
    expect(view.runs.filter((r) => r.visible)).toHaveLength(9);
    expect(view.labels.map((l) => l.text).join("")).toBe("ABCDEFGH");
  });

  it("splits the base circle of a cylinder into a visible and a hidden half, and finds its outline", () => {
    const view = viewSolid(solid("cylinder"), p, light);
    expect(view.runs.some((r) => r.visible)).toBe(true);
    expect(view.runs.some((r) => !r.visible)).toBe(true);
    expect(view.silhouettes).toHaveLength(2);
  });

  it("lights a solid from outside only: a place turned away from the light is dark", () => {
    const l = light;
    const away = [-l[0], -l[1], -l[2]] as const;
    expect(solidDarkness(l, l)).toBe(0);
    expect(solidDarkness(away, l)).toBeCloseTo(0.95);
    // A surface has two sides: the other side faces the light.
    expect(darkness(away, l)).toBe(0);
  });

  it("puts the darkest seen part of a sphere on the side away from the light (lower right)", () => {
    const view = viewSolid(solid("sphere", { z: 3, radius: 2 }), p, light);
    const seen = view.faces.filter((f) => f.facing > 0);
    const mean = (f: (typeof seen)[number]) => f.darkness.reduce((a, b) => a + b, 0) / f.darkness.length;
    const centre = (f: (typeof seen)[number]) => [f.points.reduce((s, q) => s + q[0], 0) / f.points.length, f.points.reduce((s, q) => s + q[1], 0) / f.points.length];
    const darkest = seen.reduce((a, b) => (mean(b) > mean(a) ? b : a));
    const brightest = seen.reduce((a, b) => (mean(b) < mean(a) ? b : a));
    const [dx, dy] = centre(darkest);
    const [bx, by] = centre(brightest);
    expect(dx).toBeGreaterThan(bx);
    expect(dy).toBeGreaterThan(by);
    expect(mean(darkest)).toBeGreaterThan(0.85);
  });

  it("gives a nearer solid a larger depth", () => {
    // x points towards the viewer at the default camera.
    expect(viewSolid(solid("cube", { x: 2 }), p, light).depth).toBeGreaterThan(viewSolid(solid("cube", { x: -2 }), p, light).depth);
  });

  it("lists only visible solids", () => {
    const scene = parseScene({ dimension: "3d", items: [{ id: "a", kind: "solid", shape: "cube" }, { id: "b", kind: "solid", shape: "cone", visible: false }] });
    if (!scene.ok) throw new Error("scene");
    expect(solidsOf(scene.scene).map((s) => s.id)).toEqual(["a"]);
  });
});
