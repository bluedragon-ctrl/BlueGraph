import { describe, expect, it } from "vitest";
import { createViewTransform, equalAspectView, panView, zoomView } from "./view.js";

const view = { xMin: -10, xMax: 10, yMin: -5, yMax: 5 };

describe("view transform", () => {
  it("maps corners and the origin, with y pointing up", () => {
    const t = createViewTransform(view, 800, 400);
    expect(t.toScreen(-10, 5)).toEqual([0, 0]);
    expect(t.toScreen(10, -5)).toEqual([800, 400]);
    expect(t.toScreen(0, 0)).toEqual([400, 200]);
    expect(t.toScreen(0, 1)[1]).toBeLessThan(200);
    expect(t.scaleX).toBe(40);
    expect(t.scaleY).toBe(40);
  });

  it("round-trips world → screen → world", () => {
    const t = createViewTransform({ xMin: -3.3, xMax: 7.1, yMin: 0.5, yMax: 2 }, 640, 480);
    for (const [x, y] of [[0, 1], [-3.3, 2], [5.5, 0.75]] as const) {
      const [px, py] = t.toScreen(x, y);
      const [wx, wy] = t.toWorld(px, py);
      expect(wx).toBeCloseTo(x, 12);
      expect(wy).toBeCloseTo(y, 12);
    }
  });

  it("rejects empty views and sizes", () => {
    expect(() => createViewTransform({ ...view, xMax: -10 }, 100, 100)).toThrow(RangeError);
    expect(() => createViewTransform(view, 0, 100)).toThrow(RangeError);
  });

  it("pans and zooms around a fixed point", () => {
    expect(panView(view, 1, -2)).toEqual({ xMin: -9, xMax: 11, yMin: -7, yMax: 3 });
    const z = zoomView(view, [2, 1], 2);
    expect(z).toEqual({ xMin: -4, xMax: 6, yMin: -2, yMax: 3 });
    // The zoom centre stays at the same screen position.
    const before = createViewTransform(view, 800, 400).toScreen(2, 1);
    const after = createViewTransform(z, 800, 400).toScreen(2, 1);
    expect(after[0]).toBeCloseTo(before[0], 9);
    expect(after[1]).toBeCloseTo(before[1], 9);
  });

  it("widens a view to equal units on both axes", () => {
    const v = equalAspectView({ xMin: -1, xMax: 1, yMin: -1, yMax: 1 }, 400, 200);
    expect(v).toEqual({ xMin: -2, xMax: 2, yMin: -1, yMax: 1 });
    const t = createViewTransform(v, 400, 200);
    expect(t.scaleX).toBeCloseTo(t.scaleY, 12);
  });
});
