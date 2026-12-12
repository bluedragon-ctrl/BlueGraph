import { PENCIL_COLORS, createScene } from "@bluegraph/core";
import { describe, expect, it, vi } from "vitest";
import { GraphSession, describeAnalysis, sceneProblems } from "./session.js";

function errorsOf(result: ReturnType<GraphSession["addFunction"]>): string[] {
  if (result.ok) throw new Error("expected the edit to fail");
  return result.errors;
}

describe("GraphSession", () => {
  it("starts with an empty default scene", () => {
    const s = new GraphSession();
    expect(s.scene.items).toEqual([]);
    expect(s.scene.view).toEqual({ xMin: -10, xMax: 10, yMin: -7, yMax: 7 });
  });

  it("new_graph clears items, applies settings and keeps the seed", () => {
    const s = new GraphSession();
    s.setScene({ seed: 7, items: [{ id: "a", kind: "function", expr: "x" }] });
    expect(s.newGraph({ xMin: -2, xMax: 4, paper: "plain" })).toMatchObject({ ok: true });
    expect(s.scene).toMatchObject({ seed: 7, items: [], paper: "plain", view: { xMin: -2, xMax: 4, yMin: -7, yMax: 7 } });
  });

  it("set_view changes only what is given and rejects an empty range", () => {
    const s = new GraphSession();
    s.setView({ yMin: 0, neatness: 0.2 });
    expect(s.scene.view).toEqual({ xMin: -10, xMax: 10, yMin: 0, yMax: 7 });
    expect(s.scene.neatness).toBe(0.2);
    const r = s.setView({ xMin: 5, xMax: 1 });
    expect(r.ok).toBe(false);
    expect(s.scene.view.xMin).toBe(-10);
  });

  it("adds functions with new ids and the next pencil colours", () => {
    const s = new GraphSession();
    expect(s.addFunction({ expr: "x^2" })).toMatchObject({ ok: true, id: "f1" });
    expect(s.addFunction({ expr: "x + 2", domain: { min: -1 } })).toMatchObject({ ok: true, id: "f2" });
    expect(s.scene.items).toEqual([
      { id: "f1", kind: "function", expr: "x^2", color: PENCIL_COLORS[0], visible: true },
      { id: "f2", kind: "function", expr: "x + 2", color: PENCIL_COLORS[1], visible: true, domain: { min: -1 } },
    ]);
  });

  it("rejects unreadable expressions, bad colours and taken ids, and keeps the scene", () => {
    const s = new GraphSession();
    expect(errorsOf(s.addFunction({ expr: "sn(x)" }))[0]).toMatch(/^f1: expression "sn\(x\)": /);
    expect(errorsOf(s.addFunction({ expr: "x", color: "blue" }))[0]).toMatch(/Colour must look like/);
    s.addFunction({ expr: "x", id: "line" });
    expect(errorsOf(s.addFunction({ expr: "x", id: "line" }))).toEqual(['An item with id "line" already exists.']);
    expect(s.scene.items).toHaveLength(1);
  });

  it("adds the region between two curves in the colour of the function it comes from", () => {
    const s = new GraphSession();
    s.addFunction({ expr: "x^2" });
    s.addFunction({ expr: "x+2" });
    const r = s.addRegion({ f: "x + 2", g: "x^2", domain: { min: -1, max: 2 } });
    expect(r).toMatchObject({ ok: true, id: "r1" });
    expect(s.scene.items[2]).toEqual({
      id: "r1",
      kind: "region",
      shape: "between",
      f: "x + 2",
      g: "x^2",
      color: PENCIL_COLORS[0],
      visible: true,
      style: "hatch",
      tone: 0.5,
      angle: 45,
      domain: { min: -1, max: 2 },
    });
  });

  it("adds inequality regions and refuses mixed or missing boundaries", () => {
    const s = new GraphSession();
    expect(s.addRegion({ inequality: "y > 2x + 1", style: "crosshatch" })).toMatchObject({ ok: true });
    expect(s.scene.items[0]).toMatchObject({ shape: "inequality", inequality: "y > 2x + 1", style: "crosshatch" });
    expect(s.addRegion({ inequality: "y > x", f: "x" }).ok).toBe(false);
    expect(s.addRegion({}).ok).toBe(false);
    expect(errorsOf(s.addRegion({ inequality: "y >" }))[0]).toMatch(/^r2: inequality "y >": /);
    expect(s.scene.items).toHaveLength(1);
  });

  it("updates fields, removes the x-range and switches the region shape", () => {
    const s = new GraphSession();
    s.addFunction({ expr: "x^2", domain: { min: 0 } });
    expect(s.updateItem("f1", { expr: "x^3", domain: null })).toMatchObject({ ok: true });
    expect(s.scene.items[0]).toEqual({ id: "f1", kind: "function", expr: "x^3", color: PENCIL_COLORS[0], visible: true });

    s.addRegion({ f: "x^3" });
    s.updateItem("r1", { inequality: "y < x^3", tone: 0.9 });
    expect(s.scene.items[1]).toMatchObject({ shape: "inequality", inequality: "y < x^3", tone: 0.9 });
    expect(s.scene.items[1]).not.toHaveProperty("f");
    s.updateItem("r1", { f: "sin(x)" });
    expect(s.scene.items[1]).toMatchObject({ shape: "between", f: "sin(x)", g: "0" });
    expect(s.scene.items[1]).not.toHaveProperty("inequality");
  });

  it("explains updates it cannot make", () => {
    const s = new GraphSession();
    s.addFunction({ expr: "x" });
    expect(errorsOf(s.updateItem("f9", { expr: "x" }))[0]).toBe('No item with id "f9". Items: f1.');
    expect(errorsOf(s.updateItem("f1", { tone: 1 }))[0]).toMatch(/A function has no field "tone"/);
    expect(errorsOf(s.updateItem("f1", { expr: "x +" }))[0]).toMatch(/^f1: expression/);
    expect(s.updateItem("f1", { tone: 2 } as never).ok).toBe(false);
    expect(s.scene.items[0]).toMatchObject({ expr: "x" });
  });

  it("removes items and replaces the whole scene", () => {
    const s = new GraphSession();
    s.addFunction({ expr: "x" });
    expect(s.removeItem("f1")).toMatchObject({ ok: true });
    expect(s.removeItem("f1").ok).toBe(false);
    expect(s.setScene({ paper: "plain", items: [{ id: "a", kind: "function", expr: "x" }] })).toMatchObject({ ok: true });
    expect(s.scene).toMatchObject({ paper: "plain", items: [{ id: "a", color: "#1f5fbf" }] });
    const bad = s.setScene({ items: [{ id: "a", kind: "circle" }] });
    expect(bad.ok).toBe(false);
    expect(s.scene.paper).toBe("plain");
  });

  it("reports expressions in the scene that cannot be read, hidden items aside", () => {
    const s = new GraphSession();
    s.setScene({ items: [{ id: "a", kind: "function", expr: "x^^2" }, { id: "b", kind: "function", expr: "(", visible: false }] });
    const problems = sceneProblems(s.scene);
    expect(problems).toHaveLength(1);
    expect(problems[0]).toMatch(/^a: expression "x\^\^2": /);
  });

  it("tells listeners about every change", () => {
    const s = new GraphSession();
    const listener = vi.fn();
    const stop = s.subscribe(listener);
    s.addFunction({ expr: "x" });
    s.addFunction({ expr: "(" });
    expect(listener).toHaveBeenCalledTimes(1);
    stop();
    s.removeItem("f1");
    expect(listener).toHaveBeenCalledTimes(1);
  });
});

describe("parameters and annotations", () => {
  it("adds a parameter, uses it and updates its value", () => {
    const s = new GraphSession();
    expect(s.addFunction({ expr: "a*x" })).toMatchObject({ ok: false });
    expect(s.addParameter({ value: 2 })).toMatchObject({ ok: true, id: "a" });
    expect(s.addFunction({ expr: "a*x" })).toMatchObject({ ok: true });
    expect(s.updateItem("a", { value: 3 })).toMatchObject({ ok: true });
    expect(s.updateItem("a", { value: 50 })).toMatchObject({ ok: false });
    expect(s.scene.items[0]).toMatchObject({ kind: "parameter", value: 3 });
  });

  it("does not let a used parameter be removed or renamed", () => {
    const s = new GraphSession();
    s.addParameter({});
    s.addFunction({ expr: "a*x" });
    expect(s.removeItem("a")).toMatchObject({ ok: false });
    expect(s.updateItem("a", { name: "b" })).toMatchObject({ ok: false });
    s.removeItem("f1");
    expect(s.removeItem("a")).toMatchObject({ ok: true });
  });

  it("adds points, labels and tangents and checks them", () => {
    const s = new GraphSession();
    s.addFunction({ expr: "x^2" });
    expect(s.addPoint({ x: 1, y: 1, label: "A" })).toMatchObject({ ok: true, id: "pt1" });
    expect(s.addPoint({ x: 1 })).toMatchObject({ ok: false });
    expect(s.addPoint({ x: "q", y: 1 })).toMatchObject({ ok: false });
    expect(s.addLabel({ text: "hello", x: 1, y: 2 })).toMatchObject({ ok: true, id: "l1" });
    expect(s.addLabel({})).toMatchObject({ ok: false });
    expect(s.addTangent({ at: 2 })).toMatchObject({ ok: true, id: "t1" });
    expect(s.updateItem("t1", { at: "3" })).toMatchObject({ ok: true });
    expect(s.updateItem("pt1", { label: null })).toMatchObject({ ok: true });
    expect(s.updateItem("pt1", { expr: "x" })).toMatchObject({ ok: false });
  });

  it("draws tangents and shading of functions named by id, at places that may use parameters", () => {
    const s = new GraphSession();
    s.addParameter({ name: "a", value: 1 });
    s.addFunction({ expr: "x^2" });
    s.addFunction({ expr: "x + 2" });
    const t = s.addTangent({ fId: "f1", at: "a" });
    expect(t).toMatchObject({ ok: true });
    expect(t.ok && t.message).toContain("tangent of f1 (y = x^2) at x = a");
    expect(s.addTangent({ fId: "f9" })).toMatchObject({ ok: false });
    expect(s.addTangent({ fId: "f1", f: "x" })).toMatchObject({ ok: false });
    const r = s.addRegion({ fId: "f2", gId: "f1", domain: { min: -1, max: "a" } });
    expect(r).toMatchObject({ ok: true });
    expect(r.ok && r.message).toContain("between f2 (y = x + 2) and f1 (y = x^2)");
    expect(r.ok && r.message).toContain("-1 ≤ x ≤ a");
    expect(s.addRegion({ fId: "f1", domain: { max: "q" } })).toMatchObject({ ok: false });
    // The functions they name cannot be removed or broken while they are used.
    expect(s.removeItem("f1")).toMatchObject({ ok: false });
    expect(s.updateItem("f1", { expr: "x +" })).toMatchObject({ ok: false });
    expect(s.updateItem("f1", { expr: "x^3" })).toMatchObject({ ok: true });
    // Typing the graph out instead drops the id.
    expect(s.updateItem("t1", { f: "sin(x)" })).toMatchObject({ ok: true });
    expect(s.scene.items.find((i) => i.id === "t1")).not.toHaveProperty("fId");
  });

  it("describes the analysis", () => {
    const s = new GraphSession();
    s.addFunction({ expr: "x^2 - 4" });
    s.addFunction({ expr: "x" });
    const text = describeAnalysis(s.scene);
    expect(text).toContain("zeros (crossing the x-axis): (-2, 0), (2, 0)");
    expect(text).toContain("local minima: (0, -4)");
    expect(text).toContain("f1 and f2 meet at");
  });
});

describe("curves", () => {
  it("adds implicit, parametric and polar curves and checks them", () => {
    const s = new GraphSession();
    expect(s.addImplicit({ equation: "x^2 + y^2 = 25" })).toMatchObject({ ok: true, id: "c1" });
    expect(s.addParametric({ x: "cos(t)", y: "sin(t)", tMax: "pi" })).toMatchObject({ ok: true, id: "c2" });
    expect(s.addPolar({ r: "1 + cos(theta)" })).toMatchObject({ ok: true, id: "c3" });
    expect(s.addImplicit({ equation: "x^2 + w = 1" })).toMatchObject({ ok: false });
    expect(s.addParametric({ x: "t" })).toMatchObject({ ok: false });
    expect(s.addPolar({ r: "t" })).toMatchObject({ ok: false });
    expect(s.updateItem("c3", { tMax: 3 })).toMatchObject({ ok: true });
    expect(s.updateItem("c1", { r: "1" })).toMatchObject({ ok: false });
    expect(s.scene.items[2]).toMatchObject({ tMax: "3" });
  });

  it("starts a 3D graph with a box and a camera, and draws surfaces in it", () => {
    const s = new GraphSession();
    s.addFunction({ expr: "x" });
    const r = s.newGraph({ dimension: "3d", zMin: -2, zMax: 2, azimuth: 45 });
    expect(r).toMatchObject({ ok: true, message: expect.stringContaining("New empty 3D graph, x from -5 to 5") });
    expect(s.scene).toMatchObject({ dimension: "3d", items: [], box: { zMin: -2, zMax: 2 }, camera: { azimuth: 45, elevation: 25, zoom: 1 } });
    expect(s.addSurface({ expr: "x^2 - y^2" })).toMatchObject({ ok: true, id: "s1" });
    expect(s.addSurface({ expr: "x + w" })).toMatchObject({ ok: false, errors: [expect.stringMatching(/^s2: expression "x \+ w": .*\(add a parameter with that name first\)$/)] });
    expect(s.updateItem("s1", { expr: "x*y" })).toMatchObject({ ok: true, message: "Updated s1: surface z = x*y (#1f5fbf)." });
  });

  it("adds solids to 3D graphs and checks their numbers", () => {
    const s = new GraphSession();
    expect(errorsOf(s.addSolid({ shape: "cube" }))[0]).toMatch(/A solid belongs to a 3D graph/);
    s.newGraph({ dimension: "3d" });
    expect(s.addSolid({ shape: "cuboid", width: 4, x: 1 })).toMatchObject({ ok: true, id: "b1", message: "Added b1: cuboid at (1, 0, 0) (#1f5fbf)." });
    expect(s.scene.items[0]).toMatchObject({ kind: "solid", shape: "cuboid", width: 4, labels: true });
    expect(s.scene.items[0]).not.toHaveProperty("depth");
    expect(errorsOf(s.addSolid({ shape: "sphere", radius: -1 }))[0]).toMatch(/radius/);
    expect(errorsOf(s.addSolid({ shape: "prism", sides: 2 }))[0]).toMatch(/sides/);
    expect(s.updateItem("b1", { shape: "cylinder", radius: 2, labels: false })).toMatchObject({ ok: true });
    expect(errorsOf(s.updateItem("b1", { height: 0 }))[0]).toMatch(/height/);
    expect(errorsOf(s.updateItem("b1", { expr: "x" }))[0]).toMatch(/A solid has no field "expr"/);
    expect(s.scene.items[0]).toMatchObject({ shape: "cylinder", radius: 2, labels: false });
  });

  it("adds solids of revolution, tells their volume and explains ranges it cannot use", () => {
    const s = new GraphSession();
    expect(errorsOf(s.addRevolution({ expr: "x" }))[0]).toMatch(/A solid of revolution belongs to a 3D graph/);
    s.newGraph({ dimension: "3d" });
    expect(errorsOf(s.addRevolution({}))[0]).toMatch(/Give f/);
    expect(s.addRevolution({ expr: "x", to: 3 })).toMatchObject({
      ok: true,
      id: "v1",
      message: "Added v1: solid of revolution of y = x for 0 ≤ x ≤ 3 around the x-axis (#1f5fbf, volume ≈ 28.27).",
    });
    expect(s.scene.items[0]).toMatchObject({ kind: "revolution", from: "0", to: "3", axis: "x", curve: true });
    expect(errorsOf(s.addRevolution({ expr: "x", from: -1, to: 1, axis: "y" }))[0]).toMatch(/^v2: from "-1": Around the y-axis the range must stay on one side of x = 0/);
    expect(errorsOf(s.addRevolution({ expr: "sqrt(x)", from: -1 }))[0]).toMatch(/not defined everywhere/);
    expect(errorsOf(s.updateItem("v1", { to: "-2" }))[0]).toMatch(/must end after it starts/);
    expect(s.updateItem("v1", { axis: "y", curve: false })).toMatchObject({ ok: true, message: expect.stringContaining("around the y-axis") });
    expect(errorsOf(s.updateItem("v1", { shape: "cube" }))[0]).toMatch(/A solid of revolution has no field "shape"/);
  });

  it("cuts solids by planes and tells the section", () => {
    const s = new GraphSession();
    s.newGraph({ dimension: "3d" });
    expect(errorsOf(s.addSection({ shape: "cut", equation: "z = 1" }))[0]).toMatch(/Add a solid first/);
    s.addSolid({ shape: "cube", side: 2 });
    expect(s.addSection({ shape: "cut", equation: "x + y + z = 1" })).toMatchObject({
      ok: true,
      id: "sec1",
      message: "Added sec1: plane cut of b1 by the plane x + y + z = 1: a hexagon, area ≈ 5.196 (#c0392b).",
    });
    expect(s.addSection({ shape: "cut", points: [[-1, -1, 0], [1, -1, 0], [0, 1, 2]] })).toMatchObject({
      ok: true,
      message: expect.stringContaining("(y - z = -1): a quadrilateral, area ≈ 5.657"),
    });
    expect(errorsOf(s.addSection({ shape: "cut", equation: "x*y = 1" }))[0]).toMatch(/^sec3: equation "x\*y = 1": A plane's equation must be linear/);
    expect(errorsOf(s.addSection({ shape: "cut", of: "b9", equation: "z = 1" }))[0]).toMatch(/There is no solid or solid of revolution with id "b9" \(b1 can be used\)/);
    expect(errorsOf(s.addSection({ shape: "cut", equation: "z = 1", points: [[0, 0, 0], [1, 0, 0], [0, 1, 0]] }))[0]).toMatch(/not both/);
    expect(s.updateItem("sec1", { equation: "z = 1" })).toMatchObject({ ok: true, message: expect.stringContaining("a quadrilateral, area ≈ 4") });
    expect(s.updateItem("sec1", { equation: "z = 7" })).toMatchObject({ ok: true, message: expect.stringContaining("the plane misses the solid") });
    // The cube cannot go while sections are of it.
    expect(errorsOf(s.removeItem("b1"))[0]).toMatch(/sec1: of "b1": There is no solid .* Remove or change those items first\./);
  });

  it("slices surfaces and cuts cones in conic sections", () => {
    const s = new GraphSession();
    s.newGraph({ dimension: "3d" });
    expect(errorsOf(s.addSection({ shape: "slice" }))[0]).toMatch(/Add a surface first/);
    s.addSurface({ expr: "x^2 - y^2" });
    expect(s.addSection({ shape: "slice", at: "-1, 0, 1" })).toMatchObject({ ok: true, message: "Added sec1: contour lines of s1 at z = -1, 0, 1, with the cutting planes (#c0392b)." });
    expect(errorsOf(s.addSection({ shape: "slice", axis: "x", at: "1, " }))[0]).toMatch(/^sec2: at "1, ": A value is missing/);
    expect(s.updateItem("sec1", { axis: "x", at: "2", plane: false })).toMatchObject({ ok: true, message: expect.stringContaining("traces of s1 at x = 2 (") });
    expect(s.addSection({ shape: "conic", curve: "parabola" })).toMatchObject({ ok: true, message: expect.stringContaining("conic section: a parabola") });
    expect(s.addSection({ shape: "conic", curve: "hyperbola", id: "h" })).toMatchObject({ ok: true, message: expect.stringContaining("a hyperbola (double cone with apex (0, 0, 0)") });
    expect(s.updateItem("h", { tilt: 0 })).toMatchObject({ ok: true, message: expect.stringContaining("a circle") });
    expect(errorsOf(s.addSection({ shape: "conic", curve: "ellipse", tilt: 3 }))[0]).toMatch(/not both/);
    expect(errorsOf(s.updateItem("h", { of: "s1" }))[0]).toMatch(/has no field "of"/);
  });

  it("keeps 2D and 3D items apart", () => {
    const s = new GraphSession();
    expect(s.addSurface({ expr: "x*y" })).toEqual({ ok: false, errors: ['A surface belongs to a 3D graph; start one with new_graph and dimension "3d".'] });
    s.newGraph({ dimension: "3d" });
    expect(errorsOf(s.addFunction({ expr: "x" }))[0]).toMatch(/A function belongs to a 2D graph/);
    expect(s.addParameter({ name: "a" })).toMatchObject({ ok: true });
  });

  it("set_view moves the box and the camera of a 3D graph, and refuses 3D settings in 2D", () => {
    const s = new GraphSession();
    expect(errorsOf(s.setView({ zMax: 3 }))[0]).toMatch(/zMax belong to 3D graphs/);
    s.newGraph({ dimension: "3d" });
    expect(s.setView({ xMin: 0, zMax: 3, elevation: 60, zoom: 2 })).toMatchObject({ ok: true, message: expect.stringContaining("z from -5 to 3; camera azimuth 30°, elevation 60°, zoom 2") });
    expect(s.scene.box).toEqual({ xMin: 0, xMax: 5, yMin: -5, yMax: 5, zMin: -5, zMax: 3 });
    expect(s.setView({ elevation: 100 }).ok).toBe(false);
    expect(s.setView({ zMin: 4 }).ok).toBe(false);
  });

  it("does not analyse 3D graphs", () => {
    const s = new GraphSession();
    s.newGraph({ dimension: "3d" });
    expect(describeAnalysis(s.scene)).toMatch(/2D graphs/);
  });
});

describe("a conic with a parameter", () => {
  it("takes an expression for the tilt and says what it gives", () => {
    const s = new GraphSession(createScene("3d"));
    s.addParameter({ name: "a", value: 30, min: 0, max: 90 });
    expect(s.addSection({ shape: "conic", id: "c", tilt: "a" })).toMatchObject({ ok: true, message: expect.stringContaining("an ellipse") });
    expect(s.addSection({ shape: "conic", id: "d", tilt: "k" })).toMatchObject({ ok: false });
  });
});
