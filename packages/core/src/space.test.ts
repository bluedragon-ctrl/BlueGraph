import { describe, expect, it } from "vitest";
import { itemErrors, newSurface } from "./edit.js";
import { isParameterName } from "./expression.js";
import { createScene, parseScene, type Box, type SurfaceItem } from "./scene.js";
import { compileSurface, createProjection, dot, orbitCamera, sampleSurface, surfaceGeometry, surfacePatches, zoomCamera } from "./space.js";

const BOX: Box = { xMin: -5, xMax: 5, yMin: -5, yMax: 5, zMin: -5, zMax: 5 };
const surface = (expr: string): SurfaceItem => ({ id: "s1", kind: "surface", expr, color: "#1f5fbf", style: "crosshatch", visible: true });

describe("3D scenes", () => {
  it("fill in the box and the camera", () => {
    const scene = createScene("3d");
    expect(scene.dimension).toBe("3d");
    expect(scene.box).toEqual(BOX);
    expect(scene.camera).toEqual({ azimuth: 30, elevation: 25, zoom: 1 });
  });

  it("accept surfaces and parameters, but no 2D items", () => {
    const ok = parseScene({ dimension: "3d", items: [{ id: "a", kind: "parameter", name: "a" }, { id: "s1", kind: "surface", expr: "a*x*y" }] });
    expect(ok.ok).toBe(true);
    const wrong = parseScene({ dimension: "3d", items: [{ id: "f1", kind: "function", expr: "x^2" }] });
    expect(wrong).toEqual({ ok: false, errors: [expect.stringMatching(/^items\.0\.kind: A function belongs to a 2D graph/)] });
  });

  it("reject surfaces in a 2D scene", () => {
    const r = parseScene({ items: [{ id: "s1", kind: "surface", expr: "x*y" }] });
    expect(r).toEqual({ ok: false, errors: [expect.stringMatching(/A surface belongs to a 3D graph/)] });
  });

  it("check the box ranges and the camera limits", () => {
    expect(parseScene({ dimension: "3d", box: { ...BOX, zMin: 5, zMax: 1 } }).ok).toBe(false);
    expect(parseScene({ dimension: "3d", camera: { elevation: 95 } }).ok).toBe(false);
    expect(parseScene({ dimension: "3d", camera: { zoom: 0 } }).ok).toBe(false);
  });
});

describe("surface expressions", () => {
  it("compile in x and y, with or without z =", () => {
    for (const text of ["x^2 - y^2", "z = x^2 - y^2", "f(x, y) = x^2 - y^2"]) {
      const c = compileSurface(text);
      expect(c.ok).toBe(true);
      if (c.ok) expect(c.f(3, 2)).toBe(5);
    }
  });

  it("use parameters, and report unknown names", () => {
    const c = compileSurface("a x y", { a: 2 });
    expect(c.ok && c.f(2, 3)).toBe(12);
    expect(itemErrors(surface("x + q"), {})).toEqual([{ field: "expr", source: "x + q", error: expect.objectContaining({ message: expect.stringContaining("q") }) }]);
    expect(itemErrors(surface(""))[0]?.error.message).toMatch(/expression in x and y/);
  });

  it("keep z as an axis, not a parameter name", () => {
    expect(isParameterName("z")).toBe(false);
  });

  it("new surfaces get the next id and pencil", () => {
    const scene = createScene("3d");
    expect(newSurface(scene, { expr: "x*y" })).toEqual({ id: "s1", kind: "surface", expr: "x*y", color: "#1f5fbf", style: "crosshatch", visible: true });
  });
});

describe("projection", () => {
  it("shows x towards the viewer on the lower left, y to the right and z up", () => {
    const p = createProjection(BOX, { azimuth: 30, elevation: 25, zoom: 1 }, 400, 300);
    const o = p.project(0, 0, 0);
    expect(o[0]).toBeCloseTo(200);
    expect(o[1]).toBeCloseTo(150);
    const x = p.project(5, 0, 0);
    expect(x[0]).toBeLessThan(o[0]);
    expect(x[1]).toBeGreaterThan(o[1]);
    expect(x[2]).toBeGreaterThan(0);
    expect(p.project(0, 5, 0)[0]).toBeGreaterThan(o[0]);
    expect(p.project(0, 0, 5)[1]).toBeLessThan(o[1]);
  });

  it("has orthonormal view axes", () => {
    const p = createProjection(BOX, { azimuth: -70, elevation: 60, zoom: 2 }, 300, 300);
    for (const [a, b] of [[p.right, p.up], [p.up, p.toViewer], [p.right, p.toViewer]] as const) expect(dot(a, b)).toBeCloseTo(0);
    for (const v of [p.right, p.up, p.toViewer]) expect(dot(v, v)).toBeCloseTo(1);
  });

  it("draws the box as a cube and scales with zoom", () => {
    const flat = { ...BOX, zMin: -1, zMax: 1 };
    const p = createProjection(flat, { azimuth: 0, elevation: 0, zoom: 1 }, 400, 400);
    const q = createProjection(flat, { azimuth: 0, elevation: 0, zoom: 2 }, 400, 400);
    // Seen from the front: y across, z up, both sides equally long.
    const width = p.project(0, 5, 0)[0] - p.project(0, -5, 0)[0];
    const height = p.project(0, 0, -1)[1] - p.project(0, 0, 1)[1];
    expect(width).toBeCloseTo(height);
    expect(q.project(0, 5, 0)[0] - q.project(0, -5, 0)[0]).toBeCloseTo(2 * width);
  });
});

describe("camera", () => {
  it("orbits, stopping at the poles and wrapping the azimuth", () => {
    expect(orbitCamera({ azimuth: 170, elevation: 80, zoom: 1 }, 20, 30)).toEqual({ azimuth: -170, elevation: 90, zoom: 1 });
    expect(orbitCamera({ azimuth: -170, elevation: -80, zoom: 1 }, -20, -30)).toEqual({ azimuth: 170, elevation: -90, zoom: 1 });
  });

  it("zooms within its limits", () => {
    expect(zoomCamera({ azimuth: 0, elevation: 0, zoom: 1 }, 2).zoom).toBe(2);
    expect(zoomCamera({ azimuth: 0, elevation: 0, zoom: 6 }, 2).zoom).toBe(8);
    expect(zoomCamera({ azimuth: 0, elevation: 0, zoom: 0.3 }, 0.5).zoom).toBe(0.25);
    expect(zoomCamera({ azimuth: 0, elevation: 0, zoom: 1 }, NaN).zoom).toBe(1);
  });
});

describe("surface sampling", () => {
  it("samples the box's x and y ranges", () => {
    const grid = sampleSurface((x, y) => x + y, BOX, 4);
    expect([...grid.xs]).toEqual([-5, -2.5, 0, 2.5, 5]);
    expect(grid.zs[0]).toBe(-10);
    expect(grid.zs[24]).toBe(10);
  });

  it("leaves out cells where the surface is undefined", () => {
    const grid = sampleSurface((x, y) => Math.sqrt(16 - x * x - y * y), BOX, 10);
    const patches = surfacePatches(grid, BOX);
    expect(patches.length).toBeGreaterThan(0);
    expect(patches.length).toBeLessThan(100);
    for (const patch of patches) for (const [x, y] of patch) expect(x * x + y * y).toBeLessThanOrEqual(16 + 1e-9);
  });

  it("keeps the defined part of cells at the edge of the domain when it can evaluate there", () => {
    const f = (x: number, y: number) => Math.sqrt(16 - x * x - y * y);
    const grid = sampleSurface(f, BOX, 10);
    const coarse = surfacePatches(grid, BOX);
    const fine = surfacePatches(grid, BOX, f);
    expect(fine.length).toBeGreaterThan(coarse.length);
    // The rim reaches out to radius 4, where the hemisphere meets the floor.
    const radii = fine.flat().map(([x, y]) => Math.hypot(x, y));
    expect(Math.max(...radii)).toBeGreaterThan(3.99);
    expect(Math.max(...radii)).toBeLessThanOrEqual(4);
  });

  it("cuts cells at the top and bottom of the box", () => {
    const box = { ...BOX, zMin: 0, zMax: 10 };
    const grid = sampleSurface((x, y) => x * x + y * y - 5, box, 20);
    const patches = surfacePatches(grid, box);
    const zs = patches.flat().map((p) => p[2]);
    expect(Math.min(...zs)).toBeGreaterThanOrEqual(0);
    expect(Math.max(...zs)).toBeLessThanOrEqual(10);
    expect(zs).toContain(0);
    expect(zs).toContain(10);
    // A cut cell has more corners than four, or fewer.
    expect(patches.some((p) => p.length !== 4)).toBe(true);
  });

  it("gives the geometry of an item, or its error", () => {
    const ok = surfaceGeometry(surface("x*y/5"), BOX, {}, 8);
    expect(ok.ok && ok.patches.length).toBe(64);
    const bad = surfaceGeometry(surface("x*"), BOX);
    expect(bad.ok).toBe(false);
  });
});
