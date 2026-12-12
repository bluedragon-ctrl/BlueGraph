import { describe, expect, it } from "vitest";
import { analyzeScene, formatValue } from "./analysis.js";
import { addItem, itemErrors, newLabel, newParameter, newPoint, newTangent, patchItem, updateItem } from "./edit.js";
import { compileFunction, evaluateConstant } from "./expression.js";
import { pointGeometry, tangentGeometry } from "./geometry.js";
import { createScene, parseScene, sceneParams, type Scene, type SceneInput } from "./scene.js";

function scene(input: SceneInput): Scene {
  const parsed = parseScene(input);
  if (!parsed.ok) throw new Error(parsed.errors.join("\n"));
  return parsed.scene;
}
const fn = (id: string, expr: string) => ({ id, kind: "function" as const, expr });
const param = (name: string, value = 1) => ({ id: name, kind: "parameter" as const, name, value });

describe("parameters in expressions", () => {
  it("use the values given", () => {
    const f = compileFunction("a*x^2 + b", { a: 2, b: 1 });
    expect(f.ok && f.f(3)).toBe(19);
    const g = compileFunction("2a x");
    expect(g.ok).toBe(false);
    expect(evaluateConstant("2a + 1", { a: 3 })).toEqual({ ok: true, value: 7 });
  });

  it("are read from the scene", () => {
    expect(sceneParams(scene({ items: [param("a", 2), param("k", -1)] }))).toEqual({ a: 2, k: -1 });
  });

  it("make an item readable only when the parameter exists", () => {
    const item = fn("f1", "a*x");
    expect(itemErrors(scene({ items: [item] }).items[0]!)).toHaveLength(1);
    expect(itemErrors(scene({ items: [item] }).items[0]!, { a: 1 })).toHaveLength(0);
  });
});

describe("parameter items", () => {
  it("are validated", () => {
    expect(parseScene({ items: [{ id: "x", kind: "parameter", name: "x" }] }).ok).toBe(false);
    expect(parseScene({ items: [{ id: "e", kind: "parameter", name: "e" }] }).ok).toBe(false);
    expect(parseScene({ items: [param("a"), { ...param("b"), id: "b2", name: "a" }] }).ok).toBe(false);
    expect(parseScene({ items: [{ ...param("a"), value: 9 }] }).ok).toBe(false);
    expect(parseScene({ items: [{ ...param("a"), min: 3, max: 1 }] }).ok).toBe(false);
  });

  it("get the next free letter and the name as id", () => {
    let s = createScene();
    s = addItem(s, newParameter(s));
    s = addItem(s, newParameter(s));
    expect(s.items.map((i) => i.id)).toEqual(["a", "b"]);
  });

  it("pull the value into a narrowed range", () => {
    const s = scene({ items: [{ ...param("a", 4), max: 5 }] });
    expect(updateItem(s, "a", { max: 2 }).items[0]).toMatchObject({ value: 2, max: 2 });
  });

  it("keep tangent colours apart from the graph and skip parameters when colouring", () => {
    const s = scene({ items: [param("a"), fn("f1", "x^2")] });
    expect(newTangent(s)).toMatchObject({ fId: "f1", f: "", color: "#c0392b" });
  });
});

describe("annotations", () => {
  it("points may use parameters", () => {
    const s = scene({ items: [param("a", 3)] });
    const p = newPoint(s, { x: 1, y: "2a" });
    expect(pointGeometry(p, sceneParams(s))).toEqual({ ok: true, at: [1, 6] });
    expect(pointGeometry(p, {}).ok).toBe(false);
  });

  it("patch coordinates by kind", () => {
    const s = createScene();
    expect(patchItem(newPoint(s, { x: 1, y: 1 }), { x: 5 })).toMatchObject({ x: "5" });
    expect(patchItem(newLabel(s, { text: "hi" }), { x: "2.5" })).toMatchObject({ x: 2.5 });
    expect(patchItem(newPoint(s, { x: 1, y: 1, label: "A" }), { label: null })).not.toHaveProperty("label");
  });

  it("tangent of x^2 at 1 has slope 2", () => {
    const s = createScene();
    const g = tangentGeometry(newTangent(s, { f: "x^2", at: 1 }), s.view);
    expect(g.ok && g.tangent.slope).toBeCloseTo(2, 8);
    expect(g.ok && g.tangent.at).toEqual([1, 1]);
    expect(tangentGeometry(newTangent(s, { f: "ln(x)", at: -1 }), s.view).ok).toBe(false);
  });

  it("a tangent of a function follows the function, and its place may be a parameter", () => {
    const s = scene({ items: [param("a", 2), fn("f1", "x^3")] });
    const t = newTangent(s, { fId: "f1", at: "a" });
    const g = tangentGeometry(t, s.view, sceneParams(s), s.items);
    expect(g.ok && g.tangent.at).toEqual([2, 8]);
    expect(g.ok && g.tangent.slope).toBeCloseTo(12, 6);
    const changed = updateItem(s, "f1", { expr: "x^2" });
    const h = tangentGeometry(t, changed.view, sceneParams(changed), changed.items);
    expect(h.ok && h.tangent.slope).toBeCloseTo(4, 6);
    // Missing function, and a place outside the function's domain.
    const missing = tangentGeometry({ ...t, fId: "f9" }, s.view, sceneParams(s), s.items);
    expect(!missing.ok && missing.field).toBe("fId");
    const limited = updateItem(s, "f1", { domain: { min: 0, max: 1 } });
    const outside = tangentGeometry(t, limited.view, sceneParams(limited), limited.items);
    expect(!outside.ok && outside.error.message).toMatch(/outside the domain of f1/);
    // At the end of the domain the slope is still that of the whole graph.
    const edge = tangentGeometry({ ...t, at: "1" }, limited.view, sceneParams(limited), limited.items);
    expect(edge.ok && edge.tangent.slope).toBeCloseTo(3, 6);
  });
});

describe("analysis", () => {
  it("finds zeros, extrema and the y-intercept", () => {
    const s = scene({ view: { xMin: -5, xMax: 5, yMin: -5, yMax: 10 }, items: [fn("f1", "x^2 - 1")] });
    const [f] = analyzeScene(s).functions;
    expect(f!.zeros.map((p) => p.x)).toEqual([expect.closeTo(-1, 8), expect.closeTo(1, 8)]);
    expect(f!.minima).toHaveLength(1);
    expect(f!.minima[0]!.x).toBeCloseTo(0, 6);
    expect(f!.minima[0]!.y).toBeCloseTo(-1, 8);
    expect(f!.maxima).toHaveLength(0);
    expect(f!.yIntercept).toEqual({ x: 0, y: -1 });
  });

  it("finds a touching zero and ignores asymptotes", () => {
    const s = scene({ items: [fn("f1", "x^2"), fn("f2", "1/x"), fn("f3", "tan(x)")] });
    const [sq, inv, tan] = analyzeScene(s).functions;
    expect(sq!.zeros).toHaveLength(1);
    expect(inv!.zeros).toHaveLength(0);
    expect(inv!.minima.length + inv!.maxima.length).toBe(0);
    expect(tan!.maxima.length + tan!.minima.length).toBe(0);
    expect(tan!.zeros.length).toBeGreaterThanOrEqual(5);
  });

  it("finds intersections and follows parameters", () => {
    const s = scene({ items: [param("a", 2), fn("f1", "x^2"), fn("f2", "a*x")] });
    const [i] = analyzeScene(s).intersections;
    expect(i!.points.map((p) => [Math.round(p.x), Math.round(p.y)])).toEqual([[0, 0], [2, 4]]);
  });

  it("does not report identical graphs, hidden ones or other domains", () => {
    const s = scene({ items: [fn("f1", "x"), fn("f2", "x"), { ...fn("f3", "-x"), visible: false }] });
    expect(analyzeScene(s).intersections).toEqual([]);
    const limited = scene({ items: [{ ...fn("f1", "x^2 - 1"), domain: { min: 0 } }] });
    expect(analyzeScene(limited).functions[0]!.zeros).toHaveLength(1);
  });

  it("formats values", () => {
    expect(formatValue(1.2345678)).toBe("1.235");
    expect(formatValue(1e-12)).toBe("0");
    expect(formatValue(-2)).toBe("-2");
  });
});
