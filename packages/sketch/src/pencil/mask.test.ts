import type { Vec2 } from "@bluegraph/core";
import { describe, expect, it } from "vitest";
import { polygonBounds, polygonCoverage } from "./mask.js";

describe("polygonCoverage", () => {
  it("covers whole pixels inside, parts at the edges", () => {
    const rect: Vec2[] = [
      [1, 1],
      [3.5, 1],
      [3.5, 3],
      [1, 3],
    ];
    const bounds = polygonBounds([rect], 10, 10)!;
    expect(bounds).toEqual({ x: 1, y: 1, width: 3, height: 2 });
    const c = [...polygonCoverage([rect], bounds)].map((v) => Math.round(v * 100) / 100);
    expect(c).toEqual([1, 1, 0.5, 1, 1, 0.5]);
  });

  it("sums to the area of a triangle", () => {
    const triangle: Vec2[] = [
      [0, 0],
      [20, 0],
      [0, 20],
    ];
    const c = polygonCoverage([triangle], { x: 0, y: 0, width: 20, height: 20 });
    expect(c.reduce((s, v) => s + v, 0)).toBeCloseTo(200, 0);
  });

  it("is limited to the canvas", () => {
    expect(polygonBounds([[[-5, -5], [-1, -5], [-1, -1]]], 10, 10)).toBeNull();
    expect(polygonBounds([[[-5, -5], [50, -5], [50, 50]]], 10, 10)).toEqual({ x: 0, y: 0, width: 10, height: 10 });
  });
});
