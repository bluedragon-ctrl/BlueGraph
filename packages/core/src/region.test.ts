import { describe, expect, it } from "vitest";
import { parseScene, type RegionItem } from "./scene.js";
import { regionGeometry, shadeBetween } from "./region.js";
import type { Vec2 } from "./view.js";

const VIEW = { xMin: -5, xMax: 5, yMin: -5, yMax: 5 };
const SIZE = { view: VIEW, width: 500, height: 500 };

/** Area of a simple polygon (shoelace). */
function area(polygon: readonly Vec2[]): number {
  let a = 0;
  for (let i = 0; i < polygon.length; i++) {
    const [x1, y1] = polygon[i]!;
    const [x2, y2] = polygon[(i + 1) % polygon.length]!;
    a += x1 * y2 - x2 * y1;
  }
  return Math.abs(a) / 2;
}

const total = (polygons: Vec2[][]) => polygons.reduce((s, p) => s + area(p), 0);
const xRange = (p: Vec2[]) => [Math.min(...p.map((q) => q[0])), Math.max(...p.map((q) => q[0]))];

function region(input: Record<string, unknown>): RegionItem {
  const parsed = parseScene({ items: [{ id: "r", kind: "region", ...input }] });
  if (!parsed.ok) throw new Error(parsed.errors.join("\n"));
  return parsed.scene.items[0] as RegionItem;
}

function shape(input: Record<string, unknown>, view = VIEW) {
  const g = regionGeometry(region(input), view, 500, 500);
  if (!g.ok) throw new Error(g.error.message);
  return g.region;
}

describe("shadeBetween", () => {
  it("gives the area under x^2 from 0 to 2", () => {
    const polygons = shadeBetween((x) => 0, (x) => x * x, { ...SIZE, domain: { min: 0, max: 2 } });
    expect(polygons).toHaveLength(1);
    expect(total(polygons)).toBeCloseTo(8 / 3, 3);
    const [a, b] = xRange(polygons[0]!);
    // At x = 0 the bounds meet: the polygon comes to a point there.
    expect(a).toBeCloseTo(0, 9);
    expect(b).toBe(2);
  });

  it("ends where the bounds cross, at the crossing", () => {
    // x^2 < y < x + 2 lies between x = -1 and x = 2, with area 4.5.
    const polygons = shadeBetween((x) => x * x, (x) => x + 2, SIZE);
    expect(polygons).toHaveLength(1);
    expect(total(polygons)).toBeCloseTo(4.5, 3);
    const [a, b] = xRange(polygons[0]!);
    expect(a).toBeCloseTo(-1, 6);
    expect(b).toBeCloseTo(2, 6);
  });

  it("splits where the region is interrupted", () => {
    // sin(x) > 0 on (-2pi, -pi) ∪ (0, pi) within [-5, 5]: three pieces (one cut by the view).
    const polygons = shadeBetween((x) => 0, Math.sin, SIZE);
    expect(polygons).toHaveLength(2);
    expect(total(polygons)).toBeCloseTo(2 + (1 + Math.cos(5)), 3);
  });

  it("cuts open bounds off just beyond the view", () => {
    const polygons = shadeBetween((x) => 0, null, SIZE);
    expect(polygons).toHaveLength(1);
    const ys = polygons[0]!.map((p) => p[1]);
    expect(Math.max(...ys)).toBeCloseTo(5.5);
    expect(Math.min(...ys)).toBe(0);
    // Nothing at all when the region lies above the view.
    expect(shadeBetween((x) => 10, null, SIZE)).toEqual([]);
  });

  it("stops at domain gaps", () => {
    // Under sqrt(x): starts at x = 0.
    const polygons = shadeBetween((x) => 0, Math.sqrt, SIZE);
    expect(polygons).toHaveLength(1);
    expect(xRange(polygons[0]!)[0]).toBeCloseTo(0, 6);
    expect(total(polygons)).toBeCloseTo((2 / 3) * 5 ** 1.5, 2);
  });

  it("is never joined across a break", () => {
    const g = shape({ shape: "inequality", inequality: "y > 1/x" });
    // Left of 0: everything above 1/x (from the bottom margin); right of 0: above 1/x.
    expect(g.polygons.length).toBe(2);
    for (const p of g.polygons) {
      const [a, b] = xRange(p);
      expect(a >= 0 || b <= 0).toBe(true);
    }
  });

  it("returns nothing for an empty x-range", () => {
    expect(shadeBetween(null, null, { ...SIZE, domain: { min: 6, max: 8 } })).toEqual([]);
  });
});

describe("regionGeometry", () => {
  it("shades between two graphs whichever is on top", () => {
    const a = shape({ shape: "between", f: "x^2", g: "x + 2" });
    const b = shape({ shape: "between", f: "x + 2", g: "x^2" });
    expect(total(a.polygons)).toBeCloseTo(total(b.polygons), 9);
    expect(a.boundaries).toEqual([]);
  });

  it("shades under a curve down to the x-axis by default, also below it", () => {
    // Between sin(x) and 0 on [0, 2pi]: area 4.
    const g = shape({ shape: "between", f: "sin(x)", domain: { min: 0, max: 2 * Math.PI } }, { xMin: -1, xMax: 7, yMin: -2, yMax: 2 });
    expect(total(g.polygons)).toBeCloseTo(4, 3);
  });

  it("shades between functions named by id, inside their domains, over an x-range that may use parameters", () => {
    const parsed = parseScene({
      items: [
        { id: "k", kind: "parameter", name: "k", value: 2 },
        { id: "f1", kind: "function", expr: "x^2" },
        { id: "f2", kind: "function", expr: "4", domain: { min: -1 } },
        { id: "r", kind: "region", shape: "between", fId: "f1", domain: { min: 0, max: "k" } },
        { id: "r2", kind: "region", shape: "between", fId: "f1", gId: "f2" },
      ],
    });
    if (!parsed.ok) throw new Error(parsed.errors.join("\n"));
    const { items } = parsed.scene;
    const under = regionGeometry(items[3] as RegionItem, VIEW, 500, 500, { k: 2 }, items);
    // Under x^2 from 0 to 2: 8/3.
    expect(under.ok && total(under.region.polygons)).toBeCloseTo(8 / 3, 3);
    // Between x^2 and 4, only where f2 is defined (x ≥ -1): from -1 to 2, then 4 - x^2 < 0 beyond, still shaded up to x = 5.
    const between = regionGeometry(items[4] as RegionItem, VIEW, 500, 500, { k: 2 }, items);
    expect(between.ok && Math.min(...between.region.polygons.flatMap((p) => p.map((q) => q[0])))).toBeCloseTo(-1, 6);
    const missing = regionGeometry({ ...(items[4] as RegionItem), gId: "nope" } as RegionItem, VIEW, 500, 500, {}, items);
    expect(!missing.ok && missing.field).toBe("gId");
    const unknown = regionGeometry(items[3] as RegionItem, VIEW, 500, 500, {}, items);
    expect(!unknown.ok && unknown.field).toBe("max");
  });

  it("draws the boundaries of inequalities, dashed where strict", () => {
    const g = shape({ shape: "inequality", inequality: "x^2 - 4 < y <= 2" });
    expect(g.boundaries.map((b) => b.dashed)).toEqual([true, false]);
    // Between x^2 - 4 and 2: from -sqrt(6) to sqrt(6), area 2 * 6 * sqrt(6) - 2 * sqrt(6)^3 / 3.
    expect(total(g.polygons)).toBeCloseTo(8 * Math.sqrt(6), 2);
  });

  it("reports errors with the field they are in", () => {
    const bad = (input: Record<string, unknown>) => {
      const g = regionGeometry(region(input), VIEW, 500, 500);
      return g.ok ? null : g.field;
    };
    expect(bad({ shape: "between", f: "x +", g: "0" })).toBe("f");
    expect(bad({ shape: "between", f: "x", g: "sin(" })).toBe("g");
    expect(bad({ shape: "inequality", inequality: "y = x" })).toBe("inequality");
    // An empty g means the x-axis.
    expect(bad({ shape: "between", f: "x", g: " " })).toBeNull();
  });
});
