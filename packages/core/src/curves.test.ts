import { describe, expect, it } from "vitest";
import { curveGeometry, equationExpression, itemCurve } from "./curves.js";
import { itemErrors, newImplicit, newParametric, newPolar, patchItem } from "./edit.js";
import { createScene, parseScene } from "./scene.js";

const view = { xMin: -8, xMax: 8, yMin: -6, yMax: 6 };
const scene = createScene();
const geo = (item: Parameters<typeof curveGeometry>[0], params = {}) => curveGeometry(item, view, 640, 480, params);
const pts = (g: ReturnType<typeof geo>) => {
  if (!g.ok) throw new Error(g.error.message);
  return g.segments.flat();
};

describe("implicit curves", () => {
  it("draws a circle through the right points as one closed loop", () => {
    const g = geo(newImplicit(scene, { equation: "x^2 + y^2 = 25" }));
    expect(g.ok && g.segments).toHaveLength(1);
    for (const [x, y] of pts(g)) expect(Math.hypot(x, y)).toBeCloseTo(5, 1);
    const seg = (g as { segments: [number, number][][] }).segments[0]!;
    expect(seg[0]).toEqual(seg[seg.length - 1]);
  });

  it("treats a missing right side as = 0 and follows parameters", () => {
    const g = geo(newImplicit(scene, { equation: "y - a*x" }), { a: 2 });
    for (const [x, y] of pts(g)) expect(y).toBeCloseTo(2 * x, 1);
  });

  it("finds two branches of a hyperbola and both lobes of an elliptic curve", () => {
    expect(geo(newImplicit(scene, { equation: "x*y = 4" })).ok && (geo(newImplicit(scene, { equation: "x*y = 4" })) as { segments: unknown[] }).segments).toHaveLength(2);
    const lobes = geo(newImplicit(scene, { equation: "y^2 = x^3 - x" })) as { segments: unknown[] };
    expect(lobes.segments).toHaveLength(2);
  });

  it("explains errors", () => {
    expect(equationExpression("x < 1")).toMatchObject({ error: { message: expect.stringContaining("=") } });
    expect(geo(newImplicit(scene, { equation: "x^2 + = 4" })).ok).toBe(false);
    expect(geo(newImplicit(scene, { equation: "x = 1 = 2" })).ok).toBe(false);
    expect(geo(newImplicit(scene, { equation: "x^2 + z = 1" })).ok).toBe(false);
  });
});

describe("parametric and polar curves", () => {
  it("draws a circle from cos and sin", () => {
    const g = geo(newParametric(scene, { x: "3cos(t)", y: "3sin(t)" }));
    for (const [x, y] of pts(g)) expect(Math.hypot(x, y)).toBeCloseTo(3, 6);
  });

  it("respects t range and parameters", () => {
    const g = geo(newParametric(scene, { x: "a*t", y: "t", tMin: "0", tMax: "pi" }), { a: 2 });
    const p = pts(g);
    expect(p[0]).toEqual([0, 0]);
    expect(p[p.length - 1]![0]).toBeCloseTo(2 * Math.PI, 8);
  });

  it("draws a cardioid and allows negative r", () => {
    const g = geo(newPolar(scene, { r: "1 + cos(theta)" }));
    const p = pts(g);
    expect(Math.max(...p.map(([x]) => x))).toBeCloseTo(2, 3);
    expect(Math.min(...p.map(([x]) => x))).toBeCloseTo(-0.25, 2);
    expect(pts(geo(newPolar(scene, { r: "-2" }))).every(([x, y]) => Math.abs(Math.hypot(x, y) - 2) < 1e-9)).toBe(true);
  });

  it("cuts at undefined points and refines steep parts", () => {
    const g = geo(newParametric(scene, { x: "t", y: "sqrt(t)", tMin: "-2", tMax: "2" })) as { segments: [number, number][][] };
    expect(g.segments).toHaveLength(1);
    expect(g.segments[0]![0]![0]).toBeGreaterThanOrEqual(0);
  });

  it("reports unreadable text and bad ranges by field", () => {
    const bad = geo(newParametric(scene, { x: "t", y: "q" }));
    expect(bad).toMatchObject({ ok: false, field: "y" });
    expect(geo(newParametric(scene, { x: "t", y: "t", tMin: "3", tMax: "1" }))).toMatchObject({ ok: false, field: "tMax" });
    expect(geo(newPolar(scene, { r: "x" }))).toMatchObject({ ok: false, field: "r" });
    expect(itemErrors(newPolar(scene, { r: "x" })).map((e) => e.field)).toEqual(["r"]);
  });
});

describe("curve items", () => {
  it("are valid scene items and patchable", () => {
    const item = newPolar(scene, { r: "theta" });
    expect(parseScene({ items: [item] }).ok).toBe(true);
    expect(patchItem(item, { tMax: 6 })).toMatchObject({ tMax: "6" });
    expect(patchItem(item, { equation: "x" })).toBe(item);
  });

  it("itemCurve also handles functions", () => {
    const f = { id: "f1", kind: "function" as const, expr: "x", color: "#1f5fbf", visible: true };
    expect(itemCurve(f, view, 640, 480).ok).toBe(true);
  });
});
