import { parseScene, type Item, type Scene, type SceneInput } from "@bluegraph/core";
import { describe, expect, it } from "vitest";
import { conicSummary, cutSummary, parametricSummary, pointSummary, polarSummary, rangeText, regionSummary, revolutionSummary, sliceSummary, solidSummary, tangentSummary } from "./summaries.js";

type Inputs = NonNullable<SceneInput["items"]>;

/** The summary of the last item in a scene with `items`. */
function last<T extends Item>(summary: (item: T, scene: Scene) => string, items: Inputs, dimension: "2d" | "3d" = "2d"): string {
  const parsed = parseScene({ dimension, items });
  if (!parsed.ok) throw new Error(parsed.errors.join("\n"));
  return summary(parsed.scene.items.at(-1) as T, parsed.scene).replaceAll("\u00a0", " ");
}

describe("summaries", () => {
  it("of ranges", () => {
    const range = (min?: number | string, max?: number | string) => rangeText("x", min, max).replaceAll("\u00a0", " ");
    expect([range(0, Math.PI), range(-1), range(undefined, "2a"), range()]).toEqual(["0 ≤ x ≤ 3.142", "x ≥ -1", "x ≤ 2a", ""]);
  });

  it("of shadings", () => {
    const f = { id: "sine", kind: "function", expr: "sin(x)" } as const;
    expect(last(regionSummary, [f, { id: "r", kind: "region", shape: "between", fId: "sine", domain: { min: 0, max: 2 } }])).toBe("sine to x-axis, 0 ≤ x ≤ 2");
    expect(last(regionSummary, [f, { id: "r", kind: "region", shape: "between", f: "x^2", gId: "gone" }])).toBe("x^2 to gone (missing)");
    expect(last(regionSummary, [{ id: "r", kind: "region", shape: "between", f: "" }])).toBe("… to x-axis");
    expect(last(regionSummary, [{ id: "r", kind: "region", shape: "inequality", inequality: "y > 2x" }])).toBe("y > 2x");
  });

  it("of points, tangents and curves", () => {
    expect(last(pointSummary, [{ id: "p", kind: "point", x: "a", y: "2", label: "A" }])).toBe("A (a, 2)");
    expect(last(pointSummary, [{ id: "p", kind: "point", x: "1", y: "" }])).toBe("(1, …)");
    expect(last(tangentSummary, [{ id: "t", kind: "tangent", f: "x^2", at: "1" }])).toBe("x^2 at x = 1");
    expect(last(parametricSummary, [{ id: "c", kind: "parametric", x: "cos(t)", y: "sin(t)", tMin: "0", tMax: "pi" }])).toBe("x = cos(t), y = sin(t), 0 ≤ t ≤ pi");
    // A full turn goes without saying.
    expect(last(polarSummary, [{ id: "c", kind: "polar", r: "3", tMin: "0", tMax: "2*pi" }])).toBe("r = 3");
  });

  it("of solids and sections", () => {
    const cube = { id: "b1", kind: "solid", shape: "cube", side: 4 } as const;
    const cut = { id: "s", kind: "section", shape: "cut", of: "b1", equation: "z = 1" } as const;
    expect(last(solidSummary, [cube], "3d")).toBe("cube, edge 4");
    expect(last(solidSummary, [{ id: "b", kind: "solid", shape: "cuboid", width: 1, depth: 2, height: 3 }], "3d")).toBe("cuboid, 1 × 2 × 3");
    expect(last(cutSummary, [cube, cut], "3d")).toBe("cube, z = 1");
    expect(last(cutSummary, [cube, { ...cube, id: "b2" }, cut], "3d")).toBe("b1, z = 1");
    expect(last(cutSummary, [cut], "3d")).toBe("b1 (missing), z = 1");
    const surface = { id: "s1", kind: "surface", expr: "x" } as const;
    const slice = { id: "s", kind: "section", shape: "slice", of: "s1", at: "0, 1" } as const;
    expect(last(sliceSummary, [surface, slice], "3d")).toBe("z = 0, 1");
    expect(last(sliceSummary, [surface, { ...surface, id: "s2" }, slice], "3d")).toBe("s1, z = 0, 1");
    expect(last(revolutionSummary, [{ id: "r", kind: "revolution", expr: "x", from: "0", to: "2", axis: "y" }], "3d")).toBe("y = x, 0 ≤ x ≤ 2, around the y-axis");
    expect(last(conicSummary, [{ id: "c", kind: "section", shape: "conic", tilt: 30 }], "3d")).toBe("tilt 30°, distance 1.5");
  });
});
