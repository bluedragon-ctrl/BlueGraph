import { describe, expect, it } from "vitest";
import { createScene, SceneSchema, type ConicSection, type CutSection, type RevolutionItem, type Scene, type SliceSection, type SolidItem } from "./scene.js";
import { addItem, itemErrors, newSection, newSolid, newSurface, patchItem } from "./edit.js";
import {
  conicCurve,
  conicGeometry,
  conicPlaneTilt,
  conicTilt,
  conicType,
  resolveConic,
  type ResolvedConic,
  cutGeometry,
  cutTargetMesh,
  planeEquation,
  planeFromEquation,
  planeInBox,
  planeSection,
  planeThroughPoints,
  sectionArea,
  sliceCurves,
  sliceValues,
  splitList,
} from "./sections.js";
import { solidMesh } from "./solids.js";
import { DEFAULT_BOX } from "./scene.js";

const box = { ...DEFAULT_BOX };

function cube(side = 2): SolidItem {
  return newSolid(createScene("3d"), { shape: "cube", side, id: "b1" });
}

function conic(fields: Partial<ResolvedConic> = {}): ResolvedConic {
  return { ...(newSection(createScene("3d"), { shape: "conic" }) as ResolvedConic), ...fields };
}

describe("planes", () => {
  it("reads a linear equation", () => {
    const r = planeFromEquation("x + y + z = 3");
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const s = 1 / Math.sqrt(3);
    expect(r.value.normal[0]).toBeCloseTo(s);
    expect(r.value.offset).toBeCloseTo(3 * s);
    expect(planeEquation(r.value)).toBe("x + y + z = 3");
  });

  it("takes z = c and equations with parameters", () => {
    const r = planeFromEquation("z = a", { a: 2 });
    expect(r.ok && r.value.offset).toBeCloseTo(2);
    expect(r.ok && planeEquation(r.value)).toBe("z = 2");
    const t = planeFromEquation("2x - 4y = 2");
    expect(t.ok && planeEquation(t.value)).toBe("x - 2y = 1");
  });

  it("explains what is not a plane", () => {
    for (const source of ["x^2 + y = 1", "x*y = 1"]) {
      const bent = planeFromEquation(source);
      expect(!bent.ok && bent.error.message).toMatch(/linear/);
    }
    const none = planeFromEquation("3 = 3");
    expect(!none.ok && none.error.message).toMatch(/no x, y or z/);
    const typo = planeFromEquation("x + = 2");
    expect(typo.ok).toBe(false);
  });

  it("goes through three points, unless they lie on a line", () => {
    const r = planeThroughPoints([[1, 0, 0], [0, 1, 0], [0, 0, 1]]);
    expect(r.ok && planeEquation(r.value)).toBe("x + y + z = 1");
    const line = planeThroughPoints([[0, 0, 0], [1, 1, 1], [2, 2, 2]]);
    expect(!line.ok && line.error.message).toMatch(/one line/);
  });

  it("finds where a plane goes through the box", () => {
    expect(planeInBox({ normal: [0, 0, 1], offset: 2 }, box)).toHaveLength(4);
    expect(planeInBox({ normal: [0, 0, 1], offset: 9 }, box)).toHaveLength(0);
    // Through the middle, across the long diagonal: a regular hexagon.
    const s = 1 / Math.sqrt(3);
    expect(planeInBox({ normal: [s, s, s], offset: 0 }, box)).toHaveLength(6);
  });
});

describe("plane cuts", () => {
  it("cuts a cube across its diagonal in a regular hexagon", () => {
    // Cube [-1, 1]² × [0, 2]: x + y + z = 1 goes through its middle (0, 0, 1).
    const item = cube();
    const section = newSection(addItem(createScene("3d"), item), { shape: "cut" }) as CutSection;
    expect(section).toMatchObject({ of: "b1", equation: "x + y + z = 1" });
    const g = cutGeometry(section, item, cutTargetMesh(item, box)!);
    expect(g.ok).toBe(true);
    if (!g.ok) return;
    expect(g.cut.loops).toHaveLength(1);
    expect(g.cut.corners).toBe(6);
    // Side √2 (from the middles of the edges): area 3√3/2 · 2.
    expect(g.cut.area).toBeCloseTo((3 * Math.sqrt(3) / 2) * 2, 6);
  });

  it("gives a triangle at a corner and a square across", () => {
    const item = cube();
    const corner = cutGeometry({ ...(newSection(createScene("3d"), { shape: "cut", of: "b1", equation: "x + y + z = -1.5" }) as CutSection) }, item, solidMesh(item));
    expect(corner.ok && corner.cut.corners).toBe(3);
    const across = cutGeometry(newSection(createScene("3d"), { shape: "cut", of: "b1", equation: "z = 1" }) as CutSection, item, solidMesh(item));
    expect(across.ok && across.cut.corners).toBe(4);
    expect(across.ok && across.cut.area).toBeCloseTo(4);
  });

  it("takes the plane of a face once", () => {
    const item = cube();
    for (const offset of [0, 2]) {
      const loops = planeSection(solidMesh(item), { normal: [0, 0, 1], offset });
      expect(loops).toHaveLength(1);
      expect(loops[0]).toHaveLength(4);
    }
  });

  it("cuts a sphere in a circle and misses what it does not reach", () => {
    const sphere = newSolid(createScene("3d"), { shape: "sphere", radius: 2, id: "b1" });
    const mesh = solidMesh(sphere);
    const loops = planeSection(mesh, { normal: [0, 0, 1], offset: 0 });
    expect(loops).toHaveLength(1);
    expect(sectionArea(loops, { normal: [0, 0, 1], offset: 0 })).toBeCloseTo(4 * Math.PI, 1);
    expect(planeSection(mesh, { normal: [0, 0, 1], offset: 3 })).toHaveLength(0);
  });

  it("cuts a ring (a solid of revolution around the y-axis) in two loops, the inner one a hole", () => {
    const scene = createScene("3d");
    const ring = { id: "v1", kind: "revolution" as const, expr: "1", from: "1", to: "2", axis: "y" as const, curve: true, color: "#1f5fbf", style: "crosshatch" as const, visible: true };
    const mesh = cutTargetMesh(ring, scene.box)!;
    const plane = { normal: [0, 1, 0] as const, offset: 0.5 };
    const loops = planeSection(mesh, plane);
    expect(loops).toHaveLength(2);
    // An annulus between r = 1 and r = 2: 3π (a little less on the mesh).
    expect(sectionArea(loops, plane)).toBeCloseTo(3 * Math.PI, 0);
  });

  it("reports a missing solid, the wrong kind of item and a bad plane", () => {
    let scene: Scene = addItem(createScene("3d"), newSurface(createScene("3d"), { expr: "x", id: "s1" }));
    const missing = newSection(scene, { shape: "cut", of: "b9", equation: "z = 1" });
    expect(itemErrors(missing, {}, scene.items)[0]).toMatchObject({ field: "of" });
    expect(itemErrors(missing, {}, scene.items)[0]!.error.message).toMatch(/no solid or solid of revolution with id "b9"/);
    const wrong = newSection(scene, { shape: "cut", of: "s1", equation: "z = 1" });
    expect(itemErrors(wrong, {}, scene.items)[0]!.error.message).toMatch(/is a surface/);
    scene = addItem(scene, cube());
    const bad = newSection(scene, { shape: "cut", of: "b1", equation: "x*y = 1" });
    expect(itemErrors(bad, {}, scene.items)).toMatchObject([{ field: "equation" }]);
    const ok = newSection(scene, { shape: "cut", of: "b1", points: [[0, 0, 0], [1, 0, 1], [0, 1, 1]] });
    expect(itemErrors(ok, {}, scene.items)).toEqual([]);
  });

  it("keeps either an equation or points", () => {
    const item = newSection(createScene("3d"), { shape: "cut", of: "b1", equation: "z = 1" });
    const withPoints = patchItem(item, { points: [[0, 0, 0], [1, 0, 0], [0, 1, 1]] });
    expect(withPoints).not.toHaveProperty("equation");
    expect(patchItem(withPoints, { equation: "z = 2" })).not.toHaveProperty("points");
    const scene = { ...createScene("3d"), items: [cube(), { ...item, points: [[0, 0, 0], [1, 0, 0], [0, 1, 0]] }] };
    expect(SceneSchema.safeParse(scene).success).toBe(false);
  });
});

describe("areas of sections of round solids", () => {
  const scene = createScene("3d");
  const area = (target: SolidItem | RevolutionItem, equation: string) => {
    const item = newSection(addItem(scene, target), { shape: "cut", of: target.id, equation }) as CutSection;
    const g = cutGeometry(item, target, cutTargetMesh(target, box)!, {}, box);
    if (!g.ok) throw new Error("no cut");
    return g.cut.area;
  };
  const near = (actual: number, expected: number) => expect(Math.abs(actual - expected) / expected).toBeLessThan(2e-5);
  const revolution = (fields: Partial<RevolutionItem>): RevolutionItem => ({
    id: "v1", kind: "revolution", expr: "sqrt(x)", from: "0", to: "2", axis: "x", curve: true, color: "#1f5fbf", style: "crosshatch", visible: true, ...fields,
  });

  it("gives a cylinder's circle and ellipse their exact areas (not the 48-gon's)", () => {
    const cylinder = newSolid(scene, { shape: "cylinder", radius: 1, height: 3, id: "b1" });
    near(area(cylinder, "z = 1"), Math.PI);
    // Tilted by atan(1/2): an ellipse with semi-axes 1 and √1.25.
    near(area(cylinder, "z = 1 + 0.5x"), Math.PI * Math.sqrt(1.25));
    // Steeper, leaving through the top: the part of the disc with x ≤ 0.5, stretched by √2.
    near(area(cylinder, "z = 2.5 + x"), (Math.PI - (Math.acos(0.5) - 0.5 * Math.sqrt(0.75))) * Math.SQRT2);
  });

  it("gives a sphere's and a cone's circles their exact areas", () => {
    const sphere = newSolid(scene, { shape: "sphere", radius: 1.5, id: "b1" });
    near(area(sphere, "z = 0.7"), Math.PI * (2.25 - 0.49));
    near(area(sphere, "x + y + z = 1"), Math.PI * (2.25 - 1 / 3));
    const cone = newSolid(scene, { shape: "cone", radius: 1, height: 3, id: "b1" });
    near(area(cone, "z = 1.5"), Math.PI / 4);
  });

  it("measures only the part inside the box", () => {
    // The top 0.5 of the sphere is beyond z = 5: a circle less the segment cut off.
    const sphere = newSolid(scene, { shape: "sphere", radius: 1.5, z: 4.5, id: "b1" });
    near(area(sphere, "x = 0"), 2.25 * Math.PI - (2.25 * Math.acos(1 / 3) - 0.5 * Math.sqrt(2)));
  });

  it("gives solids of revolution their exact areas", () => {
    near(area(revolution({}), "x = 1"), Math.PI);
    // Through the axis: the region between y = ±√x, 2 · ∫₀² √x dx.
    near(area(revolution({}), "z = 0"), (4 / 3) * 2 ** 1.5);
    // x² for x from 1 to 2 around the y-axis, at y = 2: the ring from x = √2 to x = 2.
    near(area(revolution({ expr: "x^2", from: "1", to: "2", axis: "y" }), "y = 2"), 2 * Math.PI);
    near(area(revolution({ expr: "1", from: "1", to: "2", axis: "y" }), "y = 0.5"), 3 * Math.PI);
  });

  it("leaves the areas of flat solids as they were", () => {
    const item = cube();
    near(area(item, "x + y + z = 1"), 3 * Math.sqrt(3));
  });
});

describe("slices", () => {
  it("splits a list of values outside brackets", () => {
    expect(splitList("-2, log(8, 2); 3").map((p) => p.text.trim())).toEqual(["-2", "log(8, 2)", "3"]);
  });

  it("reads the values and points at the one that cannot be read", () => {
    expect(sliceValues("-1, 0, 2*a", { a: 1.5 })).toEqual({ ok: true, value: [-1, 0, 3] });
    const bad = sliceValues("1, 2 +");
    expect(bad.ok).toBe(false);
    if (!bad.ok) expect(bad.error.start).toBeGreaterThanOrEqual(3);
    expect(sliceValues("1,,2").ok).toBe(false);
  });

  it("traces a surface at x = c and finds contour lines at z = c", () => {
    const f = (x: number, y: number) => x * x + y * y;
    const trace = sliceCurves(f, box, "x", 1);
    // z = 1 + y² stays in the box for |y| ≤ 2.
    expect(trace).toHaveLength(1);
    for (const [x, y, z] of trace[0]!) {
      expect(x).toBe(1);
      expect(z).toBeCloseTo(1 + y * y);
      expect(z).toBeLessThanOrEqual(5 + 1e-9);
    }
    const contour = sliceCurves(f, box, "z", 4);
    expect(contour).toHaveLength(1);
    for (const [x, y, z] of contour[0]!) {
      expect(z).toBe(4);
      expect(Math.hypot(x, y)).toBeCloseTo(2, 1);
    }
    expect(sliceCurves(f, box, "z", 7)).toEqual([]);
    expect(sliceCurves(f, box, "x", 6)).toEqual([]);
  });

  it("needs a surface to slice", () => {
    const scene = addItem(createScene("3d"), newSurface(createScene("3d"), { expr: "x^2", id: "s1" }));
    const slice = newSection(scene, { shape: "slice", at: "-1, 1" }) as SliceSection;
    expect(slice).toMatchObject({ of: "s1", axis: "z", at: "-1, 1", plane: true });
    expect(itemErrors(slice, {}, scene.items)).toEqual([]);
    expect(itemErrors({ ...slice, of: "" }, {}, scene.items)[0]!.error.message).toMatch(/Choose the surface/);
  });
});

describe("conic sections", () => {
  it("names the curve from the tilt", () => {
    // radius 2, height 4: half-angle atan(1/2) ≈ 26.57°, the side rises at ≈ 63.43°.
    expect(conicType(conic({ tilt: 0 }))).toBe("circle");
    expect(conicType(conic({ tilt: 30 }))).toBe("ellipse");
    expect(conicType(conic({ tilt: conicTilt(conic(), "parabola") }))).toBe("parabola");
    expect(conicType(conic({ tilt: 80 }))).toBe("hyperbola");
    expect(conicType(conic({ tilt: 90 }))).toBe("hyperbola");
    expect(conicType(conic({ tilt: 20, distance: 0 }))).toBe("point");
    expect(conicType(conic({ tilt: 80, distance: 0 }))).toBe("two lines");
    for (const type of ["circle", "ellipse", "parabola", "hyperbola"] as const) expect(conicType(conic({ tilt: conicTilt(conic(), type) }))).toBe(type);
  });

  it("takes a tilt near the parabola's for the parabola, and draws it exactly", () => {
    const exact = conicTilt(conic(), "parabola");
    for (const tilt of [63.4, 63.43, 63.44, exact]) {
      const item = conic({ tilt });
      expect(conicType(item)).toBe("parabola");
      expect(conicCurve(item)).toBe("parabola");
      expect(conicPlaneTilt(item)).toBe(exact);
      for (const line of conicGeometry(item).curves) {
        for (const [x, y, z] of line) expect(Math.hypot(x, y)).toBeCloseTo((Math.abs(z) * item.radius) / item.height, 6);
      }
    }
    expect(conicType(conic({ tilt: 63.3 }))).toBe("ellipse");
    expect(conicType(conic({ tilt: 63.5 }))).toBe("hyperbola");
    expect(conicCurve(conic({ tilt: 63.3 }))).toBeNull();
  });

  it("keeps the chosen curve when the cone changes", () => {
    for (const curve of ["ellipse", "parabola", "hyperbola"] as const) {
      const item = conic({ tilt: conicTilt(conic(), curve) });
      const wider = patchItem(item, { radius: 3 }) as ResolvedConic;
      expect(conicType(wider)).toBe(curve);
      expect(wider.tilt).toBe(conicTilt(wider, curve));
      const taller = patchItem(item, { height: 6, radius: 1 }) as ResolvedConic;
      expect(conicType(taller)).toBe(curve);
    }
    // A tilt set by hand stays, and so does one given with the new size.
    expect((patchItem(conic({ tilt: 40 }), { radius: 3 }) as ConicSection).tilt).toBe(40);
    expect((patchItem(conic({ tilt: conicTilt(conic(), "parabola") }), { radius: 3, tilt: 10 }) as ConicSection).tilt).toBe(10);
  });

  it("cuts a circle of the right size", () => {
    const g = conicGeometry(conic({ tilt: 0, distance: 2 }));
    expect(g.curves2d).toHaveLength(1);
    // At height 2 the cone is 1 wide; the curve closes.
    const line = g.curves2d[0]!;
    for (const [s, w] of line) expect(Math.hypot(s, w)).toBeCloseTo(1, 6);
    expect(line[0]![0]).toBeCloseTo(line[line.length - 1]![0]);
    expect(g.regions).toHaveLength(1);
    for (const [x, y, z] of g.curves[0]!) {
      expect(z).toBeCloseTo(2);
      expect(Math.hypot(x, y)).toBeCloseTo(1, 6);
    }
  });

  it("keeps the curve on the cone and inside its height", () => {
    for (const tilt of [35, conicTilt(conic(), "parabola"), 80, 90]) {
      const item = conic({ tilt, distance: 1 });
      const g = conicGeometry(item);
      expect(g.curves.length).toBeGreaterThan(0);
      for (const line of g.curves) {
        for (const [x, y, z] of line) {
          expect(Math.abs(z)).toBeLessThanOrEqual(item.height + 1e-6);
          // On the cone: r = |z| · radius / height.
          expect(Math.hypot(x, y)).toBeCloseTo((Math.abs(z) * item.radius) / item.height, 5);
        }
      }
    }
  });

  it("cuts both halves of the cone for a hyperbola", () => {
    const g = conicGeometry(conic({ tilt: 85, distance: 1 }));
    const halves = g.curves.map((line) => Math.sign(line[Math.floor(line.length / 2)]![2]));
    expect(new Set(halves)).toEqual(new Set([1, -1]));
    expect(g.regions).toHaveLength(2);
  });
});

describe("a conic with parameters", () => {
  const item = (fields: Partial<ConicSection>): ConicSection => ({ ...(conic() as ConicSection), ...fields });

  it("works out its tilt and distance", () => {
    expect(resolveConic(item({ tilt: "2a", distance: "a/10" }), { a: 20 })).toMatchObject({ ok: true, conic: { tilt: 40, distance: 2 } });
  });

  it("reports a tilt outside 0 to 90 and an unknown name", () => {
    expect(resolveConic(item({ tilt: "a" }), { a: 100 })).toMatchObject({ ok: false, errors: [{ field: "tilt", source: "a" }] });
    expect(resolveConic(item({ distance: "k" }))).toMatchObject({ ok: false, errors: [{ field: "distance" }] });
  });

  it("keeps plain numbers as numbers and expressions as text", () => {
    expect(patchItem(item({}), { tilt: "40", distance: "a" })).toMatchObject({ tilt: 40, distance: "a" });
    // Still being typed, or out of range: the text stays.
    expect(patchItem(item({}), { tilt: "63.", distance: "-" })).toMatchObject({ tilt: "63.", distance: "-" });
    expect(patchItem(item({}), { tilt: "120" })).toMatchObject({ tilt: "120" });
    expect((patchItem(item({ tilt: "a" }), { radius: 3 }) as ConicSection).tilt).toBe("a");
  });
});
