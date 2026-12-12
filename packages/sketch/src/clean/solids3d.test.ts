import { createProjection, parseScene, type SolidItem } from "@bluegraph/core";
import { describe, expect, it } from "vitest";
import { bodyErrors, darkness, dashPolyline, frontDepth, solidDarkness, solidsOf, splitByDepth, viewSolid, viewSolids } from "./solids3d.js";
import { boxLayout, lightDirection as light3d } from "./render3d.js";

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

describe("corner letters", () => {
  const sceneOf = (items: object[]) => {
    const parsed = parseScene({ dimension: "3d", box: BOX, items });
    if (!parsed.ok) throw new Error(parsed.errors.join());
    return parsed.scene;
  };
  const texts = (scene: ReturnType<typeof sceneOf>) => {
    const box = boxLayout(scene, 440, 380);
    const views = viewSolids(scene, box.projection, light3d(box.projection), box.labels);
    return { box, views };
  };

  it("gives later lettered solids primes, so no two corners share a name", () => {
    const { views } = texts(
      sceneOf([
        { id: "a", kind: "solid", shape: "cube", x: -2, y: -2 },
        { id: "ball", kind: "solid", shape: "sphere", x: 2, y: -2, z: 1 },
        { id: "b", kind: "solid", shape: "pyramid", x: 2, y: 2 },
        { id: "c", kind: "solid", shape: "cone", x: -2, y: 2 },
      ]),
    );
    expect(views.map((v) => v.corners.map((c) => c.text).join(" "))).toEqual(["A B C D E F G H", "", "A' B' C' D' S'", "S''"]);
  });

  it("leaves out the letters of corners hidden behind another solid", () => {
    // A small cube right behind a big one (the viewer is towards +x, +y).
    const { views } = texts(sceneOf([
      { id: "back", kind: "solid", shape: "cube", x: -1, y: -0.5, side: 1 },
      { id: "front", kind: "solid", shape: "cube", x: 1.5, y: 1, side: 4 },
    ]));
    expect(views[0]!.corners).toHaveLength(8);
    expect(views[0]!.labels.length).toBeLessThan(8);
    expect(views[1]!.labels).toHaveLength(8);
  });

  it("keeps letters apart from each other and from the tick numbers", () => {
    const { box, views } = texts(
      sceneOf([
        { id: "cube", kind: "solid", shape: "cube", x: -2, y: -1.5, side: 2.2 },
        { id: "pyr", kind: "solid", shape: "pyramid", x: 2.2, y: -1.5, side: 2.4, height: 3.5 },
        { id: "prism", kind: "solid", shape: "prism", x: 0, y: 2.6, side: 2, height: 3 },
      ]),
    );
    const letters = views.flatMap((v) => v.labels);
    // The back corner of the prism hides behind the cube.
    expect(letters.length).toBeGreaterThanOrEqual(8 + 5 + 5);
    const all = [...letters, ...box.labels];
    for (const a of letters) {
      for (const b of all) {
        if (a === b) continue;
        const apart = Math.max(b.x - (a.x + a.w), a.x - (b.x + b.w), b.y - (a.y + a.size), a.y - (b.y + b.size));
        expect(apart, `${a.text} and ${b.text}`).toBeGreaterThan(0);
      }
    }
  });

  it("finds the front of a solid on the screen", () => {
    const view = viewSolid(solid("cube", { side: 2, z: 3 }), p, light3d(p));
    const middle = p.project(0, 0, 4);
    const front = frontDepth(view.body, middle[0], middle[1]);
    expect(front).not.toBeNull();
    expect(front!).toBeGreaterThan(middle[2]);
    expect(frontDepth(view.body, 2, 2)).toBeNull();
  });
});

describe("solids of revolution", () => {
  const sceneOf = (items: object[], camera = { azimuth: -60, elevation: 25, zoom: 1 }) => {
    const parsed = parseScene({ dimension: "3d", box: { xMin: -4, xMax: 4, yMin: -4, yMax: 4, zMin: -4, zMax: 4 }, camera, items });
    if (!parsed.ok) throw new Error(parsed.errors.join());
    return parsed.scene;
  };
  const viewOf = (scene: ReturnType<typeof sceneOf>) => {
    const q = createProjection(scene.box, scene.camera, 400, 400);
    return { q, views: viewSolids(scene, q, light3d(q)) };
  };

  it("are not convex, carry the generating curve and the axis, and have no letters", () => {
    const { views } = viewOf(sceneOf([{ id: "v", kind: "revolution", expr: "2 + sin(1.5x)", from: "-3", to: "3" }]));
    const [view] = views;
    expect(view!.convex).toBe(false);
    expect(view!.marks.map((m) => m.kind)).toEqual(["curve", "axis"]);
    expect(view!.labels).toEqual([]);
    // Two outlines along the solid.
    expect(view!.silhouettes.length).toBeGreaterThanOrEqual(2);
  });

  it("hide the axis inside themselves, but not where it sticks out at the near end", () => {
    const { views } = viewOf(sceneOf([{ id: "v", kind: "revolution", expr: "2", from: "-2", to: "2" }]));
    const axis = views[0]!.marks.find((m) => m.kind === "axis")!;
    const runs = splitByDepth(views[0]!.body, axis.points);
    expect(runs.some((r) => !r.visible)).toBe(true);
    // The viewer is on the +x side: the end beyond x = 2 is seen.
    expect(runs.at(-1)!.visible).toBe(true);
  });

  it("hide part of themselves: the inner rim of a ring around the y-axis is dashed", () => {
    const { views } = viewOf(sceneOf([{ id: "v", kind: "revolution", expr: "2", from: "1", to: "3", axis: "y" }], { azimuth: 30, elevation: 25, zoom: 1 }));
    const view = views[0]!;
    // Four rims: inner and outer, at both ends; parts of the inner ones are behind the outer wall.
    expect(view.runs.some((r) => !r.visible)).toBe(true);
    expect(view.runs.some((r) => r.visible)).toBe(true);
  });

  it("leave out one whose texts cannot be read, and report it", () => {
    const scene = sceneOf([
      { id: "bad", kind: "revolution", expr: "2*(x" },
      { id: "good", kind: "revolution", expr: "1" },
    ]);
    expect(viewOf(scene).views.map((v) => v.item.id)).toEqual(["good"]);
    expect(bodyErrors(scene).map((e) => e.id)).toEqual(["bad"]);
    expect(solidsOf(scene).map((s) => s.id)).toEqual(["bad", "good"]);
  });
});
