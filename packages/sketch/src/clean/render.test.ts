import { createViewTransform } from "@bluegraph/core";
import { describe, expect, it } from "vitest";
import { textWidth } from "./glyphs.js";
import { axisLayout } from "./render.js";

describe("axisLayout", () => {
  it("uses one step on both axes when units are equally long", () => {
    const layout = axisLayout(createViewTransform({ xMin: -10, xMax: 10, yMin: -7, yMax: 7 }, 400, 280));
    expect(layout.xTick.step).toBe(2);
    expect(layout.yTick.step).toBe(2);
    expect(layout.originVisible).toBe(true);
    expect(layout.axisX).toBe(200);
    expect(layout.axisY).toBe(140);
    // A single "0" at the origin, plus the axis names.
    expect(layout.labels.filter((l) => l.text === "0")).toHaveLength(1);
    expect(layout.labels.map((l) => l.text)).toEqual(expect.arrayContaining(["x", "y", "-8", "8", "-6", "6"]));
  });

  it("pins axes whose zero is out of view and drops their names", () => {
    const layout = axisLayout(createViewTransform({ xMin: 2, xMax: 12, yMin: 1, yMax: 8 }, 320, 220));
    expect(layout.xPinned).toBe(true);
    expect(layout.yPinned).toBe(true);
    expect(layout.axisX).toBe(0);
    expect(layout.axisY).toBe(220);
    expect(layout.labels.map((l) => l.text)).not.toContain("x");
    // Every number stays inside the drawing.
    for (const l of layout.labels) {
      expect(l.x).toBeGreaterThanOrEqual(0);
      expect(l.y).toBeGreaterThanOrEqual(0);
      expect(l.y).toBeLessThanOrEqual(220 - 10);
    }
  });

  it("keeps x numbers apart when they are long", () => {
    const layout = axisLayout(createViewTransform({ xMin: 100000, xMax: 100010, yMin: -1, yMax: 1 }, 300, 200));
    const xs = layout.labels.filter((l) => l.y > layout.axisY).sort((a, b) => a.x - b.x);
    expect(xs.length).toBeGreaterThan(1);
    for (let i = 1; i < xs.length; i++) {
      const gap = xs[i]!.x - (xs[i - 1]!.x + textWidth(xs[i - 1]!.text) * 10);
      expect(gap).toBeGreaterThanOrEqual(10);
    }
  });
});
