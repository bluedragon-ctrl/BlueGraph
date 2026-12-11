import { createViewTransform, parseScene, type RegionItem, type Vec2 } from "@bluegraph/core";
import { describe, expect, it } from "vitest";
import { clipLine, dashPolyline, hatchLayers, hatchSegments, pageDirection, screenRegion } from "./shading.js";

const square: Vec2[] = [
  [0, 0],
  [10, 0],
  [10, 10],
  [0, 10],
];

/** Even-odd point-in-polygons test (ray to the right). */
function inside(polygons: Vec2[][], [x, y]: Vec2): boolean {
  let hit = false;
  for (const p of polygons) {
    for (let i = 0, j = p.length - 1; i < p.length; j = i++) {
      const [xi, yi] = p[i]!;
      const [xj, yj] = p[j]!;
      if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) hit = !hit;
    }
  }
  return hit;
}

describe("clipLine", () => {
  it("clips a line to a square", () => {
    expect(clipLine([square], [-5, 5], [1, 0])).toEqual([[5, 15]]);
    expect(clipLine([square], [-5, 20], [1, 0])).toEqual([]);
  });

  it("uses the even-odd rule: a hole is left out", () => {
    const hole: Vec2[] = [
      [3, 3],
      [7, 3],
      [7, 7],
      [3, 7],
    ];
    expect(clipLine([square, hole], [0, 5], [1, 0])).toEqual([
      [0, 3],
      [7, 10],
    ]);
  });

  it("counts a vertex on the line once", () => {
    const diamond: Vec2[] = [
      [5, 0],
      [10, 5],
      [5, 10],
      [0, 5],
    ];
    // Through the left and right corners.
    expect(clipLine([diamond], [0, 5], [1, 0])).toEqual([[0, 10]]);
    // Through the top corner only: nothing, or a single point, but never a long piece.
    for (const [a, b] of clipLine([diamond], [0, 0], [1, 0])) expect(b - a).toBeLessThan(1e-9);
  });
});

describe("hatchSegments", () => {
  it("covers a region with evenly spaced lines inside it", () => {
    const triangle: Vec2[] = [
      [0, 100],
      [100, 100],
      [0, 0],
    ];
    const segments = hatchSegments([triangle], { angle: 0, spacing: 10 });
    // Horizontal lines at y = 10, 20, …, 100 (the bottom edge counts at one end only).
    expect(segments.length).toBeGreaterThanOrEqual(9);
    for (const [a, b] of segments) {
      expect(a[1]).toBeCloseTo(b[1]);
      const mid: Vec2 = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
      expect(inside([triangle], mid)).toBe(true);
      // The ends lie on the edge: at y, the triangle spans 0 … y.
      expect(Math.min(a[0], b[0])).toBeCloseTo(0);
      expect(Math.max(a[0], b[0])).toBeCloseTo(a[1]);
    }
  });

  it("lays lines at the page angle, anchored to a point", () => {
    const big: Vec2[] = [
      [0, 0],
      [200, 0],
      [200, 200],
      [0, 200],
    ];
    const anchor: Vec2 = [37, 51];
    const segments = hatchSegments([big], { angle: 45, spacing: 8 }, { anchor });
    const [dx, dy] = pageDirection(45);
    expect(dy).toBeLessThan(0); // up the page
    for (const [a, b] of segments) {
      const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
      expect((b[0] - a[0]) / len).toBeCloseTo(dx);
      expect((b[1] - a[1]) / len).toBeCloseTo(dy);
      // Distance from the anchor's line is a whole number of spacings.
      const c = ((a[0] - anchor[0]) * -dy + (a[1] - anchor[1]) * dx) / 8;
      expect(Math.abs(c - Math.round(c))).toBeLessThan(1e-6);
    }
  });

  it("uses one layer for hatching, two crossing for cross-hatching, none for smudge; darker is denser", () => {
    expect(hatchLayers("hatch", 0.5, 30).map((l) => l.angle)).toEqual([30]);
    expect(hatchLayers("crosshatch", 0.5, 30).map((l) => l.angle)).toEqual([30, 120]);
    expect(hatchLayers("smudge", 0.5, 30)).toEqual([]);
    expect(hatchLayers("hatch", 1, 45)[0]!.spacing).toBeLessThan(hatchLayers("hatch", 0, 45)[0]!.spacing);
  });
});

describe("dashPolyline", () => {
  it("cuts a line into dashes and gaps", () => {
    const dashes = dashPolyline(
      [
        [0, 0],
        [20, 0],
      ],
      4,
      2,
    );
    expect(dashes.map((d) => [d[0]![0], d[d.length - 1]![0]])).toEqual([
      [0, 4],
      [6, 10],
      [12, 16],
      [18, 20],
    ]);
  });

  it("follows bends", () => {
    const dashes = dashPolyline(
      [
        [0, 0],
        [3, 0],
        [3, 3],
      ],
      5,
      1,
    );
    expect(dashes[0]).toEqual([
      [0, 0],
      [3, 0],
      [3, 2],
    ]);
  });
});

describe("screenRegion", () => {
  it("gives polygons in pixels and keeps errors with their field", () => {
    const t = createViewTransform({ xMin: -5, xMax: 5, yMin: -5, yMax: 5 }, 100, 100);
    const region = (input: Record<string, unknown>) => {
      const parsed = parseScene({ items: [{ id: "r", kind: "region", ...input }] });
      if (!parsed.ok) throw new Error(parsed.errors.join());
      return screenRegion(parsed.scene.items[0] as RegionItem, t);
    };
    const ok = region({ shape: "between", f: "2", domain: { min: 0, max: 1 } });
    expect(ok.ok).toBe(true);
    if (ok.ok) {
      const xs = ok.region.polygons[0]!.map((p) => p[0]);
      const ys = ok.region.polygons[0]!.map((p) => p[1]);
      expect([Math.min(...xs), Math.max(...xs)]).toEqual([50, 60]);
      expect([Math.min(...ys), Math.max(...ys)]).toEqual([30, 50]);
    }
    const bad = region({ shape: "between", f: "x", g: "2*(" });
    expect(bad.ok ? null : bad.field).toBe("g");
  });
});
